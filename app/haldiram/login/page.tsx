import { redirect } from 'next/navigation';
import { anyUser } from '../../../lib/auth';
import { login } from '../../actions';
import { Submit } from '../../client';
import { Notice, type Query } from '../../ui';
import './login.css';

export const metadata = { title: 'Sign in · jouleWise × Haldiram', robots: { index: false, follow: false } };

// Haldiram's own sign-in window. jouleWise's team and Haldiram's people both sign in here, and land on the Haldiram page.
export default async function HaldiramLogin({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const task = /^[a-z0-9]{6,40}$/i.test(sp.task ?? '') ? (sp.task as string) : '';
  if (await anyUser()) redirect(`/haldiram${task ? `?task=${task}` : ''}`);
  return (
    <div className="hx hxdoor">
      <div className="hxgate">
        <aside className="hxgate-brand">
          <p className="hxbrand">
            <b>jouleWise</b> <i>×</i> <b>Haldiram</b>
            <small>Energy projects tracker</small>
          </p>
          <svg viewBox="0 0 312 120" className="gate-road" aria-hidden="true">
            <path d="M14 96 Q 150 52 270 96" className="road" />
            <path d="M14 96 Q 150 52 270 96" className="lane" />
            <circle cx="78" cy="81" r="6" className="stop on" />
            <circle cx="126" cy="75" r="6" className="stop on" />
            <circle cx="238" cy="85" r="6" className="stop" />
            <g transform="translate(150 44) scale(1.05)">
              <g fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="26" r="7.5" className="wheel" />
                <circle cx="37" cy="26" r="7.5" className="wheel" />
                <path d="M9 26l8-12h12l8 12M17 14l6 12 6-12M16 10h4M29 14l-1.5-5h4" className="frame" />
                <path d="M20 11l5-6 5 4" className="wheel" />
              </g>
              <circle cx="27" cy="3" r="3.2" className="head" />
            </g>
            <defs>
              <pattern id="gatechk" width="10" height="10" patternUnits="userSpaceOnUse">
                <rect width="10" height="10" fill="#fff" />
                <rect width="5" height="5" className="sq" />
                <rect x="5" y="5" width="5" height="5" className="sq" />
              </pattern>
            </defs>
            <g transform="translate(274 30)">
              <line x1="0" y1="0" x2="0" y2="68" className="pole" />
              <path d="M0 1 h30 v20 h-30z" fill="url(#gatechk)" className="cloth" />
            </g>
          </svg>
          <p className="gate-note">Every plant, task and milestone, shared between the two teams.</p>
        </aside>
        <section className="hxgate-form">
          <h1>Sign in</h1>
          <p className="hint">For Haldiram and jouleWise. Use the email and password you already have.</p>
          <Notice sp={sp} />
          <form action={login} className="stack">
            <input type="hidden" name="to" value="haldiram" />
            {task && <input type="hidden" name="task" value={task} />}
            <label>
              Email
              <input type="email" name="email" required autoComplete="username" autoFocus />
            </label>
            <label>
              Password
              <input type="password" name="password" required autoComplete="current-password" />
            </label>
            <Submit className="btn primary" busy="Signing in…">Sign in</Submit>
          </form>
          <p className="hint">New here, or forgot your password? Ask your admin to send you a sign-in link.</p>
        </section>
      </div>
    </div>
  );
}
