import crypto from 'crypto';

// Sending mail from the person's own Gmail through the Gmail API, with the
// gmail.send scope only: IP Hire can send, but cannot read the mailbox.

export const GMAIL_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.send'];

function clientConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('Gmail sending is not set up: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing.');
  return { clientId, clientSecret };
}

export const gmailRedirectUri = (origin: string) => `${origin}/api/gmail/callback`;

export function gmailConsentUrl(origin: string, state: string): string {
  const { clientId } = clientConfig();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: gmailRedirectUri(origin),
    response_type: 'code',
    scope: GMAIL_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  }).toString();
  return url.toString();
}

async function tokenRequest(params: Record<string, string>) {
  const { clientId, clientSecret } = clientConfig();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google refused the request: ${data.error_description || data.error || res.status}`);
  return data as { access_token: string; refresh_token?: string; scope?: string };
}

/** Exchanges the code from Google's consent page for a refresh token and the mailbox address. */
export async function connectGmail(origin: string, code: string): Promise<{ email: string; refreshToken: string }> {
  const tokens = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: gmailRedirectUri(origin) });
  if (!tokens.refresh_token) throw new Error('Google did not return a refresh token. Remove IP Hire from your Google account permissions and connect again.');
  if (!tokens.scope?.includes('gmail.send')) throw new Error('Permission to send mail was not granted.');
  const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  }).then((r) => r.json());
  if (!info.email) throw new Error('Google did not say which mailbox was connected.');
  return { email: String(info.email), refreshToken: tokens.refresh_token };
}

export async function revokeGmail(refreshToken: string): Promise<void> {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: 'POST' }).catch(() => undefined);
}

// ---- Building the message ----

const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

function encodeHeader(value: string): string {
  const clean = oneLine(value);
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

const base64Lines = (data: Buffer) => data.toString('base64').replace(/.{76}/g, '$&\r\n');

export interface Attachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export function buildMessage(input: {
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  attachments?: Attachment[];
}): string {
  const boundary = `iphire-${crypto.randomBytes(12).toString('hex')}`;
  const from = input.fromName ? `${encodeHeader(input.fromName)} <${oneLine(input.fromEmail)}>` : oneLine(input.fromEmail);
  const lines = [
    `From: ${from}`,
    `To: ${oneLine(input.to)}`,
    `Subject: ${encodeHeader(input.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(Buffer.from(input.text, 'utf8')),
  ];
  for (const file of input.attachments ?? []) {
    const name = oneLine(file.filename).replace(/["\\]/g, '');
    lines.push(
      `--${boundary}`,
      `Content-Type: ${file.contentType}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      base64Lines(file.content)
    );
  }
  lines.push(`--${boundary}--`, '');
  return lines.join('\r\n');
}

/** Sends a built message from the connected mailbox. Returns Gmail's message id. */
export async function sendGmail(refreshToken: string, message: string): Promise<string> {
  const { access_token } = await tokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' });
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(message, 'utf8').toString('base64url') }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gmail did not send the message: ${data.error?.message || res.status}`);
  return String(data.id);
}
