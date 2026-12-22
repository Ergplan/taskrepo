import { after } from 'next/server';
import type { Task, User } from './data';
import { dueState } from './data';

// Email notifications go out through Resend (https://resend.com). They are on when RESEND_API_KEY is set
// on the project; without it the app works the same and simply sends nothing.
const key = process.env.RESEND_API_KEY;
const endpoint = process.env.MAIL_API_URL ?? 'https://api.resend.com/emails';
const sender = process.env.MAIL_FROM ?? 'jouleWise Tasks <tasks@joulewise.tech>';
const site = (process.env.APP_URL ?? 'https://tasks.joulewise.tech').replace(/\/$/, '');
export const mailOn = !!key;

// `must` marks an email its reader has to get whatever their settings: a sign-in or password link an admin sent them.
export type Mail = {
  to: User;
  from: User;
  subject: string;
  lead: string;
  title: string;
  facts?: string;
  note?: { label: string; text: string };
  link: string;
  button: string;
  footer: string;
  must?: boolean;
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// An email about a task, with a button that opens it.
export function taskMail(to: User, from: User, task: Task, subject: string, lead: string, note?: Mail['note']): Mail {
  const facts = [
    task.status === 'open' && task.due ? dueState(task.due).label : '',
    task.priority === 'high' ? 'High priority' : task.priority === 'low' ? 'Low priority' : '',
    task.project,
  ].filter(Boolean).join(', ');
  return {
    to, from, subject, lead, title: task.title, facts,
    note: note ?? (task.details ? { label: 'Details', text: task.details } : undefined),
    link: `${site}/?task=${task.id}`,
    button: 'Open the task',
    footer: 'You get these emails because you are on the jouleWise Tasks team. To stop them, open Account in the app.',
  };
}

// The email that carries a person's sign-in link (when an admin adds them) or their password reset link.
export function linkMail(to: User, from: User, token: string, expires: string): Mail {
  const reset = !!to.pass;
  return {
    to, from, must: true,
    subject: reset ? 'Reset your jouleWise Tasks password' : `${from.name} added you to jouleWise Tasks`,
    lead: reset
      ? `${from.name} created a password reset link for you on jouleWise Tasks.`
      : `${from.name} added you to jouleWise Tasks, where the team assigns and closes tasks.`,
    title: reset ? 'Choose a new password' : 'Choose your password to sign in',
    facts: `The link works once, until ${expires}. Your sign-in email is ${to.email}.`,
    link: `${site}/invite/${token}`,
    button: reset ? 'Choose a new password' : 'Choose password and sign in',
    footer: 'You got this email because an admin of jouleWise Tasks entered this address. If you did not expect it, you can ignore it.',
  };
}

function body(mail: Mail) {
  const noteText = mail.note ? clip(mail.note.text, 1500) : '';
  const text = [mail.lead, [mail.title, mail.facts].filter(Boolean).join('\n'), mail.note ? `${mail.note.label}:\n${noteText}` : '', `${mail.button}: ${mail.link}`, mail.footer].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#edf0f3;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#000b1a">
<div style="max-width:520px;margin:0 auto;padding:28px;background:#ffffff;border-radius:16px">
<p style="margin:0 0 16px;font-size:15px;line-height:22px;color:#46525c">${esc(mail.lead)}</p>
<p style="margin:0 0 6px;font-size:20px;line-height:26px;font-weight:600">${esc(mail.title)}</p>
${mail.facts ? `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:#46525c">${esc(mail.facts)}</p>` : ''}
${mail.note ? `<p style="margin:0 0 4px;font-size:13px;line-height:18px;color:#46525c">${esc(mail.note.label)}</p><p style="margin:0 0 20px;padding:12px 14px;background:#f4f6f8;border-radius:10px;font-size:15px;line-height:22px;white-space:pre-wrap">${esc(noteText)}</p>` : ''}
<p style="margin:20px 0 0"><a href="${mail.link}" style="display:inline-block;padding:12px 22px;background:#b24a00;color:#ffffff;border-radius:999px;font-size:15px;font-weight:600;text-decoration:none">${esc(mail.button)}</a></p>
</div>
<p style="max-width:520px;margin:16px auto 0;font-size:12px;line-height:18px;color:#46525c">${mail.footer}</p>
</body></html>`;
  return { text, html };
}

async function post(payload: Record<string, unknown>) {
  return fetch(endpoint, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
}

async function deliver(mail: Mail) {
  const payload = { from: sender, to: [mail.to.email], subject: clip(mail.subject, 140), ...body(mail) };
  try {
    // Replies go to the teammate who acted, not to the no-reply sender.
    let res = await post({ ...payload, reply_to: mail.from.email });
    if (res.status === 422) res = await post(payload);
    if (res.status === 429) {
      await pause(1200);
      res = await post(payload);
    }
    if (!res.ok) console.error(`mail: not sent (${res.status}) ${clip(await res.text(), 300)}`);
  } catch (e) {
    console.error(`mail: not sent (${e instanceof Error ? e.message : 'network error'})`);
  }
}

// Queues emails to go out after the response has been sent, so a click never waits for the mail service.
// Nobody is mailed about their own action, and deactivated people or those who turned task emails off get nothing.
// A `must` email (a sign-in or reset link) skips those two rules, but still never goes to a deactivated person.
export function notify(mails: Mail[]) {
  if (!mailOn) return;
  const seen = new Set<string>();
  const list = mails.filter((mail) => {
    const wanted = mail.must || (mail.to.mail !== false && mail.to.id !== mail.from.id);
    const ok = mail.to.active && wanted && !seen.has(mail.to.id);
    if (ok) seen.add(mail.to.id);
    return ok;
  });
  if (!list.length) return;
  after(async () => {
    for (const mail of list) await deliver(mail);
  });
}
