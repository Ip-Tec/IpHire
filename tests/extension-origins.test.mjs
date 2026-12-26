import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (file) => readFileSync(new URL(`../extension/${file}`, import.meta.url), 'utf8');
const contentScript = read('content.js');
const backgroundScript = read('background.js');
const manifest = JSON.parse(read('manifest.json'));

const APP_ORIGINS = ['https://iphire.vercel.app', 'http://localhost:3000'];
const OTHER_ORIGINS = [
  'https://jobs.example.com',
  'https://iphire.ai',
  'https://iphire.vercel.app.example.com',
  'https://other-iphire.vercel.app',
  'http://iphire.vercel.app',
  'https://localhost:3000',
  'http://localhost:4000',
  'null',
];
const JOB = 'https://jobs.example.com/apply';
const PROFILE = { name: 'Test Person', email: 'test.person@example.com' };

// A pretend browser that runs the extension's real scripts with made-up profile data.
function startBrowser() {
  const event = () => {
    const listeners = new Set();
    return {
      listeners,
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
      emit: (...args) => [...listeners].forEach((fn) => fn(...args)),
    };
  };
  const onMessage = event();
  const onMessageExternal = event();
  const onUpdated = event();
  const tabs = []; // every tab the extension opened
  const relayed = []; // every message a page's content script sent to the background

  function openPage(url, origin = new URL(url).origin) {
    const fields = ['name', 'email'].map((name) => ({
      name, id: '', type: 'text', tagName: 'INPUT', value: '', style: {},
      getAttribute: (attr) => (attr === 'name' ? name : null),
      parentElement: null, previousElementSibling: null, dispatchEvent() {},
    }));
    const pageMessages = event();
    const fromBackground = event();
    const window = {
      location: { hostname: new URL(url).hostname, origin },
      addEventListener: (type, fn) => type === 'message' && pageMessages.addListener(fn),
    };
    const chrome = {
      runtime: {
        onMessage: fromBackground,
        sendMessage(message, reply = () => {}) {
          relayed.push(message);
          onMessage.emit(message, { origin, url }, reply);
        },
      },
    };
    vm.runInNewContext(contentScript, {
      window, chrome, Event, console: { log() {}, warn() {} },
      document: { readyState: 'complete', body: {}, querySelectorAll: () => fields, getElementById: () => null },
      MutationObserver: class { observe() {} },
    });
    return {
      fromBackground,
      post: (data) => pageMessages.emit({ source: window, origin, data }),
      filled: () => Object.fromEntries(fields.map((f) => [f.name, f.value])),
    };
  }

  vm.runInNewContext(backgroundScript, {
    URL, console: { log() {}, error() {} },
    chrome: {
      runtime: { onMessage, onMessageExternal },
      storage: { local: { get: (keys, reply) => reply({ iphire_data: { settings: { user_profile: PROFILE } } }) } },
      tabs: {
        onUpdated,
        create({ url }, done) {
          const tab = { id: tabs.length + 1, url, page: /^https?:/.test(url) ? openPage(url) : null };
          tabs.push(tab);
          done(tab);
        },
        sendMessage: (id, message) => tabs[id - 1].page?.fromBackground.emit(message, {}, () => {}),
      },
    },
  });

  const send = (channel) => (message, sender) => {
    let answer;
    channel.emit(message, sender, (value) => { answer = value; });
    return answer;
  };
  return {
    openPage, tabs, relayed,
    finishLoading: () => tabs.forEach((tab) => onUpdated.emit(tab.id, { status: 'complete' })),
    sendInternal: send(onMessage),
    sendExternal: send(onMessageExternal),
  };
}

const request = (url) => ({ action: 'TRIGGER_AUTO_APPLY', source: 'iphire-web', url });

for (const origin of APP_ORIGINS) {
  test(`auto-apply from the dashboard at ${origin} opens the job and fills it in`, () => {
    const browser = startBrowser();
    browser.openPage(`${origin}/dashboard`).post(request(JOB));
    browser.finishLoading();
    assert.deepEqual(browser.tabs.map((tab) => tab.url), [JOB]);
    assert.deepEqual(browser.tabs[0].page.filled(), PROFILE);
  });

  test(`the background accepts a direct request from ${origin}`, () => {
    const browser = startBrowser();
    assert.equal(browser.sendExternal({ action: 'AUTO_APPLY', url: JOB }, { origin }).success, true);
    assert.equal(browser.tabs.length, 1);
  });
}

for (const origin of OTHER_ORIGINS) {
  test(`auto-apply requests from ${origin} are ignored on the page`, () => {
    const browser = startBrowser();
    browser.openPage(origin === 'null' ? JOB : `${origin}/`, origin).post(request(JOB));
    assert.deepEqual(browser.relayed, []);
    assert.deepEqual(browser.tabs, []);
  });

  test(`the background refuses auto-apply requests from ${origin}`, () => {
    const browser = startBrowser();
    for (const send of [browser.sendInternal, browser.sendExternal]) {
      assert.equal(send({ action: 'AUTO_APPLY', url: JOB }, { origin }).success, false);
    }
    assert.deepEqual(browser.tabs, []);
  });
}

test('the background refuses a request that does not say where it came from', () => {
  const browser = startBrowser();
  assert.equal(browser.sendInternal({ action: 'AUTO_APPLY', url: JOB }, {}).success, false);
  assert.deepEqual(browser.tabs, []);
});

for (const url of ['javascript:void 0', 'data:text/html,hi', 'file:///C:/test.html', 'chrome://settings', '/jobs/1', '', undefined]) {
  test(`auto-apply refuses the job link ${JSON.stringify(url)}`, () => {
    const browser = startBrowser();
    for (const send of [browser.sendInternal, browser.sendExternal]) {
      assert.equal(send({ action: 'AUTO_APPLY', url }, { origin: APP_ORIGINS[0] }).success, false);
    }
    assert.deepEqual(browser.tabs, []);
  });
}

test('the manifest lets only the IpHire app contact the extension directly', () => {
  assert.deepEqual([...manifest.externally_connectable.matches].sort(), APP_ORIGINS.map((o) => `${o}/*`).sort());
});
