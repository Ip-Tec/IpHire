import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool } from './tidb';

// Sign-in for AI clients (Claude, ChatGPT and others) that connect to /api/mcp.
// This is OAuth 2.1 with PKCE and dynamic client registration, which is what
// MCP clients expect. Codes and tokens are stored only as SHA-256 hashes.

export const SCOPE = 'iphire';
const CODE_LIFETIME_MS = 10 * 60 * 1000;
const ACCESS_LIFETIME_MS = 60 * 60 * 1000;
const REFRESH_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export const randomToken = () => crypto.randomBytes(32).toString('base64url');
export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

/** The public address of this app, used in metadata and redirects. */
export function appOrigin(req: Request): string {
  const configured = process.env.APP_URL || process.env.NEXTAUTH_URL;
  return (configured || new URL(req.url).origin).replace(/\/+$/, '');
}

/** Redirect addresses a client may register: https anywhere, http only on this machine. */
export function isAllowedRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export interface OAuthClient {
  clientId: string;
  name: string;
  redirectUris: string[];
}

export async function findClient(clientId: string): Promise<OAuthClient | null> {
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM oauth_clients WHERE clientId = ?', [clientId]);
  const row = rows[0];
  if (!row) return null;
  return { clientId: row.clientId, name: row.name, redirectUris: JSON.parse(row.redirectUris) };
}

export async function registerClient(name: string, redirectUris: string[]): Promise<OAuthClient> {
  const clientId = `iphire-${randomToken()}`;
  await getDbPool().query(
    'INSERT INTO oauth_clients (clientId, name, redirectUris, createdAt) VALUES (?, ?, ?, ?)',
    [clientId, name, JSON.stringify(redirectUris), Date.now()]
  );
  return { clientId, name, redirectUris };
}

export async function createAuthorizationCode(input: {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
}): Promise<string> {
  const code = randomToken();
  await getDbPool().query(
    'INSERT INTO oauth_codes (codeHash, clientId, userId, redirectUri, codeChallenge, expiresAt, used) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [sha256(code), input.clientId, input.userId, input.redirectUri, input.codeChallenge, Date.now() + CODE_LIFETIME_MS, 0]
  );
  return code;
}

const pkceMatches = (verifier: string, challenge: string) =>
  crypto.createHash('sha256').update(verifier).digest('base64url') === challenge;

/** Whether an UPDATE changed a row. A missing result counts as changed. */
function changedRow(result: unknown): boolean {
  if (result && typeof result === 'object' && 'affectedRows' in result) {
    return (result as { affectedRows: number }).affectedRows > 0;
  }
  return true;
}

export interface TokenSet {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

async function issueTokens(clientId: string, userId: string): Promise<TokenSet> {
  const db = getDbPool();
  const access = randomToken();
  const refresh = randomToken();
  const now = Date.now();
  for (const [token, kind, lifetime] of [[access, 'access', ACCESS_LIFETIME_MS], [refresh, 'refresh', REFRESH_LIFETIME_MS]] as const) {
    await db.query(
      'INSERT INTO oauth_tokens (tokenHash, kind, clientId, userId, expiresAt, revoked, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [sha256(token), kind, clientId, userId, now + lifetime, 0, now]
    );
  }
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_LIFETIME_MS / 1000, refresh_token: refresh, scope: SCOPE };
}

export type TokenResult = { tokens: TokenSet; error?: undefined } | { error: string; tokens?: undefined };

export async function exchangeCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<TokenResult> {
  const db = getDbPool();
  const codeHash = sha256(input.code);
  const [rows] = await db.query<RowDataPacket[]>('SELECT * FROM oauth_codes WHERE codeHash = ?', [codeHash]);
  const row = rows[0];
  if (!row || Number(row.used) !== 0 || Number(row.expiresAt) < Date.now()) return { error: 'invalid_grant' };
  if (row.clientId !== input.clientId || row.redirectUri !== input.redirectUri) return { error: 'invalid_grant' };
  if (!pkceMatches(input.codeVerifier, row.codeChallenge)) return { error: 'invalid_grant' };

  // A code works once, even if two requests race for it
  const [result] = await db.query('UPDATE oauth_codes SET used = ? WHERE codeHash = ? AND used = ?', [1, codeHash, 0]);
  if (!changedRow(result)) return { error: 'invalid_grant' };

  return { tokens: await issueTokens(row.clientId, row.userId) };
}

export async function refreshTokens(input: { refreshToken: string; clientId: string }): Promise<TokenResult> {
  const db = getDbPool();
  const tokenHash = sha256(input.refreshToken);
  const [rows] = await db.query<RowDataPacket[]>('SELECT * FROM oauth_tokens WHERE tokenHash = ?', [tokenHash]);
  const row = rows[0];
  if (!row || row.kind !== 'refresh' || Number(row.revoked) !== 0 || Number(row.expiresAt) < Date.now()) return { error: 'invalid_grant' };
  if (row.clientId !== input.clientId) return { error: 'invalid_grant' };

  // Refresh tokens rotate: each one is good for a single use
  const [result] = await db.query('UPDATE oauth_tokens SET revoked = ? WHERE tokenHash = ? AND revoked = ?', [1, tokenHash, 0]);
  if (!changedRow(result)) return { error: 'invalid_grant' };

  return { tokens: await issueTokens(row.clientId, row.userId) };
}

/** The userId behind a "Bearer ..." header, or null when the token is missing, expired or revoked. */
export async function userFromBearer(req: Request): Promise<string | null> {
  const header = req.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM oauth_tokens WHERE tokenHash = ?', [sha256(match[1])]);
  const row = rows[0];
  if (!row || row.kind !== 'access' || Number(row.revoked) !== 0 || Number(row.expiresAt) < Date.now()) return null;
  return row.userId;
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};

export interface AuthorizeRequest {
  client: OAuthClient;
  redirectUri: string;
  codeChallenge: string;
  state: string;
}

/** Checks the parameters of an authorization request before anyone is asked to allow it. */
export async function checkAuthorizeRequest(params: {
  get(name: string): string | null;
}): Promise<{ request: AuthorizeRequest; error?: undefined } | { error: string; request?: undefined }> {
  const clientId = params.get('client_id') || '';
  const redirectUri = params.get('redirect_uri') || '';
  const codeChallenge = params.get('code_challenge') || '';

  if (params.get('response_type') !== 'code') return { error: 'Only response_type=code is supported.' };
  const client = clientId ? await findClient(clientId) : null;
  if (!client) return { error: 'This app is not registered with IP Hire.' };
  if (!client.redirectUris.includes(redirectUri)) return { error: 'The return address does not match the one this app registered.' };
  if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
    return { error: 'A PKCE code challenge (S256) is required.' };
  }
  return { request: { client, redirectUri, codeChallenge, state: params.get('state') || '' } };
}

/** The client's return address with the given answer added to it. */
export function redirectWith(redirectUri: string, values: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(values)) if (value) url.searchParams.set(key, value);
  return url.toString();
}
