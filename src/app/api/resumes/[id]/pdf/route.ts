import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { resumeFor, resumePdf } from '@/lib/applications';

// A saved CV as a PDF, for downloads and for the extension to upload to job forms.
// "latest" gives the newest CV.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { userId, refusal } = await requireUser();
  if (refusal) return refusal;

  const { id } = await params;
  const resume = await resumeFor(userId, id === 'latest' ? undefined : id);
  if (!resume) return NextResponse.json({ success: false, error: 'No CV with that id.' }, { status: 404 });

  const pdf = resumePdf({ name: String(resume.name), content: String(resume.content) });
  return new NextResponse(new Uint8Array(pdf.content), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${pdf.filename}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
