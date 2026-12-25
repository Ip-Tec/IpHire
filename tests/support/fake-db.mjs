// A small in-memory stand-in for the MySQL pool. It takes its tables, columns
// and unique keys from the real table definitions and refuses anything that is
// not in them, and it applies each query's own WHERE and JOIN conditions.
import { createRequire } from 'node:module';

const { tables: definitions } = createRequire(import.meta.url)('../../scripts/schema.js');

const schema = Object.fromEntries(
  Object.entries(definitions).map(([name, sql]) => {
    const columns = [...sql.matchAll(/^\s*`(\w+)`/gm)].map((m) => m[1]);
    const required = [...sql.matchAll(/^\s*`(\w+)`.*NOT NULL/gm)].map((m) => m[1]);
    const composite = sql.match(/^\s*PRIMARY KEY \(([^)]+)\)/m);
    const key = composite ? composite[1].replace(/[`\s]/g, '').split(',') : [sql.match(/`(\w+)`[^,]*PRIMARY KEY/)[1]];
    return [name, { columns, required, key }];
  })
);

let rows = {};
export let queries = [];

export function resetDb() {
  rows = Object.fromEntries(Object.keys(schema).map((t) => [t, []]));
  queries = [];
}
resetDb();

function known(table, column) {
  if (!schema[table]) throw new Error(`Table '${table}' doesn't exist`);
  if (column && !schema[table].columns.includes(column)) throw new Error(`Unknown column '${column}' in '${table}'`);
}

function insert(sql, params) {
  const [, table, list, marks] = sql.match(/^INSERT INTO (\w+) \(([^)]+)\) VALUES \(([^)]+)\)/);
  const columns = list.split(',').map((c) => c.trim().replaceAll('`', ''));
  columns.forEach((c) => known(table, c));
  if (columns.length !== marks.split(',').length || columns.length !== params.length) {
    throw new Error(`Column count doesn't match value count in '${table}'`);
  }
  const row = Object.fromEntries(columns.map((c, i) => [c, params[i] ?? null]));
  for (const c of schema[table].required) if (row[c] === null || row[c] === undefined) throw new Error(`Column '${c}' cannot be null in '${table}'`);
  const existing = rows[table].find((r) => schema[table].key.every((k) => r[k] === row[k]));
  if (!existing) return rows[table].push(row);
  const updates = sql.split('ON DUPLICATE KEY UPDATE')[1];
  if (!updates) throw new Error(`Duplicate entry in '${table}'`);
  for (const [, c] of updates.matchAll(/VALUES\(`?(\w+)`?\)/g)) { known(table, c); existing[c] = row[c]; }
}

// "a.x = ? AND y = 'z'" -> a filter; params are taken in order
function condition(text, params, aliases) {
  const parts = text.split(/\s+AND\s+/).map((part) => {
    const m = part.trim().match(/^(?:(\w+)\.)?(\w+) = (\?|'[^']*')$/);
    if (!m) throw new Error(`Unsupported condition: ${part}`);
    const table = aliases[m[1] ?? ''];
    known(table, m[2]);
    return [m[2], m[3] === '?' ? params.shift() : m[3].slice(1, -1), table];
  });
  return (record) => parts.every(([column, value, table]) => record[table][column] === value);
}

function select(sql, params) {
  const flat = sql.replace(/\s+/g, ' ');
  const from = flat.match(/FROM (\w+)(?: (?!WHERE|JOIN|ORDER)(\w+))?(?: JOIN (\w+) (\w+) ON (.+?))?(?: WHERE (.+?))?(?: ORDER BY (?:\w+\.)?(\w+) DESC)?(?: LIMIT (\d+))?\s*$/);
  if (!from) throw new Error(`Unsupported query: ${flat}`);
  const [, main, alias, other, otherAlias, on, where, order, limit] = from;
  known(main);
  const aliases = { '': main, [alias]: main };
  let found = rows[main].map((r) => ({ [main]: r }));
  if (other) {
    known(other);
    aliases[otherAlias] = other;
    const pairs = on.split(' AND ').map((p) => p.trim().match(/^(\w+)\.(\w+) = (\w+)\.(\w+)$/));
    found = found.flatMap((r) => rows[other].map((o) => ({ ...r, [other]: o })))
      .filter((r) => pairs.every(([, a, x, b, y]) => r[aliases[a]][x] === r[aliases[b]][y]));
  }
  if (where) found = found.filter(condition(where, params, aliases));
  let result = found.map((r) => ({ ...(other ? r[other] : {}), ...r[main] }));
  if (order) result.sort((a, b) => b[order] - a[order]);
  return limit ? result.slice(0, Number(limit)) : result;
}

function update(sql, params) {
  const [, table, sets, where] = sql.match(/^UPDATE (\w+) SET (.+) WHERE (.+)$/);
  known(table);
  const changes = sets.split(', ').map((part) => {
    const m = part.match(/^(\w+) = (?:(\?)|'([^']*)'|(\w+) \+ 1)$/);
    known(table, m[1]);
    const value = m[2] ? params.shift() : m[3];
    return (r) => { r[m[1]] = m[4] ? r[m[4]] + 1 : value; };
  });
  const matches = condition(where, params, { '': table });
  rows[table].filter((r) => matches({ [table]: r })).forEach((r) => changes.forEach((c) => c(r)));
}

async function query(sql, params = []) {
  queries.push(sql);
  const values = [...params];
  if (/^\s*INSERT/.test(sql)) return [insert(sql, values)];
  if (/^\s*UPDATE/.test(sql)) return [update(sql, values)];
  return [select(sql, values)];
}

export const getDbPool = () => ({ query });
export const testDbConnection = async () => ({ success: true, message: 'ok' });
