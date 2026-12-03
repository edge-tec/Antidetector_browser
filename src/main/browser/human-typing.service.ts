// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Humanized Smart Paste ("Paste as Human Typing")
// Simulates realistic human keystroke rhythm (variable WPM, word
// boundary pauses, optional nearby-key typo + backspace correction)
// via CDP keyboard events so target sites never detect Ctrl+V paste.
// ──────────────────────────────────────────────────────────────────

import { processTracker } from './process-tracker'
import { logger } from '../logging/logger'

export interface HumanTypeOptions {
  profileId: string
  text: string
  minDelayMs?: number
  maxDelayMs?: number
  typoRate?: number // 0 to 0.08 (e.g., 0.02 = ~2% realistic self-corrected typos)
  pressEnter?: boolean
}

export interface HumanTypeResult {
  profileId: string
  typedChars: number
  typosSimulated: number
  durationMs: number
  url: string
}

const QWERTY_NEIGHBORS: Record<string, string> = {
  a: 'sqwz', b: 'vghn', c: 'xdfv', d: 'serfcx', e: 'wsdr', f: 'drtgvc',
  g: 'ftyhbv', h: 'gyujnb', i: 'ujko', j: 'huikmn', k: 'jiolm', l: 'kop',
  m: 'njk', n: 'bhjm', o: 'iklp', p: 'ol', q: 'wa', r: 'edft',
  s: 'awedxz', t: 'rfgy', u: 'yhji', v: 'cfgb', w: 'qase', x: 'zsdc',
  y: 'tghu', z: 'asx'
}

function randomInt(min: number, max: number): number {
  const lo = Math.max(10, Math.floor(min))
  const hi = Math.max(lo, Math.floor(max))
  return lo + Math.floor(Math.random() * (hi - lo + 1))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function pickNearbyTypo(ch: string): string | null {
  const lower = ch.toLowerCase()
  const pool = QWERTY_NEIGHBORS[lower]
  if (!pool) return null
  const picked = pool[Math.floor(Math.random() * pool.length)]
  return ch === ch.toUpperCase() && ch !== lower ? picked.toUpperCase() : picked
}

/**
 * Type text like a real human into the currently focused element of a running profile.
 */
export async function humanTypeIntoProfile(options: HumanTypeOptions): Promise<HumanTypeResult> {
  const { profileId, text } = options
  if (!profileId) throw new Error('Profile ID is required.')
  if (!text || text.length === 0) throw new Error('Text to type cannot be empty.')
  if (text.length > 10000) throw new Error('Text exceeds 10,000 character safety limit.')

  const tracked = processTracker.get(profileId)
  if (!tracked?.browser || !tracked.browser.connected) {
    throw new Error('Target profile is not running with an active browser session. Launch the profile first and click inside the target input field.')
  }

  const pages = await tracked.browser.pages()
  const activePage = pages.length > 0 ? pages[pages.length - 1] : null
  if (!activePage) {
    throw new Error('No active browser tab found in this profile.')
  }

  const minDelay = Math.max(20, Math.min(400, Number(options.minDelayMs ?? 45)))
  const maxDelay = Math.max(minDelay, Math.min(600, Number(options.maxDelayMs ?? 135)))
  const typoRate = Math.max(0, Math.min(0.08, Number(options.typoRate ?? 0)))

  const startedAt = Date.now()
  let typosSimulated = 0

  await activePage.bringToFront().catch(() => {})
  await sleep(120)

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]

    if (ch === '\r') continue
    if (ch === '\n') {
      await activePage.keyboard.press('Enter')
      await sleep(randomInt(minDelay + 60, maxDelay + 140))
      continue
    }

    // Optional natural typo + hesitation + Backspace self-correction
    if (typoRate > 0 && Math.random() < typoRate) {
      const wrong = pickNearbyTypo(ch)
      if (wrong) {
        typosSimulated++
        await activePage.keyboard.type(wrong, { delay: 0 })
        await sleep(randomInt(110, 260))
        await activePage.keyboard.press('Backspace')
        await sleep(randomInt(65, 160))
      }
    }

    await activePage.keyboard.type(ch, { delay: 0 })

    // Human rhythm: slightly longer natural pause after spaces or punctuation
    let pause = randomInt(minDelay, maxDelay)
    if (ch === ' ' || ch === '.' || ch === ',' || ch === '!' || ch === '?') {
      pause += randomInt(25, 110)
    } else if (Math.random() < 0.06) {
      // Occasional micro-hesitation mid-word
      pause += randomInt(80, 190)
    }
    await sleep(pause)
  }

  if (options.pressEnter) {
    await sleep(randomInt(80, 180))
    await activePage.keyboard.press('Enter')
  }

  const durationMs = Date.now() - startedAt
  const url = activePage.url ? activePage.url() : ''
  logger.info('automation', `[HumanTyping] Typed ${text.length} chars (${typosSimulated} typos) into profile ${profileId} in ${durationMs}ms`)

  return {
    profileId,
    typedChars: text.length,
    typosSimulated,
    durationMs,
    url
  }
}
