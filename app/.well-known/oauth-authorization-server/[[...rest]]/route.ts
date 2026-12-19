import { originOf } from '../../../../lib/claude';

export function GET(request: Request) {
  const origin = originOf(request);
  return Response.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['tasks'],
      client_id_metadata_document_supported: true,
    },
    { headers: { 'access-control-allow-origin': '*' } },
  );
}
