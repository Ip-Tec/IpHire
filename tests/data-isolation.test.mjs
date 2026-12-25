import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { signInAs } from './support/fake-session.mjs';
import { resetDb } from './support/fake-db.mjs';

const sync = await import('@/app/api/db/sync/route');
const search = await import('@/app/api/autopilot/search/route');
const apply = await import('@/app/api/autopilot/apply/route');

const request = (path, body) =>
  new NextRequest(`http://localhost:3000${path}`, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

// Each helper signs the person in first, then calls the route as they would.
const upload = async (id, data) => {
  signInAs({ id });
  return sync.POST(request('/api/db/sync', { accountId: id, ...data }));
};
const download = async (id) => {
  signInAs({ id });
  return (await (await sync.GET(request('/api/db/sync'))).json()).data;
};
const runAutoPilot = async (id) => {
  signInAs({ id });
  return (await search.POST(request('/api/autopilot/search', {}))).json();
};
const matches = async (id) => {
  signInAs({ id });
  return (await search.GET(request('/api/autopilot/search'))).json();
};
const act = async (id, autopilotJobId, action) => {
  signInAs({ id });
  return apply.POST(request('/api/autopilot/apply', { autopilotJobId, action }));
};

const person = (name, key) => ({
  settings: {
    llm_config: { provider: 'sandbox', apiKey: key },
    user_profile: { name, preferredRoles: ['Developer'], skills: ['react', 'sql'] },
  },
  resumes: [{ id: 'r1', name: 'cv', content: `${name} RESUME`, score: 1, atsFeedback: '', version: 1, createdAt: 1 }],
  coverLetters: [{ id: 'l1', title: 't', jobTitle: 'j', company: 'c', content: `${name} LETTER`, style: 's', createdAt: 1 }],
  chats: [{ id: 'c1', title: 't', messages: [{ role: 'user', content: `${name} CHAT` }], createdAt: 1, updatedAt: 1 }],
  applications: [{ id: 'a1', title: `${name} APPLICATION`, company: 'c', location: 'l', salary: 's', remote: 'r', status: 'applied', notes: '' }],
  interviews: [{ id: 'i1', company: `${name} INTERVIEW`, position: 'p', dateTime: 1, timeZone: 'UTC', checklist: ['x'], createdAt: 1 }],
  savedJobs: [{ id: 'j1', title: `${name} JOB`, company: 'c', location: 'l', salary: 's', remote: 'r', jobType: 'f', description: 'd', techStack: ['SQL'], industry: 'i', createdAt: 1 }],
});
const alice = person('ALICE', 'ALICE-KEY');
const bob = person('BOB', 'BOB-KEY');

const realFetch = globalThis.fetch;
let outbound;

beforeEach(() => {
  resetDb();
  outbound = [];
  globalThis.fetch = async (target, init) => {
    outbound.push(`${target} ${JSON.stringify(init ?? {})}`);
    return Response.json({
      results: [{ id: 1, name: 'Developer', contents: 'react and sql', company: { name: 'Co' }, locations: [{ name: 'Remote' }] }],
    });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('each person gets back exactly what they saved, even when the ids are the same', async () => {
  assert.equal((await upload('alice', alice)).status, 200);
  const bobUpload = await upload('bob', bob);
  assert.doesNotMatch(await bobUpload.text(), /ALICE/);

  const forAlice = await download('alice');
  const forBob = await download('bob');
  assert.doesNotMatch(JSON.stringify(forAlice), /BOB/);
  assert.doesNotMatch(JSON.stringify(forBob), /ALICE/);

  for (const [mine, saved] of [[forAlice, alice], [forBob, bob]]) {
    assert.deepEqual(mine.settings, saved.settings);
    for (const name of ['resumes', 'coverLetters', 'chats', 'applications', 'interviews', 'savedJobs']) {
      assert.equal(mine[name].length, 1, name);
      assert.partialDeepStrictEqual(mine[name], saved[name]);
    }
  }
});

test('saving again updates the existing item instead of adding another', async () => {
  await upload('alice', alice);
  await upload('alice', { resumes: [{ ...alice.resumes[0], content: 'ALICE NEW' }] });
  const { resumes } = await download('alice');
  assert.deepEqual(resumes.map((r) => r.content), ['ALICE NEW']);
});

test('a page left open from one account cannot upload into another account', async () => {
  signInAs({ id: 'bob' });
  const res = await sync.POST(request('/api/db/sync', { accountId: 'alice', ...alice }));
  assert.equal(res.status, 409);
  assert.doesNotMatch(JSON.stringify(await download('bob')), /ALICE/);
});

test("Auto-Pilot uses only the signed-in person's AI key and resume", async () => {
  // Alice saves last, so shared storage would hand her key and resume to Bob
  for (const [id, saved] of [['bob', bob], ['alice', alice]]) {
    await upload(id, { ...saved, settings: { ...saved.settings, llm_config: { provider: 'openai', model: 'm', apiKey: `${id.toUpperCase()}-KEY` } } });
  }
  await runAutoPilot('bob');
  const sent = outbound.join('\n');
  assert.match(sent, /BOB-KEY/);
  assert.match(sent, /BOB RESUME/);
  assert.doesNotMatch(sent, /ALICE/);
});

test("nobody can see or act on another person's Auto-Pilot matches", async () => {
  await upload('alice', alice);
  await upload('bob', bob);
  await runAutoPilot('alice');
  const [job] = (await matches('alice')).jobs;
  assert.ok(job, 'Alice has a match');

  const forBob = await matches('bob');
  assert.deepEqual([forBob.jobs, forBob.runs], [[], []]);
  for (const action of ['draft', 'submit', 'skip']) {
    assert.equal((await act('bob', job.id, action)).status, 404, action);
  }

  assert.equal((await (await act('alice', job.id, 'draft')).json()).formFields.fullName, 'ALICE');
  assert.equal((await act('alice', job.id, 'submit')).status, 200);
  assert.equal((await matches('alice')).runs[0].jobsApplied, 1);
  assert.equal((await download('alice')).applications.length, 2);
  assert.equal((await download('bob')).applications.length, 1);
});

test('both people can be matched with the same job', async () => {
  await upload('alice', alice);
  await upload('bob', bob);
  await runAutoPilot('alice');
  await runAutoPilot('bob');
  const [forAlice, forBob] = [(await matches('alice')).jobs, (await matches('bob')).jobs];
  assert.deepEqual([forAlice.length, forBob.length], [1, 1]);
  assert.equal(forAlice[0].jobId, forBob[0].jobId);
  assert.notEqual(forAlice[0].id, forBob[0].id);
});
