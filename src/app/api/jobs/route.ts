import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireUser';
import { errorMessage } from '@/lib/utils';
import { searchJobs } from '@/lib/jobSearch';

export async function GET(req: NextRequest) {
  try {
    const { refusal } = await requireUser();
    if (refusal) return refusal;

    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category') || '';

    // The person's own Jooble key comes in a header, so it never ends up in an
    // address that servers and proxies write to their logs.
    const jobs = await searchJobs({
      keywords: category,
      location: searchParams.get('location') || '',
      page: searchParams.get('page') || '1',
      joobleKey: req.headers.get('x-jooble-key') || undefined,
    });

    const results = jobs.map((job) => ({
      ...job,
      description: job.description.slice(0, 500) + '...',
      industry: category || 'General',
      createdAt: Date.now(),
    }));
    return NextResponse.json({ results });
  } catch (error) {
    console.error('Jobs API Router error:', error);
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
