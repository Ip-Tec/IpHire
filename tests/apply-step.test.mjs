import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server.js';
import { signInAs } from './support/fake-session.mjs';
import { resetDb, getDbPool } from './support/fake-db.mjs';

const sync = await import('@/app/api/db/sync/route');
const register = await import('@/app/api/oauth/register/route');
const authorize = await import('@/app/api/oauth/authorize/route');
const token = await import('@/app/api/oauth/token/route');
const mcp = await import('@/app/api/mcp/route');
const drafts = await import('@/app/api/application-drafts/route');
const queue = await import('@/app/api/apply-queue/route');
const pdf = await import('@/app/api/resumes/[id]/pdf/route');

const base = 'http://localhost:3000';
const redirectUri = 'https://claude.ai/api/mcp/auth_callback';
const json = (path, body, headers = {}) =>
  new NextRequest(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const form = (path, values, headers = {}) =>
  new NextRequest(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(values).toString(),
  });

async function aiToken(userId) {
  const reg = await (await register.POST(json('/api/oauth/register', { client_name: 'AI', redirect_uris: [redirectUri] }))).json();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  signInAs({ id: userId });
  const back = await authorize.POST(form('/api/oauth/authorize', {
    response_type: 'code', client_id: reg.client_id, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256', decision: 'allow',
  }, { Origin: base }));
  const code = new URL(back.headers.get('location')).searchParams.get('code');
  const tokens = await (await token.POST(form('/api/oauth/token', {
    grant_type: 'authorization_code', client_id: reg.client_id, code, redirect_uri: redirectUri, code_verifier: verifier,
  }))).json();
  return tokens.access_token;
}

async function tool(accessToken, name, args = {}) {
  const res = await mcp.POST(json('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { Authorization: `Bearer ${accessToken}` }));
  const body = await res.json();
  return body.result;
}
const output = async (...args) => (await tool(...args)).structuredContent;

async function save(id, data) {
  signInAs({ id });
  assert.equal((await sync.POST(json('/api/db/sync', { accountId: id, ...data }))).status, 200);
}

const realFetch = globalThis.fetch;
let outbound;
beforeEach(() => {
  resetDb();
  outbound = [];
  globalThis.fetch = async (target, init = {}) => {
    const url = String(target);
    outbound.push({ url, body: init.body ? String(init.body) : '' });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'google-access' });
    if (url.startsWith('https://gmail.googleapis.com/')) return Response.json({ id: `msg-${outbound.length}` });
    return Response.json({});
  };
  process.env.GOOGLE_CLIENT_ID = 'client';
  process.env.GOOGLE_CLIENT_SECRET = 'secret';
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.SETTINGS_ENCRYPTION_KEY;
});

const alice = {
  settings: {
    user_profile: { name: 'Alice Example', email: 'alice@example.com' },
    screening_answers: [{ question: 'Will you require visa sponsorship?', answer: 'No' }],
  },
  resumes: [{ id: 'r1', name: 'Alice CV', content: '# Alice Example\n- React', score: 80, atsFeedback: '', version: 1, createdAt: 1 }],
};

async function connectMailbox(userId) {
  await getDbPool().query(
    'INSERT INTO user_mail_accounts (userId, email, refreshToken, connectedAt) VALUES (?, ?, ?, ?)',
    [userId, 'alice.ai@gmail.com', 'refresh-token', Date.now()]
  );
}

const application = (to, company) => ({ to, company, jobTitle: 'Frontend Developer', subject: 'Application: Frontend Developer', body: 'Hello,\n\nPlease find my CV attached.\n\nAlice' });

test('AI keys are stored encrypted and come back readable', async () => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'test-key';
  await save('alice', { settings: { llm_config: { provider: 'openai', model: 'm', apiKey: 'ALICE-SECRET' }, jooble_api_key: 'JOOBLE-SECRET' } });
  const [rows] = await getDbPool().query('SELECT * FROM user_settings WHERE userId = ?', ['alice']);
  const stored = rows.map((r) => r.value).join('\n');
  assert.doesNotMatch(stored, /ALICE-SECRET|JOOBLE-SECRET/);
  assert.match(stored, /enc:v1:/);

  signInAs({ id: 'alice' });
  const data = (await (await sync.GET(new NextRequest(`${base}/api/db/sync`))).json()).data;
  assert.equal(data.settings.llm_config.apiKey, 'ALICE-SECRET');
  assert.equal(data.settings.jooble_api_key, 'JOOBLE-SECRET');
});

