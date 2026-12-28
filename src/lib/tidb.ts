import mysql from 'mysql2/promise';
import { errorMessage } from '@/lib/utils';

let pool: mysql.Pool | null = null;

export function getDbPool(): mysql.Pool {
  if (pool) return pool;

  const host = process.env.DB_HOST;
  const port = parseInt(process.env.DB_PORT || '4000', 10);
  const user = process.env.DB_USERNAME;
  const password = process.env.DB_PASSWORD;
  const database = process.env.DB_DATABASE;

  if (!host || !user || !password || !database) {
    throw new Error('Database configuration env variables missing.');
  }

  pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    // TiDB Cloud's certificate is signed by a public authority, so Node's own
    // list of authorities verifies it. DB_SSL_CA can hold a PEM for other servers.
    ssl: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : {})
    },
    connectionLimit: 10,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  });

  return pool;
}

export async function testDbConnection(): Promise<{ success: boolean; message: string }> {
  try {
    const db = getDbPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>('SELECT 1 + 1 AS result');
    return { success: true, message: `Connected to database successfully. Result: ${rows[0]?.result}` };
  } catch (e) {
    return { success: false, message: errorMessage(e) || 'Unknown database connection error.' };
  }
}
