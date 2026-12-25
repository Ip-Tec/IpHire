// A tiny in-memory stand-in for the MySQL pool: enough SQL for the routes under test.
const primaryKey = (table) => (table === 'settings' ? 'key' : 'id');

let tables = {};
export let queries = [];

export function resetDb() {
  tables = {};
  queries = [];
}

export function seed(table, rows) {
  tables[table] = [...(tables[table] ?? []), ...rows];
}

export function rowsIn(table) {
  return tables[table] ?? [];
}

async function query(sql, params = []) {
  queries.push(sql);
  const insert = sql.match(/^INSERT INTO (\w+) \(([^)]+)\)/);
  if (insert) {
    const [, table, columnList] = insert;
    const columns = columnList.split(',').map((c) => c.trim().replaceAll('`', ''));
    const row = Object.fromEntries(columns.map((c, i) => [c, params[i]]));
    const key = primaryKey(table);
    tables[table] = [...rowsIn(table).filter((r) => r[key] !== row[key]), row];
    return [{ affectedRows: 1 }];
  }
  const select = sql.match(/FROM (\w+)/);
  if (/^\s*SELECT/.test(sql) && select) {
    let rows = rowsIn(select[1]);
    if (/WHERE (\w+\.)?id = \?/.test(sql)) rows = rows.filter((r) => r.id === params[0]);
    return [rows.map((r) => ({ ...r }))];
  }
  if (/SELECT 1 \+ 1/.test(sql)) return [[{ result: 2 }]];
  return [{ affectedRows: 0 }];
}

export const getDbPool = () => ({ query });
export const testDbConnection = async () => ({ success: true, message: 'ok' });