test('an AI can add a job, save a CV and draft answers that the extension reads back', async () => {
  await save('alice', alice);
  const ai = await aiToken('alice');

  const { saved } = await output(ai, 'add_jobs', { jobs: [{ title: 'Frontend Developer', company: 'Acme', url: 'https://boards.greenhouse.io/acme/jobs/1', source: 'Greenhouse' }] });
  assert.equal(saved.length, 1);
  const { resume } = await output(ai, 'save_resume', { name: 'CV for Acme', content: '# Alice Example\nReact developer' });
  assert.equal(resume.version, 1);
  assert.equal((await output(ai, 'save_resume', { name: 'CV for Acme', content: 'v2' })).resume.version, 2);

  const draft = await output(ai, 'save_application_draft', { jobId: saved[0].id, answers: { 'Why Acme?': 'I like the product.' }, resumeId: resume.id });
  assert.equal(draft.saved, true);

  signInAs({ id: 'alice' });
  const fromExtension = await (await drafts.GET(new NextRequest(`${base}/api/application-drafts?url=${encodeURIComponent('https://boards.greenhouse.io/acme/jobs/1/apply')}`))).json();
  assert.equal(fromExtension.draft.answers['Why Acme?'], 'I like the product.');
  assert.equal(fromExtension.draft.resumeId, resume.id);

  signInAs({ id: 'bob' });
  const forBob = await (await drafts.GET(new NextRequest(`${base}/api/application-drafts?url=${encodeURIComponent('https://boards.greenhouse.io/acme/jobs/1')}`))).json();
  assert.equal(forBob.draft, null);

  assert.deepEqual((await output(ai, 'get_screening_answers')).answers, alice.settings.screening_answers);
});

test('a saved CV comes back as a PDF', async () => {
  await save('alice', alice);
  signInAs({ id: 'alice' });
  const res = await pdf.GET(new NextRequest(`${base}/api/resumes/r1/pdf`), { params: Promise.resolve({ id: 'r1' }) });
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(Buffer.from(await res.arrayBuffer()).toString('latin1', 0, 8), /^%PDF-1\.4/);
  signInAs({ id: 'bob' });
  assert.equal((await pdf.GET(new NextRequest(`${base}/api/resumes/r1/pdf`), { params: Promise.resolve({ id: 'r1' }) })).status, 404);
});

test('email applications need a connected mailbox', async () => {
  await save('alice', alice);
  const ai = await aiToken('alice');
  const result = await output(ai, 'send_application_email', application('jobs@acme.com', 'Acme'));
  assert.equal(result.sent, false);
  assert.match(result.reason, /Connect Gmail/);
  assert.equal(outbound.length, 0);
});

test('IP Hire sends with the CV attached and never emails the same employer twice', async () => {
  await save('alice', alice);
  await connectMailbox('alice');
  const ai = await aiToken('alice');

  const first = await output(ai, 'send_application_email', application('jobs@acme.com', 'Acme Ltd'));
  assert.equal(first.sent, true);
  assert.equal(first.attachment, 'Alice_CV.pdf');
  const sent = outbound.find((o) => o.url.includes('gmail.googleapis.com'));
  const raw = Buffer.from(JSON.parse(sent.body).raw, 'base64url').toString('utf8');
  assert.match(raw, /To: jobs@acme\.com/);
  assert.match(raw, /application\/pdf; name="Alice_CV\.pdf"/);

  for (const [to, company] of [['careers@acme.com', 'Acme Careers'], ['hr@other.com', 'ACME']]) {
    const again = await output(ai, 'send_application_email', application(to, company));
    assert.equal(again.sent, false, `${to} ${company}`);
    assert.match(again.reason, /already emailed/);
  }

  const { applications } = await output(ai, 'list_applications');
  assert.equal(applications.length, 1);
  assert.equal(applications[0].company, 'Acme Ltd');
});

