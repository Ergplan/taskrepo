import { today, type State, type Task } from './data';

// Folders, the finish-line track, on-time numbers, ratings and shout-outs, all worked out from the tasks.
const zone = 'Asia/Kolkata';
export const dayOf = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date(ms));
const between = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const PARTY = 'Celebrations'; // tasks in this folder are party and celebration arrangements
export const NONE = '-'; // stands for "no project or client" in a link
export const onTime = (t: Task) => !t.due || dayOf(t.closedAt) <= t.due;
// A rating or a shout-out counts only for the closing it was given for: reopening a task sets it aside.
export const rated = (t: Task) => (t.status === 'closed' && t.rating && t.rating.at >= t.closedAt ? t.rating : null);
export const shouted = (t: Task) => (t.status === 'closed' && t.shout && t.shout.at >= t.closedAt ? t.shout : null);

export type Shelf = { key: string; name: string; id: string; color: number; party: boolean; logo: number; open: number; late: number };

export function shelfOf(state: State): Shelf[] {
  const names = new Set([PARTY, ...state.folders.map((f) => f.name), ...state.tasks.map((t) => t.project).filter(Boolean)]);
  const now = today();
  const tally = (tasks: Task[]) => {
    const open = tasks.filter((t) => t.status === 'open');
    return { open: open.length, late: open.filter((t) => t.due && t.due < now).length };
  };
  const named = [...names].map((name): Shelf => {
    const meta = state.folders.find((f) => f.name === name);
    const hue = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6;
    return { key: name, name, id: meta?.id ?? '', color: meta?.color ?? hue, party: meta?.party ?? name === PARTY, logo: meta?.logo ?? 0, ...tally(state.tasks.filter((t) => t.project === name)) };
  });
  named.sort((a, b) => Number(b.party) - Number(a.party) || b.open - a.open || a.name.localeCompare(b.name));
  const loose = state.tasks.filter((t) => !t.project);
  return [
    { key: '', name: 'All folders', id: '', color: 0, party: false, logo: 0, ...tally(state.tasks) },
    ...named,
    ...(loose.length ? [{ key: NONE, name: 'General', id: '', color: 5, party: false, logo: 0, ...tally(loose) }] : []),
  ];
}

// Where a task stands between the day it was assigned and its due date: `at` runs from 0 to 1.
export function trackOf(t: Task) {
  const start = dayOf(t.createdAt);
  if (t.status === 'closed') {
    const late = t.due ? between(t.due, dayOf(t.closedAt)) : 0;
    return { at: 1, tone: late > 0 ? 'bad' : 'good', text: late > 0 ? `Crossed the finish line ${count(late, 'day')} late` : t.due ? 'Crossed the finish line on time' : 'Finished' };
  }
  const run = between(start, today());
  if (!t.due) return { at: 0.5, tone: 'idle', text: `Day ${run + 1} on the track, no finish line set` };
  const left = between(today(), t.due);
  // A task due within a day is shown close to the flag, however recently it was assigned.
  const at = Math.min(1, Math.max(left === 0 ? 0.92 : left === 1 ? 0.8 : 0.04, run / Math.max(1, between(start, t.due))));
  if (left < 0) return { at: 1, tone: 'bad', text: `${count(-left, 'day')} past the finish line` };
  return { at, tone: left <= 2 ? 'warn' : 'good', text: left === 0 ? 'The finish line is today' : `${count(left, 'day')} to the finish line` };
}

// Numbers for the "on-time finishes" card. Each tick is one finished task, oldest first.
export function closuresOf(tasks: Task[]) {
  const closed = tasks.filter((t) => t.status === 'closed').sort((a, b) => a.closedAt - b.closedAt);
  const open = tasks.filter((t) => t.status === 'open');
  const good = closed.filter(onTime).length;
  return {
    closed: closed.length,
    open: open.length,
    late: open.filter((t) => t.due && t.due < today()).length,
    good,
    share: closed.length ? Math.round((good / closed.length) * 100) : null,
    ticks: closed.slice(-60).map((t) => ({ tone: onTime(t) ? 'good' : 'bad', height: 40 + (rated(t)?.stars ?? 2) * 12 })),
  };
}

