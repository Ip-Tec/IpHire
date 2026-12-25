import { NextRequest, NextResponse } from 'next/server';
import { createChatResponse } from '@/lib/chatService';
import { requireUser } from '@/lib/requireUser';
import { errorMessage } from '@/lib/utils';

export async function POST(req: NextRequest) {
  try {
    const { refusal } = await requireUser();
    if (refusal) return refusal;

    return await createChatResponse(await req.json());
  } catch (err) {
    console.error('Error handling chat API request:', err);
    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}
