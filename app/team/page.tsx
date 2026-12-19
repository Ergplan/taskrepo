import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireUser } from '../../lib/auth';
import { getState, shortDate, type User } from '../../lib/data';
import { mailOn } from '../../lib/mail';
import { addMember, changeMember, saveMember } from '../actions';
import { Cancel, Copy, Submit } from '../client';
import { Notice, type Query } from '../ui';

export default async function Team({ searchParams }: { searchParams: Promise<Query> }) {
  const sp = await searchParams;
  const me = await requireUser();
  if (me.role !== 'admin') redirect('/');
  const { users, tasks } = await getState();
  const head = await headers();
  const origin = `${head.get('x-forwarded-proto') ?? 'http'}://${head.get('host')}`;
  const now = Date.now();
  const active = users.filter((u) => u.active);
  const waiting = active.filter((u) => !u.pass).length;
  const openFor = (id: string) => tasks.filter((t) => t.status === 'open' && t.assigneeId === id).length;
  const act = (u: User, op: string, label: string) => (
    <form action={changeMember}>
      <input type="hidden" name="id" value={u.id} />
      <input type="hidden" name="op" value={op} />
      <Submit className="btn sm">{label}</Submit>
    </form>
  );
  const phoneInput = (value?: string) => (
    <label>
      WhatsApp number, optional
      <input name="phone" type="tel" defaultValue={value ? `+${value}` : ''} placeholder="+91 98765 43210" autoComplete="off" />
    </label>
  );

  return (
    <>
      <section className="folder">
        <div>
          <h1>{active.length} {active.length === 1 ? 'person' : 'people'} on the team.</h1>
          <p>{waiting ? `${waiting} yet to sign in. ` : ''}{mailOn ? 'Add a person and their sign-in link is emailed to them.' : 'Add a person, then send them their sign-in link.'} They choose their own password.</p>
        </div>
      </section>
      <Notice sp={sp} />

      <details key={users.length}>
        <summary className="btn primary">Add a person</summary>
        <form action={addMember} className="grid">
          <label>
            Name
            <input name="name" required minLength={2} maxLength={80} />
          </label>
          <label>
            Work email
            <input type="email" name="email" required />
          </label>
          {phoneInput()}
          <label>
            Access
            <select name="role" defaultValue="member">
              <option value="member">Member</option>
              <option value="admin">Admin, can manage the team</option>
            </select>
          </label>
          <div className="formacts">
            <Submit busy="Adding…">Add person</Submit>
            <Cancel />
          </div>
        </form>
      </details>

      <ul className="glass list">
        {users.map((u) => {
          const pending = !!u.invite && u.inviteExp > now;
          const status = !u.active ? 'Deactivated' : u.pass ? 'Active' : pending ? 'Has not signed in yet' : 'Sign-in link expired';
          const link = `${origin}/invite/${u.invite}`;
          return (
            <li key={u.id} className="task">
              <div className="head">
                <h2>{u.name}{u.id === me.id ? ' (you)' : ''}</h2>
                <p className="tags">
                  <Link className="chip" href={`/?person=${u.id}`}>{openFor(u.id)} open</Link>
                  <span className={`chip ${!u.active ? 'bad' : u.pass ? 'good' : 'warn'}`}>{status}</span>
                  {u.role === 'admin' && <span className="chip solid">Admin</span>}
                </p>
              </div>
              <p className="meta">{u.email}{u.phone ? `, WhatsApp +${u.phone}` : ', no WhatsApp number'}</p>
              {pending && (
                <div className="invite">
                  <label>
                    Sign-in link, works once until {shortDate(u.inviteExp)}
                    <input readOnly value={link} />
                  </label>
                  <Copy text={link} />
                </div>
              )}
              <div className="acts">
                <details name={`member-${u.id}`}>
                  <summary className="btn sm">Edit details</summary>
                  <form action={saveMember} className="grid">
                    <input type="hidden" name="id" value={u.id} />
                    <label>
                      Name
                      <input name="name" required minLength={2} maxLength={80} defaultValue={u.name} />
                    </label>
                    {phoneInput(u.phone)}
                    <div className="formacts">
                      <Submit>Save details</Submit>
                      <Cancel />
                    </div>
                  </form>
                </details>
                {u.active && act(u, 'link', u.pass ? 'Create password reset link' : 'Create new sign-in link')}
                {u.id !== me.id && u.active && act(u, u.role === 'admin' ? 'member' : 'admin', u.role === 'admin' ? 'Remove admin access' : 'Make admin')}
                {u.id !== me.id && !u.active && act(u, 'activate', 'Reactivate')}
                {u.id !== me.id && u.active && (
                  <details name={`member-${u.id}`}>
                    <summary className="btn sm danger">Deactivate</summary>
                    <form action={changeMember} className="stack">
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="op" value="deactivate" />
                      <p>Deactivate {u.name}? They are signed out at once and can no longer sign in. Their tasks stay, and you can reactivate them later.</p>
                      <div className="formacts">
                        <Submit className="btn danger" busy="Deactivating…">Deactivate</Submit>
                        <Cancel />
                      </div>
                    </form>
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
