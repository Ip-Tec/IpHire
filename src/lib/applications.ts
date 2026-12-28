import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool } from './tidb';
import { loadSettings } from './userData';
import { decryptSecret } from './secrets';
import { buildMessage, sendGmail } from './gmail';
import { textToPdf } from './pdf';

// IP Hire's own submit step for email applications: it sends from the
// person's connected Gmail, keeps to their daily limit and never emails the
// same employer twice.

export const DEFAULT_DAILY_CAP = 20;
const MAX_DAILY_CAP = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

// Shared mail domains: here the employer is told apart by full address and company name.
const SHARED_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'yandex.com', 'zoho.com',
]);

const EMAIL = /^[^\s@<>()",;:]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export const normalizeCompany = (name: string) =>
  name.toLowerCase().replace(/\b(inc|ltd|llc|plc|gmbh|limited|corp|co|company)\b\.?/g, '').replace(/[^a-z0-9]/g, '');

export function employerKey(address: string): string {
  const domain = address.split('@')[1]?.toLowerCase() || '';
  return SHARED_DOMAINS.has(domain) ? address.toLowerCase() : domain;
}

export async function mailAccount(userId: string): Promise<{ email: string; refreshToken: string } | null> {
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_mail_accounts WHERE userId = ?', [userId]);
  if (!rows[0]) return null;
  return { email: rows[0].email, refreshToken: decryptSecret(rows[0].refreshToken) };
}

async function sentEmails(userId: string) {
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_sent_emails WHERE userId = ?', [userId]);
  return rows.filter((r) => r.status !== 'failed');
}

export async function sendingStatus(userId: string) {
  const settings = await loadSettings(getDbPool(), userId);
  const cap = Math.min(Math.max(Number(settings.email_daily_cap) || DEFAULT_DAILY_CAP, 1), MAX_DAILY_CAP);
  const account = await mailAccount(userId).catch(() => null);
  const sent = await sentEmails(userId);
  const today = sent.filter((r) => Number(r.sentAt) > Date.now() - DAY_MS).length;
  return {
    connected: Boolean(account),
    mailbox: account?.email ?? null,
    dailyCap: cap,
    sentInLast24Hours: today,
    remainingToday: Math.max(cap - today, 0),
  };
}

export async function resumeFor(userId: string, resumeId?: string) {
  const db = getDbPool();
  const [rows] = resumeId
    ? await db.query<RowDataPacket[]>('SELECT * FROM user_resumes WHERE userId = ? AND id = ?', [userId, resumeId])
    : await db.query<RowDataPacket[]>('SELECT * FROM user_resumes WHERE userId = ? ORDER BY createdAt DESC LIMIT 1', [userId]);
  return rows[0] ?? null;
}

export function resumePdf(resume: { name: string; content: string }, author = '') {
  const base = String(resume.name || 'CV').replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9 _-]+/g, '').trim() || 'CV';
  return { filename: `${base.replace(/\s+/g, '_')}.pdf`, content: textToPdf(resume.content, base, author) };
}

/** The PDF to send or upload for a CV: the AI's own file when it made one, otherwise one IP Hire writes. */
export async function resumeAttachment(userId: string, resume: { id: string; name: string; content: string }) {
  const [rows] = await getDbPool().query<RowDataPacket[]>(
    'SELECT * FROM user_resume_files WHERE userId = ? AND resumeId = ?',
    [userId, resume.id]
  );
  if (rows[0]) return { filename: String(rows[0].filename), content: Buffer.from(String(rows[0].data), 'base64') };
  const settings = await loadSettings(getDbPool(), userId);
  return resumePdf(resume, String(settings.user_profile?.name || ''));
}

export interface EmailApplication {
  to: string;
  company: string;
  jobTitle: string;
  subject: string;
  body: string;
  jobId?: string;
  resumeId?: string;
}

export type SendResult =
  | { sent: true; messageId: string; to: string; attachment: string; remainingToday: number }
  | { sent: false; reason: string };

export async function sendApplicationEmail(userId: string, input: EmailApplication): Promise<SendResult> {
  const to = input.to.trim();
  const company = input.company.trim();
  if (!EMAIL.test(to)) return { sent: false, reason: 'The address is not a single valid email address.' };
  if (!company) return { sent: false, reason: 'The company name is needed, so no employer is emailed twice.' };
  if (!input.subject.trim() || !input.body.trim()) return { sent: false, reason: 'The subject and the message are needed.' };
  if (input.body.length > 10000 || input.subject.length > 200) return { sent: false, reason: 'The message is too long.' };

  const account = await mailAccount(userId);
  if (!account) return { sent: false, reason: 'No mailbox is connected. Connect Gmail in IP Hire settings first.' };

  const status = await sendingStatus(userId);
  if (status.remainingToday <= 0) {
    return { sent: false, reason: `The daily limit of ${status.dailyCap} application emails is reached. Try again tomorrow.` };
  }

  const key = employerKey(to);
  const companyKey = normalizeCompany(company);
  const earlier = (await sentEmails(userId)).find(
    (r) => r.toAddress.toLowerCase() === to.toLowerCase() || r.employerKey === key || (companyKey && normalizeCompany(r.company) === companyKey)
  );
  if (earlier) {
    return { sent: false, reason: `${earlier.company} was already emailed on ${new Date(Number(earlier.sentAt)).toISOString().slice(0, 10)}.` };
  }

  const resume = await resumeFor(userId, input.resumeId);
  if (!resume) return { sent: false, reason: 'No CV is saved yet. Save one with save_resume first.' };
  const pdf = await resumeAttachment(userId, { id: String(resume.id), name: String(resume.name), content: String(resume.content) });

  const settings = await loadSettings(getDbPool(), userId);
  const fromName = String(settings.user_profile?.name || '');

  // Record the send before it happens, so two requests at once can't both email this employer
  const db = getDbPool();
  const id = crypto.randomUUID();
  const subject = input.subject.trim().slice(0, 200);
  await db.query(
    'INSERT INTO user_sent_emails (userId, id, toAddress, employerKey, company, jobId, subject, status, gmailMessageId, sentAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, id, to, key, company, input.jobId || null, subject, 'sending', null, Date.now()]
  );

  let messageId: string;
  try {
    const message = buildMessage({
      fromName,
      fromEmail: account.email,
      to,
      subject,
      text: input.body,
      attachments: [{ filename: pdf.filename, contentType: 'application/pdf', content: pdf.content }],
    });
    messageId = await sendGmail(account.refreshToken, message);
  } catch (err) {
    await db.query('UPDATE user_sent_emails SET status = ? WHERE id = ? AND userId = ?', ['failed', id, userId]);
    return { sent: false, reason: err instanceof Error ? err.message : 'Gmail did not send the message.' };
  }

  await db.query('UPDATE user_sent_emails SET status = ?, gmailMessageId = ? WHERE id = ? AND userId = ?', ['sent', messageId, id, userId]);
  await db.query(
    'INSERT INTO user_applications (userId, id, jobId, title, company, location, salary, remote, status, dateApplied, notes, followUps, jobDesc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, crypto.randomUUID(), input.jobId || null, input.jobTitle.trim() || subject, company, 'Not stated', 'Not stated', 'Not stated', 'applied', Date.now(), `Emailed to ${to} from ${account.email} by IP Hire.`, 0, null]
  );
  return { sent: true, messageId, to, attachment: pdf.filename, remainingToday: status.remainingToday - 1 };
}
