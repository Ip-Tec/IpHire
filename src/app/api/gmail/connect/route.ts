import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { appOrigin, randomToken } from '@/lib/oauth';
import { gmailConsentUrl } from '@/lib/gmail';
import { errorMessage } from '@/lib/utils';

// Starts connecting the person's Gmail for sending applications.
export async function GET(req: NextRequest) {
  const { refusal } = await requireUser();
  if (refusal) return refusal;

  try {
    const state = randomToken();
    const res = NextResponse.redirect(gmailConsentUrl(appOrigin(req), state));
    res.cookies.set('iphire_gmail_state', state, {
      httpOnly: true,
      secure: appOrigin(req).startsWith('https://'),
      sameSite: 'lax',
      path: '/api/gmail',
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return NextResponse.json({ success: false, error: errorMessage(err) }, { status: 500 });
  }
}
