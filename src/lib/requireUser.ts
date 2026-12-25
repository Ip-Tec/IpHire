import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from './auth';

type SignedIn = { userId: string; refusal?: undefined };
type Refused = { userId?: undefined; refusal: NextResponse };

/**
 * Checks the login inside the route itself, so a route stays private even if
 * it is missing from the list in middleware.ts.
 */
export async function requireUser(): Promise<SignedIn | Refused> {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    const message = 'Please sign in to continue.';
    return { refusal: NextResponse.json({ success: false, error: message, message }, { status: 401 }) };
  }
  return { userId };
}
