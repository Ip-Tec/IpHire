import { NextRequest, NextResponse } from 'next/server';
import { appOrigin, corsHeaders, userFromBearer } from '@/lib/oauth';
import { handleMessage } from '@/lib/mcp/server';

// The MCP endpoint that Claude, ChatGPT and other AI clients connect to.
// Every call needs an access token from IP Hire's own OAuth sign-in.

function signInNeeded(req: NextRequest) {
  const metadata = `${appOrigin(req)}/.well-known/oauth-protected-resource`;
  return NextResponse.json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Sign in to IP Hire to use this server.' } },
    {
      status: 401,
      headers: { ...corsHeaders, 'WWW-Authenticate': `Bearer resource_metadata="${metadata}", scope="iphire"` },
    }
  );
}

export async function POST(req: NextRequest) {
  const userId = await userFromBearer(req);
  if (!userId) return signInNeeded(req);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
      { status: 400, headers: corsHeaders }
    );
  }

  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.map((m) => handleMessage(userId, m)))).filter(Boolean);
    if (replies.length === 0) return new NextResponse(null, { status: 202, headers: corsHeaders });
    return NextResponse.json(replies, { headers: corsHeaders });
  }

  const reply = await handleMessage(userId, body as Parameters<typeof handleMessage>[1]);
  if (!reply) return new NextResponse(null, { status: 202, headers: corsHeaders });
  return NextResponse.json(reply, { headers: corsHeaders });
}

// No server-sent event stream: every answer comes back on the POST itself.
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { ...corsHeaders, Allow: 'POST, OPTIONS' } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { ...corsHeaders, Allow: 'POST, OPTIONS' } });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}
