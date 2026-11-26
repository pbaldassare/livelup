import { describe, expect, it } from 'vitest';
import { isOAuthConsentPath, oauthConsentPath } from '@/lib/oauthConsent';
import {
  parseBearer,
  protectedResourceMetadata,
  wwwAuthenticate,
} from '../../../supabase/functions/mcp/auth';

describe('oauthConsent', () => {
  it('accepts only the consent path with a valid authorization_id', () => {
    expect(isOAuthConsentPath(oauthConsentPath('abc123-XYZ_9'))).toBe(true);
    expect(isOAuthConsentPath('/oauth/consent')).toBe(false);
    expect(isOAuthConsentPath('/oauth/consent?authorization_id=')).toBe(false);
    expect(isOAuthConsentPath('/oauth/consent?authorization_id=../../admin')).toBe(false);
    expect(isOAuthConsentPath('/oauth/consent?authorization_id=abc12345&next=//evil.com')).toBe(false);
    expect(isOAuthConsentPath('https://evil.com/oauth/consent?authorization_id=abc12345')).toBe(false);
    expect(isOAuthConsentPath(null)).toBe(false);
  });
});

describe('mcp auth helpers', () => {
  const url = 'https://ref.supabase.co';

  it('parses bearer tokens', () => {
    expect(parseBearer('Bearer abc.def')).toBe('abc.def');
    expect(parseBearer('bearer abc')).toBe('abc');
    expect(parseBearer('Basic abc')).toBeNull();
    expect(parseBearer('Bearer ')).toBeNull();
    expect(parseBearer(null)).toBeNull();
  });

  it('points clients at Supabase Auth via resource metadata', () => {
    expect(protectedResourceMetadata(`${url}/`)).toMatchObject({
      resource: `${url}/functions/v1/mcp`,
      authorization_servers: [`${url}/auth/v1`],
    });
    expect(wwwAuthenticate(url)).toBe(
      `Bearer resource_metadata="${url}/functions/v1/mcp/.well-known/oauth-protected-resource"`,
    );
    expect(wwwAuthenticate(url, 'invalid_token')).toContain('error="invalid_token"');
  });
});
