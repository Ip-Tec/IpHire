import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { signInAs } from './support/fake-session.mjs';
import { resetDb, rowsIn, seed } from './support/fake-db.mjs';

const alice = { id: 'alice' };
const bob = { id: 'bob' };
const post = (path, body) =>
  new NextRequest(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const aliceData = {
  settings: {
    llm_config: { provider: 'openai', model: 'm', apiKey: 'ALICE-AI-KEY' },
    user_profile: { name: 'Alice Private', skills: [] },
  },
  resumes: [{ id: 'r1', name: 'cv', content: 'ALICE-RESUME', score: 1, atsFeedback: '', version: 1, createdAt: 1 }],
};
const leaked = /ALICE-AI-KEY|ALICE-RESUME|Alice Private/;

const realFetch = globalThis.fetch;
let outbound;

beforeEach(() => {
  resetDb();
  outbound = [];
  globalThis.fetch = async (target, init) => {
    outbound.push(`${target} ${JSON.stringify(init ?? {})}`);
    return Response.json({
      results: [{ id: 1, name: 'Developer', contents: 'work', company: { name: 'Co' }, locations: [{ name: 'Remote' }] }],
    });
  };
  seed('settings', Object.entries(aliceData.settings).map(([key, value]) => ({ key, value: JSON.stringify(value) })));
  seed('resumes', aliceData.resumes);
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('downloading the cloud copy does not give Bob what Alice saved', async () => {
  const sync = await import('@/app/api/db/sync/route');
  signInAs(bob);
  assert.doesNotMatch(await (await sync.GET(new NextRequest('http://localhost:3000/api/db/sync'))).text(), leaked);
});

test('uploading does not give Bob what Alice saved', async () => {
  const sync = await import('@/app/api/db/sync/route');
  signInAs(bob);
  assert.doesNotMatch(await (await sync.POST(post('/api/db/sync', {}))).text(), leaked);
});

test('Bob cannot overwrite what Alice saved', async () => {
  const sync = await import('@/app/api/db/sync/route');
  signInAs(bob);
  await sync.POST(post('/api/db/sync', {
    settings: { user_profile: { name: 'Bob' } },
    resumes: [{ ...aliceData.resumes[0], content: 'REPLACED' }],
  }));
  assert.equal(rowsIn('resumes').find((r) => r.id === 'r1').content, 'ALICE-RESUME');
  assert.match(rowsIn('settings').find((r) => r.key === 'user_profile').value, /Alice Private/);
});

test("Bob's Auto-Pilot does not use Alice's AI key or resume", async () => {
  const search = await import('@/app/api/autopilot/search/route');
  signInAs(bob);
  await search.POST(post('/api/autopilot/search', {}));
  assert.doesNotMatch(outbound.join('\n'), leaked);
});

test("Bob cannot see or change Alice's Auto-Pilot matches", async () => {
  seed('saved_jobs', [{ id: 'j1' }]);
  seed('autopilot_jobs', [{ id: 'a1', jobId: 'j1', title: 'T', company: 'C', description: '', formFields: '{"fullName":"Alice Private"}' }]);
  const search = await import('@/app/api/autopilot/search/route');
  const apply = await import('@/app/api/autopilot/apply/route');
  signInAs(bob);
  assert.doesNotMatch(await (await search.GET(new NextRequest('http://localhost:3000/api/autopilot/search'))).text(), leaked);
  const draft = await apply.POST(post('/api/autopilot/apply', { autopilotJobId: 'a1', action: 'draft' }));
  assert.doesNotMatch(await draft.text(), leaked);
  assert.notEqual((await apply.POST(post('/api/autopilot/apply', { autopilotJobId: 'a1', action: 'skip' }))).status, 200);
});
