import { NextResponse } from 'next/server';

// The cloud tables do not record which user a row belongs to, so reading or
// writing them mixes every account's data together. Set this to true only once
// every table has an owner and every query filters by the signed-in user.
const TABLES_HAVE_OWNERS: boolean = false;

/** Returns a refusal while the shared tables are unsafe to use, otherwise null. */
export function refuseSharedData(): NextResponse | null {
  if (TABLES_HAVE_OWNERS) return null;
  const message = 'Cloud sync and Auto-Pilot are paused while we separate each account\'s data. Your work is still saved in this browser.';
  return NextResponse.json({ success: false, error: message, message }, { status: 503 });
}
