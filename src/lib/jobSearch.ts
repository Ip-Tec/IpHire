import type { JoobleJob, MuseJob } from './jobBoards';
import type { Job } from './db';

// One job search for every caller: the Job Discovery page and the MCP server.
// Jooble is used when a key is available; The Muse is the free fallback.

export type FoundJob = Omit<Job, 'createdAt'> & { source: 'jooble' | 'muse' };

const TAGS = [
  'React', 'TypeScript', 'Next.js', 'Tailwind', 'JavaScript', 'Node.js', 'Python', 'SQL',
  'Sales', 'Marketing', 'CRM', 'Excel', 'RN', 'ACLS', 'BLS', 'Patient Care', 'SaaS', 'Finance',
];

function tagsIn(text: string): string[] {
  const found = TAGS.filter((k) => new RegExp(`\\b${k.replace(/\./g, '\\.')}\\b`, 'i').test(text));
  return found.length > 0 ? found : ['Communication', 'Teamwork'];
}

const stripHtml = (html: string) => html.replace(/<[^>]*>/g, '');

/** The Jooble key from the environment. JOOBLE_API_KEY is the documented name; JOOBLE_KEY still works. */
export const envJoobleKey = () => process.env.JOOBLE_API_KEY || process.env.JOOBLE_KEY || '';

function museCategory(keywords: string): string {
  const k = keywords.toLowerCase();
  if (k.includes('tech') || k.includes('software') || k.includes('dev')) return 'Software Engineering';
  if (k.includes('health') || k.includes('nurse') || k.includes('medical')) return 'Healthcare';
  if (k.includes('sales') || k.includes('business dev')) return 'Sales';
  if (k.includes('finance') || k.includes('analyst') || k.includes('accounting')) return 'Accounting and Finance';
  if (k.includes('marketing') || k.includes('social media')) return 'Marketing';
  return '';
}

async function searchJooble(key: string, keywords: string, location: string, page: string): Promise<FoundJob[]> {
  const res = await fetch(`https://jooble.org/api/v2/jobs/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords, location, page }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.jobs || []).map((item: JoobleJob): FoundJob => {
    const description = stripHtml(item.snippet || '');
    return {
      id: `jooble-${item.id}`,
      title: item.title || 'Job Opening',
      company: item.company || 'Company',
      location: item.location || 'Remote',
      salary: item.salary || 'Not stated',
      remote: item.location?.toLowerCase().includes('remote') ? 'remote' : 'hybrid',
      jobType: 'fulltime',
      description,
      techStack: tagsIn(description),
      industry: keywords,
      url: item.link || '',
      source: 'jooble',
    };
  });
}

async function searchMuse(keywords: string, location: string, page: string): Promise<FoundJob[]> {
  let url = `https://www.themuse.com/api/public/jobs?page=${encodeURIComponent(page)}`;
  const category = museCategory(keywords);
  if (category) url += `&category=${encodeURIComponent(category)}`;
  if (location) url += `&location=${encodeURIComponent(location)}`;

  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`The Muse API returned status ${res.status}`);
  const data = await res.json();
  return (data.results || []).map((item: MuseJob): FoundJob => {
    const description = stripHtml(item.contents || '');
    const place = item.locations?.[0]?.name || 'Remote';
    return {
      id: `muse-${item.id}`,
      title: item.name || 'Job Opening',
      company: item.company?.name || 'Company',
      location: place,
      salary: 'Not stated',
      remote: place.toLowerCase().includes('remote') ? 'remote' : 'hybrid',
      jobType: 'fulltime',
      description,
      techStack: tagsIn(description),
      industry: keywords,
      url: item.refs?.landing_page || '',
      source: 'muse',
    };
  });
}

export async function searchJobs(input: {
  keywords?: string;
  location?: string;
  page?: string | number;
  joobleKey?: string;
}): Promise<FoundJob[]> {
  const keywords = input.keywords?.trim() || 'software developer';
  const location = input.location?.trim() || '';
  const page = String(input.page || '1');
  const joobleKey = input.joobleKey || envJoobleKey();

  if (joobleKey) {
    try {
      const jobs = await searchJooble(joobleKey, keywords, location || 'Remote', page);
      if (jobs.length > 0) return jobs;
    } catch (err) {
      console.warn('Jooble search failed, using The Muse instead:', err);
    }
  }
  return searchMuse(keywords, location, page);
}
