// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Google Redirect Interceptor (CDP Fetch Domain)
// Intercepts Google /sorry/, /url, and redirect interstitial pages
// at the network level and redirects directly to the destination URL.
// ──────────────────────────────────────────────────────────────────

import { Page } from 'puppeteer-core'
import { logger } from '../../logging/logger'

/**
 * Known Google redirect/interstitial URL patterns.
 * Strictly limited to search /sorry/ bot block pages.
 * Never match accounts.google.com or authentication services.
 */
const GOOGLE_REDIRECT_PATTERNS = [
  { hostname: /^(www\.)?google\.[a-z.]+$/i, path: '/sorry/' },
  { hostname: /^ipv4\.google\.[a-z.]+$/i, path: '/sorry/' }
]

/**
 * Check if a URL is an authentication or login flow that must never be intercepted.
 */
function isAuthOrAccountUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    const path = parsed.pathname.toLowerCase()

    if (
      host.includes('accounts.google.') ||
      host.includes('myaccount.google.') ||
      host.includes('oauth2.googleapis.') ||
      host.includes('apis.google.com') ||
      host.includes('identitytoolkit.googleapis.')
    ) {
      return true
    }

    if (
      path.includes('/signin') ||
      path.includes('/signup') ||
      path.includes('/servicelogin') ||
      path.includes('/checkcookie') ||
      path.includes('/oauth') ||
      path.includes('/identifier') ||
      path.includes('/challenge') ||
      path.includes('/v3/signin')
    ) {
      return true
    }

    return false
  } catch {
    return false
  }
}

/**
 * Query parameter names that Google uses to carry the original destination URL.
 */
const DESTINATION_PARAMS = ['continue', 'url', 'q', 'dest', 'redirect', 'target']

/**
 * Check if a URL is a Google redirect/interstitial page.
 */
function isGoogleRedirectUrl(url: string): boolean {
  try {
    if (isAuthOrAccountUrl(url)) return false
    const parsed = new URL(url)
    return GOOGLE_REDIRECT_PATTERNS.some(
      (pattern) => pattern.hostname.test(parsed.hostname) && parsed.pathname.startsWith(pattern.path)
    )
  } catch {
    return false
  }
}

/**
 * Extract the original destination URL from a Google redirect URL.
 * Tries multiple known query parameter names and validates the result.
 */
function extractDestinationUrl(redirectUrl: string): string | null {
  try {
    if (isAuthOrAccountUrl(redirectUrl)) return null
    const parsed = new URL(redirectUrl)
    for (const param of DESTINATION_PARAMS) {
      const value = parsed.searchParams.get(param)
      if (value) {
        // The value might be URL-encoded, try to decode it
        let decoded = value
        try {
          decoded = decodeURIComponent(value)
        } catch {
          decoded = value
        }

        // Never redirect into auth pages or abort auth flows
        if (isAuthOrAccountUrl(decoded)) {
          return null
        }

        // Validate it looks like a proper URL
        if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
          return decoded
        }

        // Try prepending https:// if it looks like a domain
        if (decoded.includes('.') && !decoded.includes(' ') && !decoded.startsWith('/')) {
          return `https://${decoded}`
        }
      }
    }

    // Fallback: check for Google /url format where destination is in 'q' after hash
    const hashParams = new URLSearchParams(parsed.hash.slice(1))
    for (const param of DESTINATION_PARAMS) {
      const value = hashParams.get(param)
      if (value && (value.startsWith('http://') || value.startsWith('https://'))) {
        if (isAuthOrAccountUrl(value)) return null
        return value
      }
    }

    return null
  } catch {
    return null
  }
}

/**
 * Auto-aborting `/sorry/` and calling `page.goto(?continue=...)` creates an infinite
 * reload loop (`search -> /sorry/?continue=search -> search`). Keep as a safe no-op
 * so navigation and challenge/verification pages complete without reloading forever.
 */
export async function setupGoogleRedirectInterceptor(_page: Page): Promise<void> {
  logger.info('browser', '[GoogleRedirectInterceptor] Auto-redirect disabled to prevent infinite reload loops')
}
