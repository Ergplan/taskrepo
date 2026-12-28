import { requireUser } from '../../lib/auth';
import { chaptersFor, made } from '../../lib/tutorial';
import { voiceOn } from '../../lib/voice';
import { Player } from './player';
import './help.css';

export const metadata = { title: 'Tutorial' };
// The tutorial: the whole workflow as a narrated screen film in chapters, for the team.
export default async function Help() {
  const me = await requireUser();
  const chapters = chaptersFor(me);
  const minutes = Math.round(chapters.reduce((n, c) => n + c.seconds, 0) / 60);
  return (
    <div className="tut">
      <header className="tut-head">
        <h1>Tutorial</h1>
        <p>The whole workflow in {chapters.length} short chapters, about {minutes} minutes in all. Watch it through, or open the chapter you need.</p>
      </header>
      <Player chapters={chapters} voice={voiceOn} />
      <p className="tut-foot">Filmed on a test copy of the app on {new Date(`${made}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}; the people, clients and figures in it are made up. The narration is an AI-generated voice from OpenAI.</p>
    </div>
  );
}
