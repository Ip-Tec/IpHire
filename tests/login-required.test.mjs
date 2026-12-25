import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { signInAs } from './support/fake-session.mjs';
import { queries, resetDb } from './support/fake-db.mjs';

const url = (path) => `http://localhost:3000${path}`;
const post = (path, body) =>
  new NextRequest(url(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const realFetch = globalThis.fetch;
let outbound;

beforeEach(() => {
  resetDb();
  signInAs(null);
  outbound = [];
  globalThis.fetch = async (target) => {
    outbound.push(String(target));
    return Response.json({ jobs: [], results: [] });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.JOOBLE_KEY;
});

const chatBody = {
  messages: [{ role: 'user', content: 'hello' }],
  config: { provider: 'openai', model: 'm', apiKey: 'dummy-key' },
};

const file = new FormData();
file.append('file', new File(['my resume'], 'cv.txt', { type: 'text/plain' }));

const routes = [
  ['POST /api/chat', '@/app/api/chat/route', 'POST', () => post('/api/chat', chatBody)],
  ['GET /api/jobs', '@/app/api/jobs/route', 'GET', () => new NextRequest(url('/api/jobs'))],
  ['POST /api/parse-file', '@/app/api/parse-file/route', 'POST', () => new NextRequest(url('/api/parse-file'), { method: 'POST', body: file })],
  ['GET /api/db/sync', '@/app/api/db/sync/route', 'GET', () => new NextRequest(url('/api/db/sync'))],
  ['POST /api/db/sync', '@/app/api/db/sync/route', 'POST', () => post('/api/db/sync', { settings: { a: 1 } })],
  ['GET /api/autopilot/search', '@/app/api/autopilot/search/route', 'GET', () => new NextRequest(url('/api/autopilot/search'))],
  ['POST /api/autopilot/search', '@/app/api/autopilot/search/route', 'POST', () => post('/api/autopilot/search', {})],
  ['POST /api/autopilot/apply', '@/app/api/autopilot/apply/route', 'POST', () => post('/api/autopilot/apply', { autopilotJobId: 'x', action: 'skip' })],
];

for (const [name, modulePath, method, makeRequest] of routes) {
  test(`${name} refuses a visitor who is not signed in`, async () => {
    process.env.JOOBLE_KEY = 'dummy-server-key';
    const route = await import(modulePath);
    const res = await route[method](makeRequest());
    assert.equal(res.status, 401);
    assert.deepEqual(outbound, [], 'nothing may be sent to another service');
    assert.deepEqual(queries, [], 'the database may not be touched');
  });
}

test('chat and jobs still work for a signed-in user', async () => {
  signInAs({ id: 'alice' });
  const chat = await import('@/app/api/chat/route');
  const jobs = await import('@/app/api/jobs/route');
  assert.equal((await chat.POST(post('/api/chat', chatBody))).status, 200);
  assert.equal((await jobs.GET(new NextRequest(url('/api/jobs')))).status, 200);
  assert.equal(outbound.length, 2);
});

test('there is no built-in session secret that anyone could read in the source', async () => {
  const saved = process.env.NEXTAUTH_SECRET;
  delete process.env.NEXTAUTH_SECRET;
  try {
    const { authOptions } = await import('@/lib/auth');
    assert.equal(authOptions.secret, undefined);
  } finally {
    if (saved !== undefined) process.env.NEXTAUTH_SECRET = saved;
  }
});
