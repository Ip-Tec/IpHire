import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { appOrigin } from '@/lib/oauth';
import { connectGmail } from '@/lib/gmail';
import { encryptSecret } from '@/lib/secrets';
import { getDbPool } from '@/lib/tidb';

// Google sends the person back here after they allow (or refuse) sending.
export async function GET(req: NextRequest) {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;

  const origin = appOrigin(req);
  const back = (result: string) => {
    const res = NextResponse.redirect(`${origin}/dashboard?gmail=${result}`);
    res.cookies.set('iphire_gmail_state', '', { path: '/api/gmail', maxAge: 0 });
    return res;
  };

  const params = new URL(req.url).searchParams;
  const state = params.get('state');
  const expected = req.cookies.get('iphire_gmail_state')?.value;
  if (!state || !expected || state !== expected) return back('error');
  if (params.get('error') || !params.get('code')) return back('cancelled');

  try {
    const { email, refreshToken } = await connectGmail(origin, params.get('code') as string);
    await getDbPool().query(
      'INSERT INTO user_mail_accounts (userId, email, refreshToken, connectedAt) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE email=VALUES(email), refreshToken=VALUES(refreshToken), connectedAt=VALUES(connectedAt)',
      [userId, email, encryptSecret(refreshToken), Date.now()]
    );
    return back('connected');
  } catch (err) {
    console.error('Gmail connect failed:', err);
    return back('error');
  }
}