test('IP Hire keeps to the daily limit', async () => {
  await save('alice', { ...alice, settings: { ...alice.settings, email_daily_cap: 1 } });
  await connectMailbox('alice');
  const ai = await aiToken('alice');
  assert.equal((await output(ai, 'send_application_email', application('jobs@one.com', 'One'))).sent, true);
  const second = await output(ai, 'send_application_email', application('jobs@two.com', 'Two'));
  assert.equal(second.sent, false);
  assert.match(second.reason, /daily limit of 1/);
  assert.equal((await output(ai, 'get_sending_status')).remainingToday, 0);
});

test('mail header injection is refused', async () => {
  await save('alice', alice);
  await connectMailbox('alice');
  const ai = await aiToken('alice');
  const result = await output(ai, 'send_application_email', application('jobs@acme.com\r\nBcc: everyone@example.com', 'Acme'));
  assert.equal(result.sent, false);
});

test('forms the extension could not finish wait in the queue, and submitted ones reach the tracker', async () => {
  signInAs({ id: 'alice' });
  await queue.POST(json('/api/apply-queue', { url: 'https://jobs.example.com/1', title: 'Dev', company: 'Ex', status: 'waiting', reasons: ['The form has a captcha.'] }));
  await queue.POST(json('/api/apply-queue', { url: 'https://jobs.example.com/2', title: 'Dev 2', company: 'Ex2', status: 'submitted' }));
  const { items } = await (await queue.GET()).json();
  assert.deepEqual(items.map((i) => i.reasons), [['The form has a captcha.']]);

  const ai = await aiToken('alice');
  assert.equal((await output(ai, 'list_queue')).items.length, 1);
  assert.equal((await output(ai, 'list_applications')).applications[0].company, 'Ex2');
});

const tinyPdf = () => {
  const body = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n';
  return Buffer.from(body, 'latin1');
};

test("an AI's own PDF is kept and sent as it is", async () => {
  await save('alice', alice);
  await connectMailbox('alice');
  const ai = await aiToken('alice');
  const file = tinyPdf();

  const { resume } = await output(ai, 'save_resume', {
    name: 'ATS CV', content: '# Alice Example', pdfBase64: file.toString('base64'), filename: 'Alice Example CV.pdf',
  });
  assert.equal(resume.pdfSource, 'yours');

  signInAs({ id: 'alice' });
  const res = await pdf.GET(new NextRequest(`${base}/api/resumes/${resume.id}/pdf`), { params: Promise.resolve({ id: resume.id }) });
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), file);

  const sent = await output(ai, 'send_application_email', { ...application('jobs@acme.com', 'Acme'), resumeId: resume.id });
  assert.equal(sent.attachment, 'Alice_Example_CV.pdf');
  const raw = Buffer.from(JSON.parse(outbound.find((o) => o.url.includes('gmail')).body).raw, 'base64url').toString('utf8');
  assert.ok(raw.replace(/\r\n/g, '').includes(file.toString('base64')));
});

test('save_resume refuses files that are not clean PDFs, or too large', async () => {
  await save('alice', alice);
  const ai = await aiToken('alice');
  const attempts = [
    Buffer.from('<html>not a pdf</html>'),
    Buffer.from('%PDF-1.4\n<< /JavaScript (app.alert(1)) >>\n%%EOF\n', 'latin1'),
    Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024 + 10, 32), Buffer.from('%%EOF')]),
  ];
  for (const bad of attempts) {
    const result = await tool(ai, 'save_resume', { name: 'Bad', pdfBase64: bad.toString('base64') });
    assert.equal(result.isError, true);
  }
  const http = await tool(ai, 'save_resume', { name: 'Bad', pdfUrl: 'http://localhost/cv.pdf' });
  assert.equal(http.isError, true);
  assert.equal((await output(ai, 'list_resumes')).resumes.length, 1);
});
