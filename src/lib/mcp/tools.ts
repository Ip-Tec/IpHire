import crypto from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { getDbPool } from '@/lib/tidb';
import { searchJobs } from '@/lib/jobSearch';
import { loadSettings } from '@/lib/userData';
import { sendApplicationEmail, sendingStatus } from '@/lib/applications';

// The tools an AI client can call. Every query is limited to the signed-in
// person's userId. Read tools come first, then the tools that hand work to
// IP Hire, then sending.

type Args = Record<string, unknown>;

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
  annotations: { readOnlyHint: boolean; openWorldHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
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
  const settings = await loadSettings(getDbPool(), userId);
  return (settings[key] as T | undefined) ?? fallback;
}

const APPLICATION_STATUSES = ['saved', 'applied', 'assessment', 'interview', 'offer', 'rejected', 'accepted', 'archived'];

async function savedJob(userId: string, jobId: string) {
  const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_saved_jobs WHERE userId = ? AND id = ?', [userId, jobId]);
  return rows[0] ?? null;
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

  {
    name: 'get_screening_answers',
    title: 'Get saved screening answers',
    description: "Answers the person saved for screening questions and declarations (right to work, visa sponsorship, notice period, salary range and the like). Use only these for such questions; never guess one.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId) => ({ answers: await setting<{ question: string; answer: string }[]>(userId, 'screening_answers', []) }),
  },
  {
    name: 'get_sending_status',
    title: 'Get email sending status',
    description: 'Whether a mailbox is connected for sending applications, the daily limit and how many emails are left today.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId) => sendingStatus(userId),
  },
  {
    name: 'list_queue',
    title: 'List forms waiting for the person',
    description: 'Job forms the extension filled but could not submit (a question with no saved answer, a captcha, an account to create), and forms it submitted.',
    inputSchema: {
      type: 'object',
      properties: { status: { type: 'string', enum: ['waiting', 'submitted'], description: 'Default "waiting".' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (userId, args) => {
      const status = args.status === 'submitted' ? 'submitted' : 'waiting';
      const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_apply_queue WHERE userId = ? AND status = ?', [userId, status]);
      return {
        items: rows
          .map((r) => ({ id: r.id, url: r.url, title: r.title, company: r.company, reasons: parseJson(r.reasons, []), createdAt: r.createdAt }))
          .sort((a, b) => Number(b.createdAt) - Number(a.createdAt)),
      };
    },
  },
  {
    name: 'add_jobs',
    title: 'Add jobs to IP Hire',
    description: 'Saves jobs you found on other sites into IP Hire, with their link and source. Adding the same link again updates it.',
    inputSchema: {
      type: 'object',
      properties: {
        jobs: {
          type: 'array',
          minItems: 1,
          maxItems: 25,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              company: { type: 'string' },
              url: { type: 'string', description: 'The job post, https.' },
              source: { type: 'string', description: 'For example "Remotive" or "Greenhouse".' },
              location: { type: 'string' },
              salary: { type: 'string' },
              remote: { type: 'string', enum: ['remote', 'hybrid', 'onsite'] },
              jobType: { type: 'string', enum: ['fulltime', 'parttime', 'contract', 'internship'] },
              description: { type: 'string' },
              skills: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'company', 'url'],
          },
        },
      },
      required: ['jobs'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: false, idempotentHint: true },
    run: async (userId, args) => {
      const jobs = Array.isArray(args.jobs) ? args.jobs.slice(0, 25) : [];
      const saved: { id: string; title: string; company: string }[] = [];
      const skipped: string[] = [];
      for (const raw of jobs as Args[]) {
        const title = text(raw.title);
        const company = text(raw.company);
        const url = text(raw.url, 255);
        if (!title || !company || !url || !/^https:\/\//i.test(url)) {
          skipped.push(`${title || 'untitled'}: needs a title, a company and an https link`);
          continue;
        }
        const id = `ai-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 16)}`;
        const skills = Array.isArray(raw.skills) ? raw.skills.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
        await getDbPool().query(
          'INSERT INTO user_saved_jobs (userId, id, title, company, location, salary, remote, jobType, description, techStack, industry, url, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE title=VALUES(title), company=VALUES(company), description=VALUES(description)',
          [
            userId, id, title, company,
            text(raw.location) || 'Not stated',
            text(raw.salary) || 'Not stated',
            text(raw.remote, 20) || 'remote',
            text(raw.jobType, 20) || 'fulltime',
            text(raw.description, 20000) || '',
            JSON.stringify(skills),
            text(raw.source, 100) || 'Added by AI',
            url,
            Date.now(),
          ]
        );
        saved.push({ id, title, company });
      }
      return { saved, skipped };
    },
  },
  {
    name: 'save_resume',
    title: 'Save a CV',
    description: 'Saves a CV (plain text or simple Markdown) in IP Hire. IP Hire turns it into a PDF when it sends an application or uploads it to a form. Use only facts from the person\'s own CV and profile.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'For example "CV - Acme frontend role".' },
        content: { type: 'string', description: 'The whole CV.' },
      },
      required: ['name', 'content'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: false },
    run: async (userId, args) => {
      const name = text(args.name, 200);
      const content = text(args.content, 60000);
      if (!name || !content) throw new Error('A name and the CV text are needed.');
      const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_resumes WHERE userId = ?', [userId]);
      const version = Math.max(0, ...rows.filter((r) => r.name === name).map((r) => Number(r.version) || 0)) + 1;
      const id = `cv-${crypto.randomUUID()}`;
      await getDbPool().query(
        'INSERT INTO user_resumes (userId, id, name, content, score, atsFeedback, version, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, id, name, content, 0, '', version, Date.now()]
      );
      return { resume: { id, name, version, pdf: `/api/resumes/${id}/pdf` } };
    },
  },
  {
    name: 'save_application_draft',
    title: 'Save application answers',
    description: 'Saves the answers and cover letter for one saved job, so the IP Hire extension can fill that job\'s form. Answer screening questions only from get_screening_answers.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'A saved job id, from add_jobs or list_saved_jobs.' },
        answers: { type: 'object', additionalProperties: { type: 'string' }, description: 'Form question to answer.' },
        coverLetter: { type: 'string' },
        resumeId: { type: 'string', description: 'The CV to upload, from save_resume or list_resumes.' },
      },
      required: ['jobId', 'answers'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: false, idempotentHint: true },
    run: async (userId, args) => {
      const jobId = text(args.jobId, 255);
      const job = jobId ? await savedJob(userId, jobId) : null;
      if (!job) throw new Error('No saved job with that id. Add it with add_jobs first.');
      const answers: Record<string, string> = {};
      if (args.answers && typeof args.answers === 'object') {
        for (const [q, a] of Object.entries(args.answers as Record<string, unknown>).slice(0, 100)) {
          if (typeof a === 'string' && q.trim()) answers[q.trim().slice(0, 300)] = a.slice(0, 5000);
        }
      }
      await getDbPool().query(
        'INSERT INTO user_application_drafts (userId, id, jobUrl, title, company, answers, coverLetter, resumeId, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE answers=VALUES(answers), coverLetter=VALUES(coverLetter), resumeId=VALUES(resumeId), updatedAt=VALUES(updatedAt)',
        [userId, job.id, job.url || null, job.title, job.company, JSON.stringify(answers), text(args.coverLetter, 20000) || null, text(args.resumeId, 255) || null, Date.now()]
      );
      return { saved: true, jobId: job.id, questions: Object.keys(answers).length };
    },
  },
  {
    name: 'update_application_status',
    title: 'Update an application',
    description: 'Changes the status of an application in the tracker, with an optional note.',
    inputSchema: {
      type: 'object',
      properties: {
        applicationId: { type: 'string' },
        status: { type: 'string', enum: APPLICATION_STATUSES },
        note: { type: 'string' },
      },
      required: ['applicationId', 'status'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false, destructiveHint: false, idempotentHint: true },
    run: async (userId, args) => {
      const id = text(args.applicationId, 255);
      const status = text(args.status, 50);
      if (!id || !status || !APPLICATION_STATUSES.includes(status)) throw new Error('An application id and a valid status are needed.');
      const [rows] = await getDbPool().query<RowDataPacket[]>('SELECT * FROM user_applications WHERE userId = ? AND id = ?', [userId, id]);
      if (!rows[0]) throw new Error('No application with that id.');
      const note = text(args.note, 2000);
      const notes = note ? `${rows[0].notes ? `${rows[0].notes}\n` : ''}${new Date().toISOString().slice(0, 10)}: ${note}` : rows[0].notes;
      await getDbPool().query('UPDATE user_applications SET status = ?, notes = ? WHERE id = ? AND userId = ?', [status, notes, id, userId]);
      return { updated: true, applicationId: id, status };
    },
  },
  {
    name: 'send_application_email',
    title: 'Send an application email',
    description: "IP Hire emails an application from the person's connected Gmail, with their CV attached as a PDF, and logs it in the tracker. Send only to the application address the job post gives. IP Hire refuses when the daily limit is reached or the employer was already emailed.",
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'The application address from the job post.' },
        company: { type: 'string' },
        jobTitle: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string', description: 'Plain text, written in the first person as the applicant.' },
        jobId: { type: 'string', description: 'The saved job, if there is one.' },
        resumeId: { type: 'string', description: 'The CV to attach. Default: the newest CV.' },
      },
      required: ['to', 'company', 'jobTitle', 'subject', 'body'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false, idempotentHint: false },
    run: async (userId, args) =>
      sendApplicationEmail(userId, {
        to: String(args.to ?? ''),
        company: String(args.company ?? ''),
        jobTitle: String(args.jobTitle ?? ''),
        subject: String(args.subject ?? ''),
        body: typeof args.body === 'string' ? args.body : '',
        jobId: text(args.jobId, 255),
        resumeId: text(args.resumeId, 255),
      }),
  },
];
