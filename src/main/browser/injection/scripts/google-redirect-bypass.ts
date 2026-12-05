// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Google Redirect Bypass (Client-Side Fallback)
// Injected via evaluateOnNewDocument to catch /sorry/ bot gate pages.
// Explicitly ignores accounts.google.com and authentication flows.
// ──────────────────────────────────────────────────────────────────

/**
 * Redirecting `/sorry/` back to `?continue=` client-side causes an infinite reload loop
 * when Google serves `/sorry/index?continue=https://www.google.com/search?...`.
 * Return a harmless no-op so search and verification pages settle cleanly.
 */
export function buildGoogleRedirectBypassScript(): string {
  return ';(function(){ /* Google /sorry/ auto-redirect disabled to prevent infinite reload loops */ })();'
}
