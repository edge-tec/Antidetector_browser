// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Live Anti-Bot Stealth Verifier & QA Benchmark Runner
// Evaluates real runtime browser telemetry inside a running profile
// and optionally opens Pixelscan / CreepJS / BrowserLeaks benchmark tabs
// ──────────────────────────────────────────────────────────────────

import { processTracker } from './process-tracker'
import { logger } from '../logging/logger'

export interface LiveStealthCheckItem {
  id: string
  label: string
  status: 'pass' | 'warn' | 'fail'
  value: string
  detail: string
}

export interface LiveStealthVerifyResult {
  profileId: string
  score: number
  passed: number
  warnings: number
  failed: number
  checkedAt: string
  checks: LiveStealthCheckItem[]
  openedBenchmarks?: string[]
}

export const STEALTH_BENCHMARK_URLS = [
  'https://pixelscan.net',
  'https://browserleaks.com/webrtc',
  'https://abrahamjuliot.github.io/creepjs/'
]

/**
 * Execute real in-page JavaScript anti-bot checks on a running browser profile.
 */
export async function runLiveStealthVerification(
  profileId: string,
  options: { openBenchmarkSites?: boolean } = {}
): Promise<LiveStealthVerifyResult> {
  const browser = processTracker.getBrowser(profileId)
  if (!browser) {
    throw new Error('Profile must be running in standard CDP mode to run Live Stealth Verification. Start the profile first.')
  }

  const pages = await browser.pages()
  const page = pages[0] || (await browser.newPage())

  const telemetry = await page.evaluate(() => {
    const winProps = Object.getOwnPropertyNames(window)
    const leakedGlobals = winProps.filter((k) =>
      /antiprofiles|__cloak|__puppeteer|__playwright|__webdriver|cdc_adoQpoasnfa76pfcZLmcfl/i.test(k)
    )

    // Canvas determinism check across two separate canvases
    const drawHash = () => {
      const c = document.createElement('canvas')
      c.width = 180
      c.height = 40
      const ctx = c.getContext('2d')
      if (!ctx) return 'no-ctx'
      ctx.fillStyle = '#f60'
      ctx.fillRect(10, 5, 100, 25)
      ctx.fillStyle = '#069'
      ctx.font = '14px Arial'
      ctx.fillText('AntiProfiles QA 123', 14, 22)
      return c.toDataURL().slice(-32)
    }
    const c1 = drawHash()
    const c2 = drawHash()

    let webglVendor = 'unavailable'
    let webglRenderer = 'unavailable'
    try {
      const glCanvas = document.createElement('canvas')
      const gl: any = glCanvas.getContext('webgl') || glCanvas.getContext('experimental-webgl')
      if (gl) {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info')
        if (dbg) {
          webglVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '')
          webglRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
        }
      }
    } catch {}

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    const fnToStringClean = Function.prototype.toString.call(navigator.permissions?.query || (() => {})).includes('[native code]')

    return {
      webdriver: Boolean((navigator as any).webdriver),
      leakedGlobals,
      canvasDeterministic: c1 === c2 && c1 !== 'no-ctx',
      canvasHash: c1,
      webglVendor,
      webglRenderer,
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      languages: Array.isArray(navigator.languages) ? navigator.languages.join(', ') : navigator.language,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: (navigator as any).deviceMemory || 0,
      timezone: tz,
      screen: `${screen.width}x${screen.height} @${window.devicePixelRatio}x`,
      fnToStringClean
    }
  })

  const checks: LiveStealthCheckItem[] = [
    {
      id: 'webdriver',
      label: 'navigator.webdriver Flag',
      status: telemetry.webdriver ? 'fail' : 'pass',
      value: String(telemetry.webdriver),
      detail: telemetry.webdriver ? 'Webdriver automation flag is exposed!' : 'Cleanly hidden (false/undefined).'
    },
    {
      id: 'window-globals',
      label: 'Zero Stealth / Automation Window Globals',
      status: telemetry.leakedGlobals.length === 0 ? 'pass' : 'fail',
      value: telemetry.leakedGlobals.length === 0 ? '0 leaked globals' : telemetry.leakedGlobals.join(', '),
      detail:
        telemetry.leakedGlobals.length === 0
          ? 'No __antiprofiles_*, __cloak*, cdc_*, or webdriver globals on window.'
          : 'Detected suspicious custom globals on window!'
    },
    {
      id: 'canvas-determinism',
      label: 'Canvas Fingerprint Determinism',
      status: telemetry.canvasDeterministic ? 'pass' : 'warn',
      value: telemetry.canvasHash,
      detail: telemetry.canvasDeterministic
        ? 'Identical deterministic canvas hash across consecutive draws (defeats noise-flip detectors).'
        : 'Canvas output differed between consecutive draws.'
    },
    {
      id: 'webgl-identity',
      label: 'WebGL Unmasked GPU Identity',
      status: telemetry.webglRenderer && !/swiftshader|llvmpipe|unavailable/i.test(telemetry.webglRenderer) ? 'pass' : 'warn',
      value: `${telemetry.webglVendor} / ${telemetry.webglRenderer}`.slice(0, 90),
      detail: /swiftshader|llvmpipe/i.test(telemetry.webglRenderer)
        ? 'Software renderer detected — hardware GPU profile recommended.'
        : 'Hardware GPU string active.'
    },
    {
      id: 'native-cloak',
      label: 'Native Function.prototype.toString Cloaking',
      status: telemetry.fnToStringClean ? 'pass' : 'warn',
      value: telemetry.fnToStringClean ? '[native code]' : 'non-native',
      detail: 'Overridden browser APIs report native function signatures.'
    },
    {
      id: 'hardware-locale',
      label: 'Hardware, Screen & Timezone Coherence',
      status: telemetry.timezone && telemetry.hardwareConcurrency >= 2 ? 'pass' : 'warn',
      value: `${telemetry.platform} • ${telemetry.hardwareConcurrency}c/${telemetry.deviceMemory}GB • ${telemetry.screen} • ${telemetry.timezone}`,
      detail: `Languages: ${telemetry.languages}`
    }
  ]

  let openedBenchmarks: string[] | undefined
  if (options.openBenchmarkSites) {
    openedBenchmarks = []
    for (const url of STEALTH_BENCHMARK_URLS) {
      try {
        const tab = await browser.newPage()
        tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {})
        openedBenchmarks.push(url)
      } catch {}
    }
  }

  const passed = checks.filter((c) => c.status === 'pass').length
  const warnings = checks.filter((c) => c.status === 'warn').length
  const failed = checks.filter((c) => c.status === 'fail').length
  const score = Math.max(0, Math.round(((passed + warnings * 0.5) / checks.length) * 100))

  logger.info('diagnostics', `[LiveStealthVerifier] Profile ${profileId} scored ${score}% (${passed} pass, ${warnings} warn, ${failed} fail)`)

  return {
    profileId,
    score,
    passed,
    warnings,
    failed,
    checkedAt: new Date().toISOString(),
    checks,
    openedBenchmarks
  }
}
