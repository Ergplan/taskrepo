import { getState } from '../../../../lib/data';
import { hxMeOrNull, peopleOf, snapshot } from '../../../../lib/hx';
import { forModel, runTool } from '../../../../lib/hx-agent';

// The voice agent's tool: the browser passes the model's find_tasks arguments here and hands the result back to the model.
export async function POST(request: Request) {
  if (!(await hxMeOrNull())) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  const args = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const snap = await snapshot();
  const people = peopleOf(await getState());
  const { rows, filters } = runTool(snap, people, args && typeof args === 'object' ? args : {});
  return Response.json({ rows, filters, forModel: forModel(rows) });
}
