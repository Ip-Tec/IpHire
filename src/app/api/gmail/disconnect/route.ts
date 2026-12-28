import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { mailAccount } from '@/lib/applications';
import { revokeGmail } from '@/lib/gmail';
import { getDbPool } from '@/lib/tidb';
import { errorMessage } from '@/lib/utils';

// Disconnects the mailbox and asks Google to withdraw IP Hire's permission.
export async function POST() {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;
  try {
    const account = await mailAccount(userId).catch(() => null);
    if (account) await revokeGmail(account.refreshToken);
    await getDbPool().query('DELETE FROM user_mail_accounts WHERE userId = ?', [userId]);
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: errorMessage(err) }, { status: 500 });
  }
}
