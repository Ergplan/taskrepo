import postgres from 'postgres';

// Moving the app's tables from the shared database in Washington (DATABASE_URL) to the app's own database in
// Singapore (TASKS_DATABASE_URL). Every run makes the new database an exact copy of the app's tables in the old
// one: tables and indexes are made as they are there, then each table is emptied and filled again in one
// transaction, and the row counts on both sides are compared. Other projects' tables in the old database are not touched.
const APP_TABLES = /^(hx|chat|pr)_/;

const open = (url: string) => {
  const local = /localhost|127\.0\.0\.1|host=\//.test(url);
  return postgres(url, { max: 4, connect_timeout: 15, prepare: false, ssl: local ? false : 'require', onnotice: () => {} });
};
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

export type Moved = { table: string; old: number; copied: number }[];

export async function moveTables(fromUrl: string, toUrl: string): Promise<Moved> {
  if (!fromUrl || !toUrl || fromUrl === toUrl) throw new Error('Both databases must be connected and different.');
  const from = open(fromUrl);
  const to = open(toUrl);
  try {
    const tables = (await from`select tablename from pg_tables where schemaname = 'public' order by tablename`)
      .map((r) => r.tablename as string)
      .filter((t) => APP_TABLES.test(t));
    const report: Moved = [];
    for (const table of tables) {
      const cols = await from`select column_name, data_type, is_nullable, column_default from information_schema.columns
        where table_schema = 'public' and table_name = ${table} order by ordinal_position`;
      const defs = cols.map((c) => `${q(c.column_name)} ${c.data_type}${c.is_nullable === 'NO' ? ' not null' : ''}${c.column_default ? ` default ${c.column_default}` : ''}`);
      await to.unsafe(`create table if not exists ${q(table)} (${defs.join(', ')})`);
      for (const ix of await from`select indexdef from pg_indexes where schemaname = 'public' and tablename = ${table}`) {
        await to.unsafe(String(ix.indexdef).replace(/^CREATE (UNIQUE )?INDEX /, 'CREATE $1INDEX IF NOT EXISTS '));
      }
      const json = new Set(cols.filter((c) => c.data_type === 'jsonb' || c.data_type === 'json').map((c) => c.column_name as string));
      const rows = await from.unsafe(`select * from ${q(table)}`);
      await to.begin(async (tx) => {
        await tx.unsafe(`delete from ${q(table)}`);
        for (let i = 0; i < rows.length; i += 400) {
          const batch = rows.slice(i, i + 400).map((r) => {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(r)) out[k] = json.has(k) && v !== null ? tx.json(v as never) : v;
            return out;
          });
          await tx`insert into ${tx(table)} ${tx(batch as never)}`;
        }
      });
      const [n] = await to.unsafe(`select count(*)::int as n from ${q(table)}`);
      report.push({ table, old: rows.length, copied: n.n as number });
    }
    return report;
  } finally {
    await Promise.allSettled([from.end({ timeout: 5 }), to.end({ timeout: 5 })]);
  }
}
