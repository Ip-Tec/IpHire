import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { requireUser } from '@/lib/requireUser';
import { getDbPool } from '@/lib/tidb';

// The answers an AI drafted for the job form at ?url=..., for the extension.
const pageKey = (value: string) => {
  try {
    const url = new URL(value);
    return `${url.host}${url.pathname.replace(/\/(apply|application)?\/?$/i, '')}`.toLowerCase();
  } catch {
    return '';
  }
};

export async function GET(req: NextRequest) {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;

  const key = pageKey(new URL(req.url).searchParams.get('url') || '');
  if (!key) return NextResponse.json({ success: true, draft: null });

  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_application_drafts WHERE userId = ?', [userId]);
  const row = rows.find((r) => r.jobUrl && pageKey(r.jobUrl) === key);
  if (!row) return NextResponse.json({ success: true, draft: null });

  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(row.answers);
  } catch {}
  return NextResponse.json({
    success: true,
    draft: { jobId: row.id, title: row.title, company: row.company, answers, coverLetter: row.coverLetter, resumeId: row.resumeId },
  });
}
