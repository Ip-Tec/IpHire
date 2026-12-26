import { NextRequest, NextResponse } from 'next/server';
import { getDbPool, testDbConnection } from '@/lib/tidb';
import { requireUser } from '@/lib/requireUser';
import { loadUserData, saveUserData } from '@/lib/userData';
import { errorMessage } from '@/lib/utils';

export async function GET() {
  try {
    const { userId, refusal } = await requireUser();
    if (refusal) return refusal;

    const connTest = await testDbConnection();
    if (!connTest.success) {
      return NextResponse.json({ success: false, message: connTest.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: await loadUserData(getDbPool(), userId) });
  } catch (error) {
    console.error('Database pull/check failed:', error);
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId, refusal } = await requireUser();
    if (refusal) return refusal;

    // A tab left open from one account must not upload into the account that
    // has since signed in on the same browser.
    const body = await req.json();
    if (body.accountId !== userId) {
      const message = 'This page belongs to a different account. Please reload it.';
      return NextResponse.json({ success: false, error: message, message }, { status: 409 });
    }

    const connTest = await testDbConnection();
    if (!connTest.success) {
      return NextResponse.json({ success: false, message: connTest.message }, { status: 500 });
    }

    const db = getDbPool();
    await saveUserData(db, userId, body);

    // Return the merged set so the browser can catch up
    return NextResponse.json({ success: true, data: await loadUserData(db, userId) });
  } catch (error) {
    console.error('Database push/sync failed:', error);
    return NextResponse.json({ success: false, error: errorMessage(error) }, { status: 500 });
  }
}
