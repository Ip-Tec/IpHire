// Run this with a database user that has DDL privileges. It only adds missing
// tables: it never changes or deletes an existing one, so it is safe to re-run.
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { createStatements } = require('./schema.js');

function loadLocalEnv() {
  const envPath = path.join(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;

  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;

    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    process.env[key] ??= value;
  }
}

async function createDatabase() {
  loadLocalEnv();

  const database = process.env.DB_DATABASE || 'iphire';
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '4000', 10),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    ssl: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ...(process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : {})
    }
  });

  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\``);
    console.log(`Database "${database}" created (or already exists)`);

    await conn.query(`USE \`${database}\``);

    for (const statement of createStatements) await conn.query(statement);

    console.log(`All tables created in "${database}" database`);
  } catch (err) {
    console.error('Error:', err.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
}

createDatabase();
