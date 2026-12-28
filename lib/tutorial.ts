// The in-app tutorial: chapters of screen film with a line of narration for each step. The film and this list are
// made together by tests/tutorial_rec.py, which drives the whole app on a local copy and checks every step, so the
// script, the timings and the film always agree. People and figures in the film are made up.
import data from './tutorial.json';
import type { User } from './data';

export type Step = { id: string; say: string; from: number; to: number };
export type Chapter = { id: string; title: string; about: string; admin: boolean; seconds: number; bytes: number; steps: Step[] };
export const made: string = data.made;
const all = data.chapters as Chapter[];

// Admin chapters (fees, adding people) are listed for admins only, and their film and voice are refused to others.
export const chaptersFor = (me: User) => all.filter((c) => !c.admin || me.role === 'admin');
export const chapterFor = (me: User, id: string) => chaptersFor(me).find((c) => c.id === id);
