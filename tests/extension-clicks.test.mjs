import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createFakeDocument } from './support/fake-dom.mjs';

const script = readFileSync(new URL('../extension/content.js', import.meta.url), 'utf8');
const PROFILE = { name: 'Test Person', email: 'test.person@example.com', phone: '000 000' };
const STORED = { iphire_data: { settings: { user_profile: PROFILE }, resumes: [{ name: 'Test CV' }] }, sync_time: 0 };

// Runs the extension's page script on a made-up job form with made-up profile data.
function openJobPage() {
  const document = createFakeDocument();
  const fields = Object.keys(PROFILE).map((name) => ({
    name, id: '', type: 'text', tagName: 'INPUT', value: '', style: {},
    getAttribute: (attr) => (attr === 'name' ? name : null),
    parentElement: null, previousElementSibling: null, dispatchEvent() {},
  }));
  document.querySelectorAll = () => fields;
  const requests = [];
  let fromBackground;
  vm.runInNewContext(script, {
    document, Event, console: { log() {}, warn() {} }, alert() {},
    window: { location: { hostname: 'jobs.example.com' }, addEventListener() {} },
    MutationObserver: class { observe() {} },
    chrome: {
      runtime: {
        onMessage: { addListener: (fn) => { fromBackground = fn; } },
        sendMessage: (message, reply) => { requests.push(message.action); reply(STORED); },
      },
    },
  });
  const host = document.getElementById('iphire-extension-trigger-root');
  const extensionUi = host.insideShadow ?? host;
  return {
    document, host, requests,
    openButton: extensionUi.querySelector('.iphire-btn'),
    fillButton: extensionUi.querySelector('#iphire-autofill-action'),
    status: () => extensionUi.querySelector('#iphire-status-text').textContent,
    startAutoApply: () => fromBackground({ action: 'START_AUTO_APPLY' }, {}, () => {}),
    filled: () => Object.fromEntries(fields.map((f) => [f.name, f.value])),
  };
}
const EMPTY = Object.fromEntries(Object.keys(PROFILE).map((key) => [key, '']));

test('a user can open the panel and fill the form', () => {
  const page = openJobPage();
  page.openButton.click();
  assert.match(page.status(), /Test Person/);
  assert.deepEqual(page.filled(), EMPTY);
  page.fillButton.click();
  assert.deepEqual(page.filled(), PROFILE);
  assert.match(page.status(), /Filled 3 fields/);
});

test('a click made by a script does not load the profile', () => {
  const page = openJobPage();
  page.openButton.click({ isTrusted: false });
  assert.deepEqual(page.requests, []);
});

test('a click made by a script does not fill the form, even with the panel open', () => {
  const page = openJobPage();
  page.openButton.click();
  page.fillButton.click({ isTrusted: false });
  assert.deepEqual(page.filled(), EMPTY);
});

test('the page cannot reach the buttons or read the panel', () => {
  const page = openJobPage();
  page.openButton.click();
  assert.equal(page.document.body.querySelector('.iphire-btn'), null);
  assert.equal(page.document.getElementById('iphire-autofill-action'), null);
  assert.equal(page.document.getElementById('iphire-status-text'), null);
  assert.ok(!page.document.body.textContent.includes('Test Person'));
  assert.equal(page.host.shadowRoot, null);
});

test('dashboard auto-apply still fills the form without a click', () => {
  const page = openJobPage();
  page.startAutoApply();
  assert.deepEqual(page.filled(), PROFILE);
});
