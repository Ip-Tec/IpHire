import { NextRequest, NextResponse } from 'next/server';
import { corsHeaders, isAllowedRedirect, registerClient } from '@/lib/oauth';

// Dynamic client registration (RFC 7591), which MCP clients use the first time they connect.
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_client_metadata' }, { status: 400, headers: corsHeaders });
  }

  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
  if (redirectUris.length === 0 || redirectUris.length > 5 || !redirectUris.every(isAllowedRedirect)) {
    return NextResponse.json(
      { error: 'invalid_redirect_uri', error_description: 'Give one to five https return addresses (http only for localhost).' },
      { status: 400, headers: corsHeaders }
    );
  }
  const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'AI assistant';

  const client = await registerClient(name, redirectUris);
  return NextResponse.json(
    {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    { status: 201, headers: corsHeaders }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}
