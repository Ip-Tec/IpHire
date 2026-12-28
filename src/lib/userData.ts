import type { Pool, RowDataPacket } from 'mysql2/promise';
import { openSetting, sealSetting } from './secrets';

// Everything a person has saved. Every query here is limited to one userId.

type Row = Record<string, unknown>;

/** Saved settings by name. Their shape depends on the setting. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SavedSettings = Record<string, any>;

interface Collection {
  table: string;
  columns: string[];
  toRow: (item: Row) => Row;
  fromRow: (row: Row) => Row;
}

const same = (value: Row) => value;

const collections: Record<string, Collection> = {
  resumes: {
    table: 'user_resumes',
    columns: ['id', 'name', 'content', 'score', 'atsFeedback', 'version', 'createdAt'],
    toRow: same,
    fromRow: same,
  },
  coverLetters: {
    table: 'user_cover_letters',
    columns: ['id', 'title', 'jobTitle', 'company', 'content', 'style', 'createdAt'],
    toRow: same,
    fromRow: same,
  },
  chats: {
    table: 'user_chats',
    columns: ['id', 'title', 'messages', 'createdAt', 'updatedAt'],
    toRow: (c) => ({ ...c, messages: JSON.stringify(c.messages) }),
    fromRow: (c) => ({ ...c, messages: JSON.parse(c.messages as string) }),
  },
  applications: {
    table: 'user_applications',
    columns: ['id', 'jobId', 'title', 'company', 'location', 'salary', 'remote', 'status', 'dateApplied', 'notes', 'followUps', 'reminderDate', 'jobDesc'],
    toRow: (a) => ({
      ...a,
      jobId: a.jobId || null,
      dateApplied: a.dateApplied || null,
      followUps: a.followUps ? 1 : 0,
      reminderDate: a.reminderDate || null,
      jobDesc: a.jobDesc || null,
    }),
    fromRow: same,
  },
  interviews: {
    table: 'user_interviews',
    columns: ['id', 'applicationId', 'company', 'position', 'dateTime', 'timeZone', 'meetingLink', 'interviewer', 'checklist', 'notes', 'createdAt'],
    toRow: (i) => ({
      ...i,
      applicationId: i.applicationId || null,
      meetingLink: i.meetingLink || null,
      interviewer: i.interviewer || null,
      checklist: JSON.stringify(i.checklist || []),
      notes: i.notes || null,
    }),
    fromRow: (i) => ({ ...i, checklist: JSON.parse(i.checklist as string) }),
  },
  savedJobs: {
    table: 'user_saved_jobs',
    columns: ['id', 'title', 'company', 'location', 'salary', 'remote', 'jobType', 'description', 'techStack', 'industry', 'url', 'createdAt'],
    toRow: (j) => ({ ...j, techStack: JSON.stringify(j.techStack || []), url: j.url || null }),
    fromRow: (j) => ({ ...j, techStack: JSON.parse(j.techStack as string) }),
  },
};

export async function saveUserData(db: Pool, userId: string, data: Row): Promise<void> {
  if (data.settings && typeof data.settings === 'object') {
    for (const [key, value] of Object.entries(data.settings)) {
      await db.query(
        'INSERT INTO user_settings (`userId`, `key`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
        [userId, key, JSON.stringify(sealSetting(key, value))]
      );
    }
  }

  for (const [name, { table, columns, toRow }] of Object.entries(collections)) {
    const items = data[name];
    if (!Array.isArray(items)) continue;
    const names = ['userId', ...columns].map((c) => `\`${c}\``).join(', ');
    const marks = ['userId', ...columns].map(() => '?').join(', ');
    const updates = columns.filter((c) => c !== 'id').map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ');
    for (const item of items) {
      const row = toRow(item);
      await db.query(
        `INSERT INTO ${table} (${names}) VALUES (${marks}) ON DUPLICATE KEY UPDATE ${updates}`,
        [userId, ...columns.map((c) => row[c])]
      );
    }
  }
}

/** One person's saved settings, with secrets decrypted. */
export async function loadSettings(db: Pool, userId: string): Promise<SavedSettings> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT `key`, `value` FROM user_settings WHERE userId = ?', [userId]);
  const settings: SavedSettings = {};
  for (const row of rows) {
    let value: unknown;
    try {
      value = JSON.parse(row.value);
    } catch {
      value = row.value;
    }
    settings[row.key] = openSetting(row.key, value);
  }
  return settings;
}

export async function loadUserData(db: Pool, userId: string): Promise<Row> {
  const data: Row = { settings: await loadSettings(db, userId) };
  for (const [name, { table, columns, fromRow }] of Object.entries(collections)) {
    const names = columns.map((c) => `\`${c}\``).join(', ');
    const [rows] = await db.query<RowDataPacket[]>(`SELECT ${names} FROM ${table} WHERE userId = ?`, [userId]);
    data[name] = rows.map(fromRow);
  }
  return data;
}
