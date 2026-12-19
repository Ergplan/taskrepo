import { allowedReturn, registerClient } from '../../../lib/claude';

// Dynamic client registration: Claude registers itself and gets a client ID that carries its return addresses.
export async function POST(request: Request) {
  let body: { redirect_uris?: unknown; client_name?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'invalid_client_metadata', error_description: 'Send JSON.' }, { status: 400 });
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String).slice(0, 5) : [];
  if (!uris.length || !uris.every(allowedReturn)) {
    return Response.json({ error: 'invalid_redirect_uri', error_description: 'Only Claude can connect to jouleWise Tasks.' }, { status: 400 });
  }
  const name = String(body.client_name ?? 'Claude');
  return Response.json(
    {
      client_id: registerClient(uris, name),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    { status: 201 },
  );
}
