import type { ReactNode } from 'react';
import type { State, User } from '../../../lib/data';
import { ACT_LABEL, type ActState, longDate, progressOf, type Activity, type Seat, type Site, type STask } from '../../../lib/sites';

// What every part of a project page needs: the project, who is looking and from which seat, and where "back" is.
export type Ctx = { site: Site; seat: Seat; me: User; state: State; today: string; here: string; name: (id: string) => string; people: User[]; edit: string };
export type Where = { tab?: string; view?: string; m?: string; task?: string; act?: string; show?: string; edit?: string; d?: string; part?: string; gear?: string };

export function link(site: Site, w: Where = {}) {
  const q = new URLSearchParams(Object.entries(w).filter(([, v]) => v) as [string, string][]).toString();
  return `/projects/${site.slug}${q ? `?${q}` : ''}`;
}
export const Ids = ({ c, back, id }: { c: Ctx; back?: string; id?: string }) => (
  <>
    <input type="hidden" name="site" value={c.site.id} />
    <input type="hidden" name="back" value={back ?? c.here} />
    {id && <input type="hidden" name="id" value={id} />}
  </>
);
export const Meter = ({ value, tone = '' }: { value: number; tone?: string }) => (
  <span className={`ps-meter ${tone}`} role="img" aria-label={`${value}% done`}><i style={{ width: `${value}%` }} /></span>
);
export const TONE: Record<ActState, string> = { done: 'good', late: 'bad', running: 'go', ahead: '', unset: '' };
export const ActChip = ({ s }: { s: ActState }) => <span className={`chip ${TONE[s]}`}>{ACT_LABEL[s]}</span>;
export const span = (a: Activity) => (a.start ? `${longDate(a.start)} to ${longDate(a.end)}` : 'No dates yet');
export const pct = (site: Site, a: Activity) => progressOf(site, a);
export function dueChip(t: STask, today: string) {
  if (t.status === 'closed') return <span className="chip good">Closed</span>;
  if (!t.due) return <span className="chip">No due date</span>;
  if (t.due < today) return <span className="chip bad">Late, due {longDate(t.due)}</span>;
  return <span className={`chip${t.due === today ? ' warn' : ''}`}>{t.due === today ? 'Due today' : `Due ${longDate(t.due)}`}</span>;
}
export const when = (at: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(at));
export const Empty = ({ children }: { children: ReactNode }) => <p className="ps-empty">{children}</p>;

// The pen: the one sign for "change this", used on a row or beside a heading in place of a worded button.
export const Pen = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M13.6 3.4a1.9 1.9 0 0 1 2.7 2.7L7.2 15.2 3.5 16l.8-3.7z" /><path d="m12.2 4.8 2.7 2.7" /></svg>
);
export const Bin = () => (
  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h12M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6" /></svg>
);
