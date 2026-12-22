import { requireUser } from '../../lib/auth';
import { mailOn } from '../../lib/mail';
import { headers } from 'next/headers';
import { changePassword, saveMail, saveProfile } from '../actions';
import { disconnectClaude } from '../more';
import { Cancel, Copy, Submit } from '../client';
import { Notice, PasswordFields, type Query } from '../ui';

export default async function Account({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  const head = await headers();
  const mcp = `${process.env.APP_URL ?? `${head.get('x-forwarded-proto') ?? 'http'}://${head.get('host')}`}/mcp`;
  const since = me.claudeAt ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(me.claudeAt)) : '';
  return (
    <>
      <section className="folder">
        <div>
          <h1>{me.name}</h1>
          <p>{me.email}, {me.role === 'admin' ? 'admin' : 'member'}</p>
        </div>
      </section>
      <Notice sp={sp} />
      <section className="glass panel" id="claude">
        <h2>Use with your Claude</h2>
        <p className="meta">
          Connect your own Claude and ask it things like &ldquo;What is on my plate this week?&rdquo;, &ldquo;Assign Ravi the Haldiram bill check for Friday&rdquo; or
          &ldquo;Close the BRPL note with this update&rdquo;. It can also make proposals from the standard blocks: &ldquo;Make a proposal for Ralson on the jouleWise
          letterhead with the open access and IEX trading blocks&rdquo;. Fees stay standard; it may reword a block for the client, and it checks the proposal for errors.
          It acts as you, with the same rights you have here.
        </p>
        <div className="invite">
          <label>
            Connector address
            <input readOnly value={mcp} />
          </label>
          <Copy text={mcp} />
        </div>
        <ol className="howto">
          <li>In Claude, open Customize, then Connectors, and choose Add custom connector.</li>
          <li>Name it jouleWise Tasks, paste the address above, and add it. On a Team or Enterprise plan an Owner adds it once for everyone.</li>
          <li>Press Connect. This app opens: sign in if asked, then press Allow.</li>
        </ol>
        {since ? (
          <div className="acts">
            <p className="meta">Your Claude last connected {since}.</p>
            <details>
              <summary className="btn sm">Disconnect Claude</summary>
              <form action={disconnectClaude} className="stack">
                <input type="hidden" name="back" value="/account" />
                <p>Disconnect your Claude? It stops working with your tasks until you connect it again.</p>
                <div className="formacts">
                  <Submit className="btn sm danger" busy="Disconnecting…">Disconnect</Submit>
                  <Cancel />
                </div>
              </form>
            </details>
          </div>
        ) : (
          <p className="meta">Not connected yet.</p>
        )}
      </section>
      <section className="glass panel">
        <h2>Task emails</h2>
        <p className="meta">
          {me.mail === false
            ? `Off. Nothing is sent to ${me.email}.`
            : `On. ${me.email} gets an email when a task is assigned to you, changed or reopened, and when a task you assigned is closed.`}
          {!mailOn && ' Email sending is not set up for the app yet, so nothing goes out for now.'}
        </p>
        <form action={saveMail}>
          <input type="hidden" name="mail" value={me.mail === false ? 'on' : 'off'} />
          <Submit className="btn">{me.mail === false ? 'Turn emails on' : 'Turn emails off'}</Submit>
        </form>
      </section>
      <section className="glass panel">
        <h2>WhatsApp number</h2>
        <p className="meta">Teammates use it when they ask you for help on WhatsApp. Leave it empty to remove it.</p>
        <form action={saveProfile} className="stack">
          <label>
            Number with country code
            <input name="phone" type="tel" defaultValue={me.phone ? `+${me.phone}` : ''} placeholder="+91 98765 43210" autoComplete="tel" />
          </label>
          <Submit>Save number</Submit>
        </form>
      </section>
      <section className="glass panel">
        <h2>Change your password</h2>
        <form action={changePassword} className="stack">
          <label>
            Current password
            <input type="password" name="current" required autoComplete="current-password" />
          </label>
          <PasswordFields />
          <Submit>Change password</Submit>
        </form>
      </section>
    </>
  );
}
