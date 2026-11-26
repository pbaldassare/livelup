/** Pagina di consenso OAuth 2.1 (Supabase Auth > OAuth Server > Authorization Path). */
export const OAUTH_CONSENT_PATH = '/oauth/consent';

// Supabase authorization_id: opaque token, kept to a safe charset so it can't smuggle a path.
const AUTHORIZATION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function oauthConsentPath(authorizationId: string): string {
  return `${OAUTH_CONSENT_PATH}?authorization_id=${encodeURIComponent(authorizationId)}`;
}

/** True only for `/oauth/consent?authorization_id=<id>`: the one `?next=` AuthPage may follow. */
export function isOAuthConsentPath(path: string | null | undefined): path is string {
  if (!path || !path.startsWith(`${OAUTH_CONSENT_PATH}?`)) return false;
  const params = new URLSearchParams(path.slice(OAUTH_CONSENT_PATH.length + 1));
  const id = params.get('authorization_id');
  return !!id && AUTHORIZATION_ID_RE.test(id) && path === oauthConsentPath(id);
}
