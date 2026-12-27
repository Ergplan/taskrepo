import type { User } from './data';
import type { Mail } from './mail';
import { longDate, type Site, type STask } from './sites';

// Emails about a project: built the same way whether the change came from a page or from Claude.
const home = (process.env.APP_URL ?? 'https://tasks.joulewise.tech').replace(/\/$/, '');
export function siteMail(to: User | undefined, from: User, site: Site, subject: string, lead: string, title: string, more: Partial<Mail> & { path?: string } = {}): Mail[] {
  if (!to) return [];
  const { path, ...rest } = more;
  return [{ to, from, subject, lead, title, link: `${home}/projects/${site.slug}${path ?? ''}`, button: 'Open the project', footer: `You got this email because you are on the ${site.name} project in jouleWise Tasks.`, ...rest }];
}
export const taskPath = (t: STask) => `?tab=tasks&task=${t.id}`;
export const taskFacts = (site: Site, t: STask) => [t.due ? `Due ${longDate(t.due)}` : '', t.priority === 'high' ? 'High priority' : '', site.streams.find((s) => s.id === t.streamId)?.title ?? ''].filter(Boolean).join(', ');
