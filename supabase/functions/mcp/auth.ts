// Pure helpers (no Deno/npm imports) so they can be unit-tested from Vitest.

/** Extracts the token from an `Authorization: Bearer <token>` header. */
export function parseBearer(header: string | null | undefined): string | null {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i)
  return match ? match[1] : null
}

/** Public URL of this MCP server (the OAuth "resource"). */
export function resourceUrl(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/mcp`
}

/** RFC 9728 protected-resource metadata: tells MCP clients to log in via Supabase Auth. */
export function protectedResourceMetadata(supabaseUrl: string) {
  return {
    resource: resourceUrl(supabaseUrl),
    authorization_servers: [`${supabaseUrl.replace(/\/+$/, '')}/auth/v1`],
    bearer_methods_supported: ['header'],
    resource_name: 'Livelapp (Personal Trainer)',
  }
}

/** `WWW-Authenticate` value for a 401, pointing clients at the metadata above. */
export function wwwAuthenticate(supabaseUrl: string, error?: 'invalid_token'): string {
  const meta = `${resourceUrl(supabaseUrl)}/.well-known/oauth-protected-resource`
  return error
    ? `Bearer error="${error}", resource_metadata="${meta}"`
    : `Bearer resource_metadata="${meta}"`
}

/** `client_id` claim of a Supabase OAuth access token (which AI client is calling). Token already verified. */
export function jwtClientId(token: string): string | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const id = JSON.parse(atob(payload)).client_id
    return typeof id === 'string' ? id : null
  } catch {
    return null
  }
}
