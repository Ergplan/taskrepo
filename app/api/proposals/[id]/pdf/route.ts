import { currentUser } from '../../../../../lib/auth';
import { proposalHtml } from '../../../../../lib/pr-html';
import { issuers, proposal } from '../../../../../lib/proposals';

// The proposal as a page laid out for A4: it opens the print dialog, where Save as PDF makes the PDF.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return new Response('Sign in first.', { status: 401 });
  const { id } = await params;
  const pr = await proposal(id);
  if (!pr) return new Response('That proposal was deleted.', { status: 404 });
  const issuer = (await issuers()).find((i) => i.id === pr.issuerId);
  if (!issuer) return new Response('The letterhead of this proposal was removed.', { status: 404 });
  return new Response(proposalHtml(pr, issuer), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'private, no-store',
      'content-security-policy': "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'self'",
    },
  });
}
