import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool } from '@/lib/tidb';
import { searchJobs } from '@/lib/jobSearch';

// The tools an AI client can call. Every query is limited to the signed-in
// person's userId. None of these tools change anything yet.

type Args = Record<string, unknown>;

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
  annotations: { readOnlyHint: boolean; openWorldHint: boolean };
  run: (userId: string, args: Args) => Promise<unknown>;
}

const text = (value: unknown, max = 200) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

function count(value: unknown, fallback: number, max: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return (value as T) ?? fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function setting<T>(userId: string, key: string, fallback: T): Promise<T> {
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_settings WHERE userId = ?', [userId]);
  const row = rows.find((r) => r.key === key);
  return row ? parseJson<T>(row.value, fallback) : fallback;
}

export const tools: ToolDefinition[] = [
  {
    name: 'get_profile',
    title: 'Get profile',
    description: "The person's job profile: name, contact details, title, skills, experience, education, preferred roles, location, remote preference and salary expectations. API keys are never included.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId) => ({ profile: await setting<Record<string, unknown>>(userId, 'user_profile', {}) }),
  },
  {
    name: 'list_resumes',
    title: 'List CVs',
    description: "The person's saved CVs, newest first, without their text. Use get_resume to read one.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId) => {
      const [rows] = await getDbPool().query<RowDataPacket[]>(
        'SELECT * FROM user_resumes WHERE userId = ? ORDER BY createdAt DESC',
        [userId]
      );
      return { resumes: rows.map((r) => ({ id: r.id, name: r.name, version: r.version, atsScore: r.score, createdAt: r.createdAt })) };
    },
  },
  {
    name: 'get_resume',
    title: 'Get CV',
    description: 'The full text of one CV. Leave id out for the newest one.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'A CV id from list_resumes.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId, args) => {
      const id = text(args.id, 255);
      const [rows] = id
        ? await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_resumes WHERE userId = ? AND id = ?', [userId, id])
        : await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_resumes WHERE userId = ? ORDER BY createdAt DESC LIMIT 1', [userId]);
      const r = rows[0];
      if (!r) return { resume: null, message: id ? 'No CV with that id.' : 'No CV has been saved yet.' };
      return { resume: { id: r.id, name: r.name, version: r.version, atsScore: r.score, content: r.content, createdAt: r.createdAt } };
    },
  },
  {
    name: 'search_jobs',
    title: 'Search jobs',
    description: "Searches IP Hire's own job sources (Jooble when a key is set, otherwise The Muse). Results are not saved. Search other job sites yourself to cover more.",
    inputSchema: {
      type: 'object',
      properties: {
        keywords: { type: 'string', description: 'Role or skills, for example "React developer".' },
        location: { type: 'string', description: 'City, country or "Remote".' },
        page: { type: 'integer', minimum: 1, maximum: 20 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    run: async (userId, args) => {
      const jobs = await searchJobs({
        keywords: text(args.keywords),
        location: text(args.location),
        page: count(args.page, 1, 20),
        joobleKey: (await setting<string>(userId, 'jooble_api_key', '')) || undefined,
      });
      return { jobs: jobs.map((j) => ({ ...j, description: j.description.slice(0, 1500) })) };
    },
  },
  {
    name: 'list_saved_jobs',
    title: 'List saved jobs',
    description: 'Jobs the person saved in IP Hire, newest first.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Default 25.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId, args) => {
      const limit = count(args.limit, 25, 100);
      const [rows] = await getDbPool().query<RowDataPacket[]>(
        `SELECT * FROM user_saved_jobs WHERE userId = ? ORDER BY createdAt DESC LIMIT ${limit}`,
        [userId]
      );
      return {
        jobs: rows.map((j) => ({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          salary: j.salary,
          remote: j.remote,
          jobType: j.jobType,
          url: j.url,
          description: String(j.description || '').slice(0, 1500),
          techStack: parseJson(j.techStack, []),
          savedAt: j.createdAt,
        })),
      };
    },
  },
  {
    name: 'list_matches',
    title: 'List matches',
    description: "Jobs IP Hire's Auto-Pilot scored 75 or more against the CV and that wait for a decision, best first.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId) => {
      const [rows] = await getDbPool().query<RowDataPacket[]>(
        `SELECT aj.*, sj.location, sj.salary, sj.remote, sj.jobType, sj.description, sj.techStack, sj.url
         FROM user_autopilot_jobs aj
         JOIN user_saved_jobs sj ON aj.jobId = sj.id AND aj.userId = sj.userId
         WHERE aj.userId = ? AND aj.status = 'pending_review'
         ORDER BY aj.score DESC`,
        [userId]
      );
      return {
        matches: rows.map((m) => ({
          id: m.id,
          jobId: m.jobId,
          title: m.title,
          company: m.company,
          score: m.score,
          reasoning: m.matchReasoning,
          location: m.location,
          salary: m.salary,
          remote: m.remote,
          url: m.url,
          description: String(m.description || '').slice(0, 1500),
          techStack: parseJson(m.techStack, []),
          draftedAnswers: parseJson(m.formFields, null),
        })),
      };
    },
  },
  {
    name: 'list_applications',
    title: 'List applications',
    description: 'Applications in the tracker, newest first. Use it to avoid applying to the same employer twice.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['saved', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'accepted', 'archived'],
        },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId, args) => {
      const status = text(args.status, 50);
      const [rows] = status
        ? await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_applications WHERE userId = ? AND status = ?', [userId, status])
        : await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_applications WHERE userId = ?', [userId]);
      const applications = rows
        .map((a) => ({
          id: a.id,
          jobId: a.jobId,
          title: a.title,
          company: a.company,
          location: a.location,
          status: a.status,
          dateApplied: a.dateApplied,
          notes: a.notes,
        }))
        .sort((a, b) => Number(b.dateApplied || 0) - Number(a.dateApplied || 0));
      return { applications };
    },
  },
];
