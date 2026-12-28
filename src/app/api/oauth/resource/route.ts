import { NextRequest, NextResponse } from 'next/server';
import { appOrigin, corsHeaders, SCOPE } from '@/lib/oauth';

// Served at /.well-known/oauth-protected-resource (see next.config.ts).
export async function GET(req: NextRequest) {
  const origin = appOrigin(req);
  return NextResponse.json(
    {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'IP Hire',
    },
    { headers: corsHeaders }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}
