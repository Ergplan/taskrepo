import { currentUser } from '../../../../../lib/auth';
import { fileName, proposalDocx } from '../../../../../lib/pr-docx';
import { issuers, proposal } from '../../../../../lib/proposals';

export const maxDuration = 60;

// The proposal as a Word file, for anyone on the team.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const { id } = await params;
  const pr = await proposal(id);
  if (!pr) return new Response('That proposal was deleted.', { status: 404 });
  const issuer = (await issuers()).find((i) => i.id === pr.issuerId);
  if (!issuer) return new Response('The letterhead of this proposal was removed.', { status: 404 });
  const bytes = await proposalDocx(pr, issuer);
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName(pr, issuer, 'docx'))}`,
      'cache-control': 'private, no-store',
    },
  });
}
