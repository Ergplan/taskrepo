import { getState } from '../../../../lib/data';
import { hxMeOrNull, peopleOf, snapshot } from '../../../../lib/hx';
import { aiOn, instructions, TOOL, VOICE_MODEL } from '../../../../lib/hx-agent';

// Starts a voice conversation: makes a short-lived key for the OpenAI Realtime API, so the browser talks to it directly
// without ever seeing the real API key.
export async function POST() {
  const me = await hxMeOrNull();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  if (!aiOn()) return Response.json({ error: 'Voice needs an OpenAI API key. An admin adds OPENAI_API_KEY to the app on Vercel.' }, { status: 503 });
  const snap = await snapshot();
  const people = peopleOf(await getState());
  const res = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json', 'OpenAI-Safety-Identifier': me.user.id },
    body: JSON.stringify({
      expires_after: { anchor: 'created_at', seconds: 120 },
      session: {
        type: 'realtime',
        model: VOICE_MODEL,
        instructions: `${instructions(snap, people)}\nYou are speaking aloud: keep answers to two or three short sentences. The person may speak English or Hindi; answer in the language they use.`,
        tools: [TOOL],
        tool_choice: 'auto',
        audio: { output: { voice: 'marin' } },
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    console.error('hx voice:', res.status, (await res.text()).slice(0, 300));
    return Response.json({ error: 'The voice service did not start. Try again, or type your question.' }, { status: 502 });
  }
  const data = (await res.json()) as { value?: string };
  return Response.json({ key: data.value, model: VOICE_MODEL });
}
