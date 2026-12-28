import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server.js';
import { signInAs } from './support/fake-session.mjs';
import { resetDb } from './support/fake-db.mjs';

const sync = await import('@/app/api/db/sync/route');
const register = await import('@/app/api/oauth/register/route');
const authorize = await import('@/app/api/oauth/authorize/route');
const token = await import('@/app/api/oauth/token/route');
const mcp = await import('@/app/api/mcp/route');

const base = 'http://localhost:3000';
const redirectUri = 'https://claude.ai/api/mcp/auth_callback';

const json = (path, body, headers = {}) =>
  new NextRequest(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const form = (path, values, headers = {}) =>
  new NextRequest(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(values).toString(),
  });

const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

async function saveData(id, data) {
  signInAs({ id });
  const res = await sync.POST(json('/api/db/sync', { accountId: id, ...data }));
  assert.equal(res.status, 200);
}

async function newClient() {
  const res = await register.POST(json('/api/oauth/register', { client_name: 'Test AI', redirect_uris: [redirectUri] }));
  assert.equal(res.status, 201);
  return (await res.json()).client_id;
}

async function getCode(userId, clientId, challenge, decision = 'allow') {
  signInAs({ id: userId });
  const res = await authorize.POST(
    form(
      '/api/oauth/authorize',
      {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: 'xyz',
        decision,
      },
      { Origin: base }
    )
  );
  assert.equal(res.status, 303);
  return new URL(res.headers.get('location'));
}

async function exchange(clientId, code, verifier) {
  return token.POST(
    form('/api/oauth/token', { grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: redirectUri, code_verifier: verifier })
  );
}

async function signInAi(userId) {
  const clientId = await newClient();
  const { verifier, challenge } = pkce();
  const back = await getCode(userId, clientId, challenge);
  const res = await exchange(clientId, back.searchParams.get('code'), verifier);
  assert.equal(res.status, 200);
  return { clientId, ...(await res.json()) };
}

const call = async (accessToken, method, params = {}) => {
  const res = await mcp.POST(json('/api/mcp', { jsonrpc: '2.0', id: 1, method, params }, accessToken ? { Authorization: `Bearer ${accessToken}` } : {}));
  return { status: res.status, headers: res.headers, body: res.status === 202 ? null : await res.json() };
};
const tool = async (accessToken, name, args = {}) => {
  const { body } = await call(accessToken, 'tools/call', { name, arguments: args });
  return body.result.structuredContent;
};

const person = (name) => ({
  settings: {
    llm_config: { provider: 'openai', model: 'm', apiKey: `${name}-AI-KEY` },
    jooble_api_key: `${name}-JOOBLE-KEY`,
    user_profile: { name, email: `${name.toLowerCase()}@example.com`, skills: ['react'] },
  },
  resumes: [{ id: 'r1', name: 'cv', content: `${name} RESUME`, score: 80, atsFeedback: '', version: 1, createdAt: 1 }],
  applications: [{ id: 'a1', title: `${name} APPLICATION`, company: 'Co', location: 'l', salary: 's', remote: 'r', status: 'applied', notes: '' }],
});

const realFetch = globalThis.fetch;
let outbound;
beforeEach(() => {
  resetDb();
  outbound = [];
  globalThis.fetch = async (target, init) => {
    outbound.push(`${target} ${JSON.stringify(init ?? {})}`);
    return Response.json({ jobs: [{ id: 7, title: 'React Developer', company: 'Co', location: 'Remote', snippet: 'React and SQL', link: 'https://example.com/job' }] });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('without a token the server asks the AI client to sign in', async () => {
  const { status, headers } = await call(null, 'tools/list');
  assert.equal(status, 401);
  assert.match(headers.get('www-authenticate'), /resource_metadata="http:\/\/localhost:3000\/\.well-known\/oauth-protected-resource"/);
});

test('an AI client can sign in with PKCE and list the tools', async () => {
  const { access_token } = await signInAi('alice');
  const init = await call(access_token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.match(init.body.result.instructions, /IP Hire/);

  assert.equal((await call(access_token, 'notifications/initialized')).status, 202);
  const names = (await call(access_token, 'tools/list')).body.result.tools.map((t) => t.name);
  assert.deepEqual(names.sort(), [
    'add_jobs', 'get_profile', 'get_resume', 'get_screening_answers', 'get_sending_status', 'list_applications', 'list_matches',
    'list_queue', 'list_resumes', 'list_saved_jobs', 'save_application_draft', 'save_resume', 'search_jobs', 'send_application_email',
    'update_application_status',
  ]);
});

test('a code works once, and only with the right verifier', async () => {
  const clientId = await newClient();
  const { verifier, challenge } = pkce();
  const code = (await getCode('alice', clientId, challenge)).searchParams.get('code');

  assert.equal((await exchange(clientId, code, 'wrong-verifier')).status, 400);
  assert.equal((await exchange(clientId, code, verifier)).status, 200);
  assert.equal((await exchange(clientId, code, verifier)).status, 400);
});

test('denying sends the AI client back with no code', async () => {
  const clientId = await newClient();
  const back = await getCode('alice', clientId, pkce().challenge, 'deny');
  assert.equal(back.searchParams.get('error'), 'access_denied');
  assert.equal(back.searchParams.get('code'), null);
});

test('registration refuses return addresses that are not https', async () => {
  const res = await register.POST(json('/api/oauth/register', { client_name: 'x', redirect_uris: ['http://evil.example/cb'] }));
  assert.equal(res.status, 400);
});

test('refresh tokens rotate and work once', async () => {
  const { clientId, refresh_token } = await signInAi('alice');
  const refresh = () => token.POST(form('/api/oauth/token', { grant_type: 'refresh_token', client_id: clientId, refresh_token }));
  assert.equal((await refresh()).status, 200);
  assert.equal((await refresh()).status, 400);
});

test("each AI token sees only its own person's data, and never their API keys", async () => {
  await saveData('alice', person('ALICE'));
  await saveData('bob', person('BOB'));
  const alice = (await signInAi('alice')).access_token;
  const bob = (await signInAi('bob')).access_token;

  const profile = await tool(alice, 'get_profile');
  assert.equal(profile.profile.name, 'ALICE');
  assert.doesNotMatch(JSON.stringify(profile), /KEY/);

  assert.equal((await tool(alice, 'get_resume')).resume.content, 'ALICE RESUME');
  assert.equal((await tool(bob, 'get_resume')).resume.content, 'BOB RESUME');
  assert.deepEqual((await tool(bob, 'list_applications')).applications.map((a) => a.title), ['BOB APPLICATION']);

  const found = await tool(bob, 'search_jobs', { keywords: 'react' });
  assert.equal(found.jobs[0].title, 'React Developer');
  assert.doesNotMatch(JSON.stringify(found), /KEY/);
  assert.match(outbound.join('\n'), /BOB-JOOBLE-KEY/);
  assert.doesNotMatch(outbound.join('\n'), /ALICE/);
});

test('an unknown tool is an error, not a crash', async () => {
  const { access_token } = await signInAi('alice');
  const { body } = await call(access_token, 'tools/call', { name: 'delete_everything' });
  assert.equal(body.error.code, -32602);
});
