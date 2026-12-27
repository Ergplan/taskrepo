import { randomBytes } from 'node:crypto';
import type { State, User } from './data';
import { clean, note, on, Refused, runs, type Seat, type Site, type Table, works } from './sites';

// Tables a work stream keeps: vendors compared, lenders approached, a daily site log, prospects, a BESS shortlist.
// The lead sets a table up; the project team fills it in. The client's people see a table only when the lead shares it.

const newId = () => randomBytes(6).toString('hex');
export const TEMPLATES = [
  { key: 'vendors', title: 'Vendor comparison', cols: ['Vendor', 'Item', 'Quoted rate', 'Benchmark rate', 'Remarks', 'Status'] },
  { key: 'sitelog', title: 'Daily site log', cols: ['Date', 'Progress today', 'Issues', 'Next step'] },
  { key: 'lenders', title: 'Lenders', cols: ['Lender', 'Applied on', 'Amount', 'Status', 'Next step'] },
  { key: 'prospects', title: 'C&I prospects', cols: ['Client', 'Load or capacity', 'Proposal sent on', 'Status', 'Next step'] },
  { key: 'bess', title: 'BESS shortlist', cols: ['Supplier', 'Model', 'Capacity', 'Price', 'Remarks', 'Status'] },
] as const;
export type STable = Table & { shared?: boolean };
export const tablesOf = (site: Site, seat: Seat, streamId: string) => ((site.tables ?? []) as STable[]).filter((t) => t.streamId === streamId && (seat !== 'client' || t.shared));

const tableOf = (site: Site, id: string) => {
  const t = (site.tables as STable[] | undefined)?.find((x) => x.id === id);
  if (!t) throw new Refused('That table no longer exists.');
  return t;
};
const cellsOf = (t: Table, raw: Record<string, unknown>) => {
  const cells = t.cols.map((_, i) => String(raw[`c${i}`] ?? '').replace(/\s+/g, ' ').trim().slice(0, 300));
  if (!cells.some(Boolean)) throw new Refused('Fill in at least one column.');
  return cells;
};
export const addTable = (id: string, me: User, state: State, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  if (!runs(seat)) throw new Refused('Only the project lead or an admin can add a table.');
  const stream = site.streams.find((s) => s.id === raw.streamId);
  if (!stream) throw new Refused('Choose the work stream.');
  const preset = TEMPLATES.find((t) => t.key === raw.template);
  const title = preset?.title ?? clean(raw.title, 60);
  const cols = preset ? [...preset.cols] : [...new Set(String(raw.cols ?? '').split(',').map((c) => clean(c, 30)).filter(Boolean))];
  if (title.length < 3) throw new Refused('Give the table a name.');
  if (cols.length < 2 || cols.length > 8) throw new Refused('A table has 2 to 8 columns. Write their names with commas between them.');
  const all = (site.tables ?? []) as STable[];
  if (all.some((t) => t.streamId === stream.id && t.title.toLowerCase() === title.toLowerCase())) throw new Refused('This work stream already has a table with that name.');
  if (all.filter((t) => t.streamId === stream.id).length >= 10) throw new Refused('A work stream can have up to 10 tables.');
  const made: STable = { id: newId(), streamId: stream.id, title, cols, rows: [], shared: raw.shared === 'on' };
  site.tables = [...all, made];
  note(site, me, `Added the table ${title} to ${stream.title}.`);
  return made;
});
export const shareTable = (id: string, me: User, state: State, tableId: string, shared: boolean) => on(id, me, state, (site, seat) => {
  if (!runs(seat)) throw new Refused('Only the project lead or an admin can change who sees a table.');
  const t = tableOf(site, tableId);
  t.shared = shared;
  note(site, me, `${shared ? 'Shared' : 'Stopped sharing'} the table ${t.title} with the client.`);
  return t;
});
export const removeTable = (id: string, me: User, state: State, tableId: string) => on(id, me, state, (site, seat) => {
  if (!runs(seat)) throw new Refused('Only the project lead or an admin can remove a table.');
  const t = tableOf(site, tableId);
  site.tables = (site.tables ?? []).filter((x) => x.id !== t.id);
  note(site, me, `Removed the table ${t.title} and its ${t.rows.length} ${t.rows.length === 1 ? 'row' : 'rows'}.`);
});
export const saveRow = (id: string, me: User, state: State, tableId: string, rowId: string, raw: Record<string, unknown>) => on(id, me, state, (site, seat) => {
  if (!works(seat)) throw new Refused('Only the project team can fill in a table.');
  const t = tableOf(site, tableId);
  const cells = cellsOf(t, raw);
  const have = t.rows.find((r) => r.id === rowId);
  if (rowId && !have) throw new Refused('That row no longer exists.');
  if (have) Object.assign(have, { cells, byId: me.id, at: Date.now() });
  else {
    if (t.rows.length >= 1000) throw new Refused('This table has reached 1,000 rows.');
    t.rows.push({ id: newId(), cells, byId: me.id, at: Date.now() });
  }
  note(site, me, `${have ? 'Changed' : 'Added'} a row in ${t.title}: ${cells.find(Boolean)}.`);
  return t;
});
export const removeRow = (id: string, me: User, state: State, tableId: string, rowId: string) => on(id, me, state, (site, seat) => {
  if (!works(seat)) throw new Refused('Only the project team can change a table.');
  const t = tableOf(site, tableId);
  const row = t.rows.find((r) => r.id === rowId);
  if (!row) throw new Refused('That row no longer exists.');
  t.rows = t.rows.filter((r) => r !== row);
  note(site, me, `Removed a row from ${t.title}: ${row.cells.find(Boolean)}.`);
});
