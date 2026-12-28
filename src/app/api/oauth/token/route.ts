import { NextRequest, NextResponse } from 'next/server';
import { corsHeaders, exchangeCode, refreshTokens, type TokenResult } from '@/lib/oauth';

const noStore = { ...corsHeaders, 'Cache-Control': 'no-store', Pragma: 'no-cache' };

async function readForm(req: NextRequest): Promise<URLSearchParams> {
  const type = req.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    const body = await req.json();
    return new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
  }
  return new URLSearchParams(await req.text());
}

export async function POST(req: NextRequest) {
  let form: URLSearchParams;
  try {
    form = await readForm(req);
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400, headers: noStore });
  }

  const clientId = form.get('client_id') || '';
  let result: TokenResult;

  switch (form.get('grant_type')) {
    case 'authorization_code':
      result = await exchangeCode({
        code: form.get('code') || '',
        clientId,
        redirectUri: form.get('redirect_uri') || '',
        codeVerifier: form.get('code_verifier') || '',
      });
      break;
    case 'refresh_token':
      result = await refreshTokens({ refreshToken: form.get('refresh_token') || '', clientId });
      break;
    default:
      return NextResponse.json({ error: 'unsupported_grant_type' }, { status: 400, headers: noStore });
  }

  if (!result.tokens) return NextResponse.json({ error: result.error }, { status: 400, headers: noStore });
  return NextResponse.json(result.tokens, { headers: noStore });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}
