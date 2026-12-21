import { notFound } from 'next/navigation';
import { requireUser } from '../../../lib/auth';
import { agentOn } from '../../../lib/agent';
import { getState } from '../../../lib/data';
import { blocks, issuers, proposal, proposals } from '../../../lib/proposals';
import { Editor } from '../editor';
import '../pr.css';

export const metadata = { title: 'Proposal · jouleWise Tasks' };

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireUser();
  const p = await proposal(id);
  if (!p) notFound();
  const [state, heads, lib, sameClient] = await Promise.all([getState(), issuers(), blocks(), proposals(p.client)]);
  const versions = sameClient.filter((x) => x.ref === p.ref).sort((a, b) => a.version - b.version).map((x) => ({ id: x.id, version: x.version, status: x.status }));
  const made = state.tasks.filter((t) => p.taskIds.includes(t.id)).map((t) => ({ id: t.id, title: t.title, open: t.status === 'open' }));
  return (
    <Editor
      key={p.id}
      initial={p}
      issuers={heads.map((h) => ({ id: h.id, short: h.short, legal: h.legal }))}
      library={lib}
      people={state.users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name }))}
      me={{ id: me.id, admin: me.role === 'admin' }}
      claude={agentOn()}
      versions={versions}
      tasks={made}
    />
  );
}
