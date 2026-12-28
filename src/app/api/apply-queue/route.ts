import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { requireUser } from '@/lib/requireUser';
import { getDbPool } from '@/lib/tidb';
import { errorMessage } from '@/lib/utils';

// The extension reports here each form it submitted, and each form that
// waits for the person (a question with no saved answer, a captcha, an account).

export async function GET() {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_apply_queue WHERE userId = ? AND status = ?', [userId, 'waiting']);
  const items = rows
    .map((r) => {
      let reasons: string[] = [];
      try {
        reasons = JSON.parse(r.reasons);
      } catch {}
      return { id: r.id, url: r.url, title: r.title, company: r.company, reasons, createdAt: r.createdAt };
    })
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
  return NextResponse.json({ success: true, items });
}

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export async function POST(req: NextRequest) {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;
  try {
    const body = await req.json();
    const url = clip(body.url, 2000);
    if (!/^https?:\/\//i.test(url)) return NextResponse.json({ success: false, error: 'A page address is needed.' }, { status: 400 });
    const status = body.status === 'submitted' ? 'submitted' : 'waiting';
    const title = clip(body.title, 255) || 'Job application';
    const company = clip(body.company, 255) || new URL(url).hostname;
    const reasons = Array.isArray(body.reasons) ? body.reasons.filter((r: unknown) => typeof r === 'string').slice(0, 20).map((r: string) => r.slice(0, 300)) : [];

    const db = getDbPool();
    const id = crypto.randomUUID();
    await db.query(
      'INSERT INTO user_apply_queue (userId, id, url, title, company, status, reasons, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, id, url, title, company, status, JSON.stringify(reasons), Date.now()]
    );
    if (status === 'submitted') {
      await db.query(
        'INSERT INTO user_applications (userId, id, jobId, title, company, location, salary, remote, status, dateApplied, notes, followUps, jobDesc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, crypto.randomUUID(), clip(body.jobId, 255) || null, title, company, 'Not stated', 'Not stated', 'Not stated', 'applied', Date.now(), `Submitted by the IP Hire extension on ${url}`, 0, null]
      );
    }
    return NextResponse.json({ success: true, id, status });
  } catch (err) {
    return NextResponse.json({ success: false, error: errorMessage(err) }, { status: 500 });
  }
}
