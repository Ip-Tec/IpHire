import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { appOrigin, checkAuthorizeRequest, createAuthorizationCode, redirectWith } from '@/lib/oauth';

// The Allow / Deny form on /oauth/authorize posts here.
export async function POST(req: NextRequest) {
  // Only IP Hire's own page may send this form
  const origin = req.headers.get('origin');
  if (origin && origin !== appOrigin(req) && origin !== new URL(req.url).origin) {
    return NextResponse.json({ error: 'This request did not come from IP Hire.' }, { status: 403 });
  }

  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: 'Please sign in to continue.' }, { status: 401 });

  const form = await req.formData();
  const params = { get: (name: string) => (typeof form.get(name) === 'string' ? (form.get(name) as string) : null) };
  const checked = await checkAuthorizeRequest(params);
  if (!checked.request) return NextResponse.json({ error: checked.error }, { status: 400 });
  const request = checked.request;

  if (form.get('decision') !== 'allow') {
    return NextResponse.redirect(redirectWith(request.redirectUri, { error: 'access_denied', state: request.state }), 303);
  }

  const code = await createAuthorizationCode({
    clientId: request.client.clientId,
    userId,
    redirectUri: request.redirectUri,
    codeChallenge: request.codeChallenge,
  });
  return NextResponse.redirect(redirectWith(request.redirectUri, { code, state: request.state }), 303);
}
