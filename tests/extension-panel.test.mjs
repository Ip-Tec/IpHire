import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createFakeDocument } from './support/fake-dom.mjs';

const script = readFileSync(new URL('../extension/content.js', import.meta.url), 'utf8');
const SYNC_TIME = Date.UTC(2026, 0, 15, 12);

// Loads the extension's page script, opens its panel and returns the status area.
function openPanel(storedData) {
  const document = createFakeDocument();
  const chrome = {
    runtime: {
      onMessage: { addListener() {} },
      sendMessage: (message, reply) => {
        assert.equal(message.action, 'get_stored_data');
        reply(storedData);
      },
    },
  };
  const window = { location: { hostname: 'jobs.example.com' }, addEventListener() {} };
  class MutationObserver {
    observe() {}
  }
  vm.runInNewContext(script, { document, window, chrome, MutationObserver, console });
  const panel = document.body.querySelector('#iphire-extension-trigger-root').insideShadow;
  panel.querySelector('.iphire-btn').click();
  return panel.querySelector('#iphire-status-text');
}

const stored = (name, resumes) => ({
  iphire_data: { settings: { user_profile: { name } }, resumes },
  sync_time: SYNC_TIME,
});
const tags = (el) => el.descendants().map((child) => child.tagName);
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
const panelText = (name, resume) =>
  `Profile: ${name} Active CV: ${resume} Cloud Sync: ${new Date(SYNC_TIME).toLocaleDateString()}`;
const LAYOUT = ['STRONG', 'BR', 'STRONG', 'BR', 'STRONG'];

for (const [where, name, resume] of [
  ['resume name', 'Ada', '<img src="x" alt="marker">CV.pdf'],
  ['profile name', '<u id="marker">Ada</u>', 'CV.pdf'],
]) {
  test(`extension panel shows markup in the ${where} as plain text`, () => {
    const status = openPanel(stored(name, [{ name: resume }]));
    assert.deepEqual(tags(status), LAYOUT);
    assert.ok(status.textContent.includes(name));
    assert.ok(status.textContent.includes(resume));
  });
}

test('extension panel keeps its layout for ordinary names', () => {
  const status = openPanel(stored('Ada & Co', [{ name: 'My CV.pdf' }]));
  assert.deepEqual(tags(status), LAYOUT);
  assert.equal(text(status).replace(/\s/g, ''), panelText('Ada & Co', 'My CV.pdf').replace(/\s/g, ''));
});

test('extension panel keeps its fallbacks when data is missing', () => {
  const empty = openPanel(stored(undefined, []));
  assert.match(text(empty), /Anonymous User/);
  assert.match(text(empty), /No resumes synced/);

  const unsynced = openPanel({});
  assert.match(text(unsynced), /No profile data found/);
  assert.ok(tags(unsynced).includes('A'));
});
