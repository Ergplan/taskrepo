import { randomBytes } from 'node:crypto';
import { PARTY } from './board';
import { renameClient } from './chat';
import { change, getState, type State } from './data';
import { alike, sameName } from './alike';

// A check of the team's data for the mix-ups that make a client show twice or a task lose its client:
// names that differ only in capitals or spaces, tasks naming a client that has no folder, tasks with no client,
// and people a task points at who are no longer on the team. `fix` repairs what has one clear answer and lists the rest.

export type Finding = { kind: string; problem: string; fix: string; fixed: boolean; pair?: [string, string] };
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const low = (s: string) => squash(s).toLowerCase();

export function check(state: State, fix: boolean) {
  const found: Finding[] = [];
  const moves: [string, string][] = []; // chat channels to carry over: [old client name, new client name]
  const note = (kind: string, problem: string, cure: string) => found.push({ kind, problem, fix: cure, fixed: fix && !!cure });
  const count = (name: string) => state.tasks.filter((t) => t.project === name).length;

  // 1. Folder names with stray spaces.
  for (const f of state.folders) {
    const clean = squash(f.name);
    if (clean !== f.name) {
      note('space', `Client "${f.name}" has extra spaces.`, `Named "${clean}".`);
      if (fix) {
        for (const t of state.tasks) if (t.project === f.name) t.project = clean;
        moves.push([f.name, clean]);
        f.name = clean;
      }
    }
  }

  // 2. Two folders whose names differ only in capitals: keep one (the one a person added over one the app made for
  // its logo, then one with an uploaded logo, then the spelling with capitals, then the one with more tasks, then the
  // older), move the other's tasks to it, and remove the other.
  const groups = new Map<string, typeof state.folders>();
  for (const f of state.folders) groups.set(low(f.name), [...(groups.get(low(f.name)) ?? []), f]);
  for (const same of groups.values()) {
    if (same.length < 2) continue;
    type F = (typeof same)[number];
    const byPerson = (f: F) => Number(!!f.byId), uploaded = (f: F) => Number(!!f.logo && !f.madeLogo), capital = (f: F) => Number(/^\p{Lu}/u.test(f.name));
    const keep = [...same].sort((a, b) => byPerson(b) - byPerson(a) || uploaded(b) - uploaded(a) || capital(b) - capital(a) || count(b.name) - count(a.name) || state.folders.indexOf(a) - state.folders.indexOf(b))[0];
    for (const other of same.filter((f) => f !== keep)) {
      note('twin', `"${other.name}" and "${keep.name}" are the same client.`, `${count(other.name)} task(s) moved to "${keep.name}"; "${other.name}" removed.`);
      if (fix) {
        for (const t of state.tasks) if (t.project === other.name) t.project = keep.name;
        moves.push([other.name, keep.name]);
        state.folders.splice(state.folders.indexOf(other), 1);
      }
    }
  }

  // 2b. Two clients whose names look alike (Lumex Tech, Lumax). Only a person can say whether they are one client:
  // listed until someone merges them (Delete client, move its tasks to the other) or says they are different.
  for (const [i, a] of state.folders.entries()) {
    for (const b of state.folders.slice(i + 1)) {
      if (sameName(a.name, b.name) || !alike(a.name, b.name) || a.apart?.includes(b.id) || b.apart?.includes(a.id)) continue;
      found.push({ kind: 'alike', problem: `"${a.name}" and "${b.name}" look like the same client. If they are, open one, choose Delete client and move its tasks to the other.`, fix: '', fixed: false, pair: [a.id, b.id] });
    }
  }

  // 3. Tasks whose client name is not exactly a folder's name.
  const exact = (name: string) => name === PARTY || state.folders.some((f) => f.name === name);
  const names = [...new Set(state.tasks.map((t) => t.project).filter((p) => p && !exact(p)))];
  for (const name of names) {
    const n = count(name);
    const match = name.toLowerCase() === PARTY.toLowerCase() ? PARTY : state.folders.find((f) => low(f.name) === low(name))?.name;
    if (match) {
      note('case', `${n} task(s) say "${name}" instead of "${match}".`, `Changed to "${match}".`);
      if (fix) {
        for (const t of state.tasks) if (t.project === name) t.project = match;
        moves.push([name, match]);
      }
    } else {
      // A client that only lives on its tasks (its folder was never made, or was removed while tasks still named it).
      // Its tasks stay where they are; it gets a proper folder, so it shows once and can be renamed, merged or deleted.
      const clean = squash(name);
      note('orphan', `"${clean}" has ${n} task(s) but no client folder.`, 'Folder added.');
      if (fix) {
        for (const t of state.tasks) if (t.project === name) t.project = clean;
        if (clean !== name) moves.push([name, clean]);
        if (!state.folders.some((f) => f.name === clean)) {
          state.folders.push({ id: randomBytes(6).toString('hex'), name: clean, color: [...clean].reduce((s, ch) => s + ch.charCodeAt(0), 0) % 6, party: false, logo: 0, logoTry: Date.now() });
        }
      }
    }
  }

  // 4. Tasks with no client. One whose title names exactly one client goes to that client; the rest are listed.
  const clients = state.folders.map((f) => f.name).filter((n) => n.length >= 3);
  const word = (n: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
  for (const t of state.tasks.filter((t) => !t.project)) {
    const hits = clients.filter((n) => word(n).test(t.title));
    if (hits.length === 1) {
      note('none', `"${t.title}" (${t.status}) has no client; its title names ${hits[0]}.`, `Put under ${hits[0]}.`);
      if (fix) t.project = hits[0];
    } else note('none-left', `"${t.title}" (${t.status}) has no client${hits.length ? ` (its title names ${hits.join(' and ')})` : ''}. Choose one with Change details.`, '');
  }

  // 5. People a task points at who are not on the team any more.
  const known = new Set([...state.users, ...state.guests, ...(state.staff ?? [])].map((u) => u.id));
  for (const t of state.tasks) {
    if (!known.has(t.assigneeId)) note('person', `"${t.title}" is for someone no longer on the team.`, '');
    if (!known.has(t.createdById)) note('person', `"${t.title}" was assigned by someone no longer on the team.`, '');
    const gone = (t.tagIds ?? []).filter((id) => !known.has(id));
    if (gone.length) {
      note('tag', `"${t.title}" is tagged with ${gone.length} person(s) no longer on the team.`, 'Those tags removed.');
      if (fix) {
        t.tagIds = t.tagIds!.filter((id) => known.has(id) && id !== t.assigneeId);
        if (!t.tagIds.length) delete t.tagIds;
      }
    }
  }

  // 5b. Open tasks waiting on someone who has been deactivated: nobody is working on them.
  for (const u of state.users.filter((x) => !x.active)) {
    const n = state.tasks.filter((t) => t.status === 'open' && t.assigneeId === u.id).length;
    if (n) note('idle', `${n} open task(s) are for ${u.name}, who is deactivated. Give them to someone else with Change details.`, '');
  }

  // 6. Tasks that appear twice (same id).
  const seen = new Set<string>();
  for (const t of [...state.tasks]) {
    if (seen.has(t.id)) {
      note('double', `"${t.title}" is stored twice.`, 'Second copy removed.');
      if (fix) state.tasks.splice(state.tasks.lastIndexOf(t), 1);
    }
    seen.add(t.id);
  }
  return { found, moves };
}

export async function audit() {
  return check(structuredClone(await getState()), false).found;
}

export async function repair() {
  const { found, moves } = await change((state) => check(state, true));
  // Client chat channels follow their client.
  if (moves.length) {
    const state = await getState();
    for (const [from, to] of moves) await renameClient(state, from, to).catch((e) => console.error('tidy: channel not moved', e));
  }
  return found;
}

// A person says two look-alike clients really are different: the data check stops listing the pair.
export async function keepApart(a: string, b: string) {
  await change((state) => {
    const one = state.folders.find((f) => f.id === a);
    if (one && state.folders.some((f) => f.id === b)) one.apart = [...new Set([...(one.apart ?? []), b])];
  });
}
