export function buildShareableInvitationUrl(token, origin) {
  if (typeof token !== 'string' || !token) {
    throw new TypeError('An invitation token is required to build the signup link.');
  }

  const url = new URL('/login', origin);
  url.searchParams.set('invite', token);
  return url.toString();
}
