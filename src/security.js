/** security.txt per RFC 9116. Contact and Expires are required. */
export function securityTxt(config, now = new Date()) {
  const s = config.security;
  if (!s.contact.length) return null;
  // Default: the 1st of this month, one year on, so rebuilds in a month are identical.
  const expires = s.expires ? new Date(s.expires) : new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), 1));
  const lines = s.contact.map(c => `Contact: ${c}`);
  lines.push(`Expires: ${expires.toISOString().replace('.000', '')}`);
  for (const [key, name] of [['encryption', 'Encryption'], ['acknowledgments', 'Acknowledgments'], ['policy', 'Policy'], ['hiring', 'Hiring']]) {
    if (s[key]) lines.push(`${name}: ${s[key]}`);
  }
  if (s.languages.length) lines.push(`Preferred-Languages: ${s.languages.join(', ')}`);
  lines.push(`Canonical: ${config.site.url}/.well-known/security.txt`);
  return lines.join('\n') + '\n';
}

/** Advice only. A static build cannot set HTTP headers; your server or host must. */
export const HEADER_ADVICE = [
  'Strict-Transport-Security: max-age=31536000',
  'X-Content-Type-Options: nosniff',
  'Referrer-Policy: strict-origin-when-cross-origin',
  "Content-Security-Policy: start with Content-Security-Policy-Report-Only and tighten",
  'Permissions-Policy: camera=(), microphone=(), geolocation=()',
];