// A day-by-day map of finishes for the last `weeks` weeks, Monday first. Each cell is one day.
export type Cell = { day: string; total: number; good: number; late: number; future: boolean };
export function heatOf(tasks: Task[], weeks = 12) {
  const now = today();
  const closed = tasks.filter((t) => t.status === 'closed');
  const byDay = new Map<string, { total: number; good: number }>();
  for (const t of closed) {
    const d = dayOf(t.closedAt);
    const c = byDay.get(d) ?? { total: 0, good: 0 };
    c.total++;
    if (onTime(t)) c.good++;
    byDay.set(d, c);
  }
  const at = new Date(`${now}T00:00:00Z`);
  const monday = new Date(at);
  monday.setUTCDate(at.getUTCDate() - ((at.getUTCDay() + 6) % 7) - 7 * (weeks - 1));
  const cols: { month: string; cells: Cell[] }[] = [];
  for (let w = 0; w < weeks; w++) {
    const cells: Cell[] = [];
    let month = '';
    for (let d = 0; d < 7; d++) {
      const date = new Date(monday);
      date.setUTCDate(monday.getUTCDate() + w * 7 + d);
      const day = date.toISOString().slice(0, 10);
      if (date.getUTCDate() <= 7 && d === 0) month = date.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
      const c = byDay.get(day) ?? { total: 0, good: 0 };
      cells.push({ day, total: c.total, good: c.good, late: c.total - c.good, future: day > now });
    }
    if (w === 0 && !month) month = new Date(monday).toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
    cols.push({ month, cells });
  }
  const recent = closed.filter((t) => dayOf(t.closedAt) >= cols[0].cells[0].day);
  return { cols, total: recent.length, good: recent.filter(onTime).length, best: Math.max(1, ...cols.flatMap((c) => c.cells.map((x) => x.total))) };
}

// Shout-outs are given by admins; the newest three are shown. The star board adds up 30 days of the assigners' ratings.
export function cheersOf(tasks: Task[]) {
  const loud = tasks.flatMap((t) => {
    const s = shouted(t);
    return s ? [{ id: t.id, title: t.title, toId: t.assigneeId, stars: rated(t)?.stars ?? 0, ...s }] : [];
  }).sort((a, b) => b.at - a.at);
  const totals = new Map<string, number>();
  for (const t of tasks) {
    const r = rated(t);
    if (r && r.at > Date.now() - 30 * 864e5) totals.set(t.assigneeId, (totals.get(t.assigneeId) ?? 0) + r.stars);
  }
  return { loud: loud.slice(0, 3), board: [...totals].sort((a, b) => b[1] - a[1]).slice(0, 3) };
}

export const cheerLines = [
  'One task at a time, one finish line at a time.',
  'Small steps today, a big delivery this week.',
  'Close it with an update and the whole team moves.',
  'Stuck? Ask for help. That is how the team wins.',
  'Done on time is the best thank-you to a client.',
  'Clear task, clear owner, clear finish line.',
  'Good work gets noticed here. Keep going.',
];

// The team map for admins: what each person has coming up. One row per person: an Overdue cell, then one cell per day
// for the next `span` days from today, each holding the open tasks due that day.
export type TeamTask = { id: string; title: string; client: string; due: string; late: boolean };
export type TeamDay = { day: string; open: TeamTask[] };
export type TeamRow = { id: string; name: string; active: boolean; open: number; late: TeamTask[]; later: number; undated: number; days: TeamDay[] };
export function teamHeatOf(tasks: Task[], users: { id: string; name: string; active: boolean }[], span = 14) {
  const now = today();
  const at = new Date(`${now}T00:00:00Z`);
  const days: string[] = [];
  for (let i = 0; i < span; i++) {
    const d = new Date(at);
    d.setUTCDate(at.getUTCDate() + i);
    days.push(d.toISOString().slice(0, 10));
  }
  const last = days[days.length - 1];
  const brief = (t: Task): TeamTask => ({ id: t.id, title: t.title, client: t.project, due: t.due, late: !!t.due && t.due < now });
  const rows: TeamRow[] = users.map((u) => {
    const open = tasks.filter((t) => t.assigneeId === u.id && t.status === 'open');
    return {
      id: u.id, name: u.name, active: u.active, open: open.length,
      late: open.filter((t) => t.due && t.due < now).sort((a, b) => a.due.localeCompare(b.due)).map(brief),
      later: open.filter((t) => t.due && t.due > last).length,
      undated: open.filter((t) => !t.due).length,
      days: days.map((day) => ({ day, open: open.filter((t) => t.due === day).map(brief) })),
    };
  });
  // Active people first, the most loaded at the top; deactivated people only while they still hold open tasks.
  const shown = rows
    .filter((r) => r.active || r.open)
    .sort((a, b) => Number(b.active) - Number(a.active) || b.late.length - a.late.length || b.open - a.open || a.name.localeCompare(b.name));
  // Column heads: weekday letter and date, e.g. M 7.
  const heads = days.map((day) => {
    const d = new Date(`${day}T00:00:00Z`);
    return { day: 'SMTWTFS'[d.getUTCDay()], date: d.getUTCDate(), weekend: d.getUTCDay() === 0 || d.getUTCDay() === 6 };
  });
  return { days, heads, rows: shown, today: now };
}
