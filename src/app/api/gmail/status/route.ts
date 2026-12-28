import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { sendingStatus } from '@/lib/applications';
import { errorMessage } from '@/lib/utils';

export async function GET() {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;
  try {
    return NextResponse.json({ success: true, ...(await sendingStatus(userId)), configured: Boolean(process.env.GOOGLE_CLIENT_ID) });
  } catch (err) {
    return NextResponse.json({ success: false, error: errorMessage(err) }, { status: 500 });
  }
}
