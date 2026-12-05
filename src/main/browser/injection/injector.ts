// ──────────────────────────────────────────────────────────────────
// AntiProfiles v3 — Browser Injection Orchestrator
// Builds and injects fingerprint override scripts via CDP
// Page.addScriptToEvaluateOnNewDocument & Emulation domain
// Integrated with v3 browser-compat-matrix for accurate Client Hints
// ──────────────────────────────────────────────────────────────────

import { Page, Browser } from 'puppeteer-core'
import { shell } from 'electron'
import { Fingerprint, OSType } from '../../fingerprint/types'
import { getNotABrandVersion, getEngineForBrowser, hasFeatureFlag } from '../../fingerprint/browser-compat-matrix'
import { logger } from '../../logging/logger'
import { IosAuthRuntimeEngine, setupIosGoogleAuthInterception } from '../auth/ios-auth-runtime'

// Import injection script builders
import { buildNativeCloakerScript } from './scripts/native-cloaker'
import { buildNavigatorScript } from './scripts/navigator'
import { buildScreenScript } from './scripts/screen'
import { buildWebGLScript } from './scripts/webgl'
import { buildWebGPUScript } from './scripts/webgpu'
import { buildSpeechSynthesisScript } from './scripts/speech'
import { buildWorkerConsistencyScript } from './scripts/worker-consistency'
import { buildCanvasScript } from './scripts/canvas'
import { buildAudioScript } from './scripts/audio'
import { buildClientRectsScript } from './scripts/client-rects'
import { buildMediaDevicesScript } from './scripts/media-devices'
import { buildBatteryScript } from './scripts/battery'
import { buildNetworkInfoScript } from './scripts/network-info'
import { buildPermissionsScript } from './scripts/permissions'
import { buildFontsScript } from './scripts/fonts'
import { buildGeolocationScript } from './scripts/geolocation'
import { buildTimezoneScript } from './scripts/timezone'
import { buildWebRTCScript } from './scripts/webrtc'
import { buildGoogleRedirectBypassScript } from './scripts/google-redirect-bypass'
import { buildGoogleAuthNoticeScript } from './scripts/google-auth-notice'
import { setupGoogleRedirectInterceptor } from './google-redirect-interceptor'

/**
 * Build the complete injection script from all sub-scripts.
 * This is a single IIFE that runs before any page JavaScript.
 */
export function buildInjectionScript(fingerprint: Fingerprint, browserType?: 'chrome' | 'firefox'): string {
  const bType = browserType || fingerprint.browser?.type || (fingerprint.navigator?.userAgent?.includes('Firefox') ? 'firefox' : 'chrome')
  const isFirefox = bType === 'firefox' || !!(fingerprint.navigator?.userAgent && fingerprint.navigator.userAgent.includes('Firefox'))
  const isIos = fingerprint.navigator?.platform === 'iPhone' || fingerprint.navigator?.platform === 'iPad' || !!(fingerprint.navigator?.userAgent && (fingerprint.navigator.userAgent.includes('iPhone') || fingerprint.navigator.userAgent.includes('iPad') || fingerprint.navigator.userAgent.includes('CriOS') || fingerprint.navigator.userAgent.includes('FxiOS')))
  const isMobile = isIos || !!fingerprint.navigator?.touchSupport || (fingerprint.navigator?.platform && fingerprint.navigator.platform.includes('arm')) || (fingerprint.navigator?.platform && fingerprint.navigator.platform.includes('Android')) || (fingerprint.navigator?.userAgent && fingerprint.navigator.userAgent.includes('Android'))
  
  // 1. Core environment integrity scripts — ALWAYS run on 100% of domains (including x.com, twitter.com, google.com)
  const coreScripts = [
    buildNativeCloakerScript(),
    buildNavigatorScript(fingerprint.navigator, bType),
    buildScreenScript(fingerprint.screen),
    buildWebGLScript(fingerprint.webgl),
    buildWebGPUScript(fingerprint.webgl, fingerprint.navigator, bType),
    buildSpeechSynthesisScript(fingerprint.navigator, fingerprint.locale),
    buildWorkerConsistencyScript(fingerprint.navigator, fingerprint.webgl),
    buildFontsScript(fingerprint.fonts),
    buildGeolocationScript(fingerprint.geolocation),
    buildTimezoneScript(fingerprint.timezone),
    buildWebRTCScript(fingerprint.webrtc),
    buildNetworkInfoScript(fingerprint.networkInfo),
    buildPermissionsScript(fingerprint.permissions),
    buildClientRectsScript(fingerprint.clientRects),
    buildGoogleRedirectBypassScript()
  ]

  // 2. Peripheral/noise scripts — safely executed
  const noiseScripts = [
    buildCanvasScript(fingerprint.canvas),
    buildAudioScript(fingerprint.audio),
    buildMediaDevicesScript(fingerprint.mediaDevices),
    buildBatteryScript(fingerprint.battery)
  ]

  // Wrap all scripts in a single IIFE with Safe Domain Policy & error isolation
  return `(function() {
  'use strict';
  try {
    // ── Universal Automation Shield (Orbita / GoLogin Rule) ──
    // Eliminates navigator.webdriver across ALL domains (including Google Accounts & Gmail)
    // to strictly comply with Google Rule #3: "Controlled through software automation".
    try {
      var proto = Object.getPrototypeOf(navigator) || Navigator.prototype;
      delete proto.webdriver;
      Object.defineProperty(proto, 'webdriver', {
        get: function() { return false; },
        set: undefined,
        enumerable: true,
        configurable: true
      });
      if ('webdriver' in navigator) {
        try {
          Object.defineProperty(navigator, 'webdriver', {
            get: function() { return false; },
            configurable: true
          });
        } catch(e) {}
      }
    } catch(e) {}

    // Ensure desktop window.chrome standard runtime is present (ONLY on Desktop Chrome, NOT on Firefox or iOS Safari)
    try {
      if (typeof window !== 'undefined' && !${(isFirefox || isIos) ? 'true' : 'false'} && !window.chrome) {
        window.chrome = {
          ...(!${isMobile ? 'true' : 'false'} ? {
            app: {
              isInstalled: false,
              InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
              RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' }
            }
          } : {}),
          runtime: {
            OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update', UPDATE: 'update' },
            OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' },
            PlatformArch: { ARM: 'arm', ARM64: 'arm64', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
            PlatformNaclArch: { ARM: 'arm', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
            PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' },
            RequestUpdateCheckStatus: { NO_UPDATE: 'no_update', THROTTLED: 'throttled', UPDATE_AVAILABLE: 'update_available' }
          }
        };
      }
    } catch(e) {}

    // ── 1. Execute Core Environment Overrides (Navigator, Screen, Timezone, Client Hints, WebRTC) ──
    // Crucial: Must execute across ALL domains so navigator.platform, userAgentData, and HTTP headers match 100%.
    ${coreScripts.join('\n\n    ')}

    // ── Safe Domain Policy (Orbita / GoLogin Standard) ──
    // Core environment consistency is maintained across all origins (including Google, X, Facebook, LinkedIn, GitHub).
    // Peripheral noise modifications (Canvas, Audio, MediaDevices, Battery) are selectively bypassed on BotGuard/Auth challenge pages
    // so hardware cryptographic attestation challenges pass natively with genuine device metrics.
    function isProtectedAuthDomain() {
      try {
        var loc = (typeof window !== 'undefined' ? window.location : null) || {};
        var rawHost = (loc.hostname || loc.host || '').toLowerCase();
        var host = rawHost.split(':')[0];
        var path = (loc.pathname || '').toLowerCase();
        var href = (loc.href || '').toLowerCase();

        // Always keep peripheral canvas/audio noise off bot/verification & challenge pages
        // so Cloudflare Turnstile / hCaptcha / reCAPTCHA challenges do not reload in a loop.
        if (
          host === 'challenges.cloudflare.com' || host.endsWith('.cloudflare.com') ||
          host === 'hcaptcha.com' || host.endsWith('.hcaptcha.com') ||
          host === 'recaptcha.net' || host.endsWith('.recaptcha.net') ||
          path.indexOf('/cdn-cgi/') !== -1
        ) {
          return true;
        }

        var isTrustedAuthHost = (
          host === 'x.com' || host.endsWith('.x.com') ||
          host === 'twitter.com' || host.endsWith('.twitter.com') ||
          host === 'google.com' || host.endsWith('.google.com') ||
          host === 'facebook.com' || host.endsWith('.facebook.com') ||
          host === 'instagram.com' || host.endsWith('.instagram.com') ||
          host === 'linkedin.com' || host.endsWith('.linkedin.com') ||
          host === 'github.com' || host.endsWith('.github.com') ||
          host === 'apple.com' || host.endsWith('.apple.com')
        );

        if (!isTrustedAuthHost) {
          return false;
        }

        return (
          host === 'accounts.google.com' ||
          host === 'myaccount.google.com' ||
          host === 'oauth2.googleapis.com' ||
          host === 'mail.google.com' ||
          path.indexOf('/challenge') !== -1 ||
          path.indexOf('/signin') !== -1 ||
          path.indexOf('/servicelogin') !== -1 ||
          path.indexOf('/i/flow/login') !== -1 ||
          path.indexOf('/i/flow/') !== -1 ||
          href.indexOf('/v3/signin') !== -1 ||
          href.indexOf('/identifier') !== -1
        );
      } catch(e) {
        return false;
      }
    }

    if (!isProtectedAuthDomain()) {
      ${noiseScripts.join('\n\n      ')}
    }

    // ── Same-Origin Iframe Stealth Guard (Prevents about:blank / srcdoc iframe prototype leaks) ──
    try {
      var iframeDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
      if (iframeDesc && typeof iframeDesc.get === 'function') {
        var origContentWindowGet = iframeDesc.get;
        var patchedFrames = new WeakSet();
        var fpPlatform = ${JSON.stringify(fingerprint.navigator?.platform || 'Win32')};
        var fpCores = ${JSON.stringify(fingerprint.navigator?.hardwareConcurrency || 8)};
        var fpMem = ${JSON.stringify(fingerprint.navigator?.deviceMemory || 8)};
        var fpLangs = ${JSON.stringify(fingerprint.navigator?.languages || ['en-US', 'en'])};
        var fpWebglVendor = ${JSON.stringify(fingerprint.webgl?.unmaskedVendor || 'Google Inc. (NVIDIA)')};
        var fpWebglRenderer = ${JSON.stringify(fingerprint.webgl?.unmaskedRenderer || 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0, D3D11)')};
        var patchIframeWin = function(win) {
          if (!win || patchedFrames.has(win)) return;
          patchedFrames.add(win);
          try {
            var navProto = win.Navigator && win.Navigator.prototype;
            if (navProto) {
              Object.defineProperty(navProto, 'webdriver', { get: function() { return false; }, configurable: true });
              Object.defineProperty(navProto, 'platform', { get: function() { return fpPlatform; }, configurable: true });
              Object.defineProperty(navProto, 'hardwareConcurrency', { get: function() { return fpCores; }, configurable: true });
              if ('deviceMemory' in navProto) {
                Object.defineProperty(navProto, 'deviceMemory', { get: function() { return fpMem; }, configurable: true });
              }
              Object.defineProperty(navProto, 'languages', { get: function() { return Object.freeze(fpLangs.slice()); }, configurable: true });
            }
            var patchGl = function(glProto) {
              if (!glProto || !glProto.getParameter) return;
              var origGp = glProto.getParameter;
              glProto.getParameter = function(p) {
                if (p === 0x9245 || p === 37445) return fpWebglVendor;
                if (p === 0x9246 || p === 37446) return fpWebglRenderer;
                return origGp.apply(this, arguments);
              };
            };
            if (win.WebGLRenderingContext) patchGl(win.WebGLRenderingContext.prototype);
            if (win.WebGL2RenderingContext) patchGl(win.WebGL2RenderingContext.prototype);
          } catch (ie) {}
        };
        var cloakGetterFn = typeof __cloakGetter === 'function' ? __cloakGetter : function(f) { return f; };
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
          get: cloakGetterFn(function() {
            var win = origContentWindowGet.call(this);
            try { if (win && win.location && (win.location.href === 'about:blank' || win.location.origin === window.location.origin)) patchIframeWin(win); } catch (ce) {}
            return win;
          }, 'contentWindow'),
          configurable: true,
          enumerable: true
        });
      }
    } catch (iframeErr) {}
  } catch(e) {
    // Silent failure — don't let injection errors break the page
  }
})();`
}

import { DeviceConsistencyValidator } from '../device/device-consistency'

/**
 * Build Client Hints userAgentMetadata aligned with OS platform and browser version.
 * Derived directly from the centralized DeviceConsistencyValidator.
 */
export function buildUserAgentMetadata(fingerprint: Fingerprint): any {
  const nav = fingerprint.navigator || ({} as any)
  const uaChromeVer = (nav.userAgent || '').match(/(?:Chrome|CriOS)\/(\d+(?:\.\d+)*)/i)?.[1]
  const rawVer = uaChromeVer || nav.browserVersion || '136.0.0.0'
  const brandVersion = rawVer.split('.')[0] || '136'
  const fullVersion = (nav.browserVersion && nav.browserVersion.startsWith(`${brandVersion}.`) && !nav.browserVersion.endsWith('.0.0.0'))
    ? nav.browserVersion
    : rawVer
  const osType = (fingerprint as any).osType || ''

  const resolved = DeviceConsistencyValidator.resolvePlatformProfile({
    osType,
    userAgent: nav.userAgent,
    platform: nav.platform,
    browserVersion: fullVersion,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    touchSupport: nav.touchSupport,
    maxTouchPoints: nav.maxTouchPoints,
    deviceModel: (nav as any).deviceModelCode || (nav as any).deviceModel
  })

  const notABrandVer = getNotABrandVersion(fullVersion)

  return {
    brands: [
      { brand: 'Chromium', version: brandVersion },
      { brand: 'Google Chrome', version: brandVersion },
      { brand: 'Not_A Brand', version: notABrandVer }
    ],
    fullVersionList: [
      { brand: 'Chromium', version: fullVersion },
      { brand: 'Google Chrome', version: fullVersion },
      { brand: 'Not_A Brand', version: `${notABrandVer}.0.0.0` }
    ],
    fullVersion,
    platform: resolved.clientHintsPlatform,
    platformVersion: resolved.clientHintsPlatformVersion,
    architecture: resolved.architecture === 'arm64' ? 'arm' : 'x86',
    model: resolved.model,
    mobile: resolved.mobile,
    bitness: resolved.bitness
  }
}

/**
 * Inject fingerprint overrides into a single page via CDP.
 */
export async function injectFingerprint(page: Page, fingerprint: Fingerprint): Promise<void> {
  await applyPageEmulation(page, fingerprint)
}

async function applyPageEmulation(page: Page, fingerprint: Fingerprint): Promise<void> {
  if (!page || (page as any).__apEmulationAttached) {
    return
  }
  ;(page as any).__apEmulationAttached = true

  const isAndroid = fingerprint.navigator?.userAgent?.includes('Android') || fingerprint.navigator?.appVersion?.includes('Android')
  const isIOS = fingerprint.navigator?.userAgent?.includes('iPhone') || fingerprint.navigator?.userAgent?.includes('iPad') || fingerprint.navigator?.platform === 'iPhone'
  const isFirefox = fingerprint.browser?.type === 'firefox' || fingerprint.navigator?.userAgent?.includes('Firefox')

  const script = buildInjectionScript(fingerprint, isFirefox ? 'firefox' : 'chrome')

  try {
    // Single consolidated evaluation on every new document/frame
    await page.evaluateOnNewDocument(script)
  } catch (err: any) {
    logger.warn('browser', `Failed to evaluateOnNewDocument: ${err.message}`)
  }

  if (!isAndroid && !isIOS) {
    try {
      await page.setViewport(null)
    } catch {}
  }

  // Setup Google redirect interception (CDP Fetch layer) - skip on accounts/auth pages
  try {
    const currentUrl = page.url() || ''
    if (!currentUrl.includes('accounts.google.') && !currentUrl.includes('mail.google.') && !currentUrl.includes('/signin') && !currentUrl.includes('/oauth')) {
      await setupGoogleRedirectInterceptor(page)
    }
  } catch (err: any) {
    logger.warn('browser', `Could not setup Google redirect interceptor: ${err.message}`)
  }

  // Note: iOS profiles browse all sites (including Google/YouTube/Auth) directly inside the isolated
  // antidetect browser without aborting requests or kicking users out to the host system browser.

  try {
    const client = await page.target().createCDPSession()

    // ── Enterprise Device & Viewport Emulation (Mobile vs Desktop) ──
    if (isAndroid || isIOS) {
      const mobileWidth = Math.max(320, Math.min(fingerprint.screen?.width || 412, 1024))
      const mobileHeight = Math.max(568, Math.min(fingerprint.screen?.height || 915, 1400))
      const mobileDpr = fingerprint.screen?.devicePixelRatio || (isIOS ? 3 : 3)
      const isLandscape = mobileWidth > mobileHeight

      try {
        await client.send('Emulation.setDeviceMetricsOverride', {
          width: mobileWidth,
          height: mobileHeight,
          deviceScaleFactor: mobileDpr,
          mobile: true,
          screenWidth: mobileWidth,
          screenHeight: mobileHeight,
          screenOrientation: {
            type: isLandscape ? 'landscapePrimary' : 'portraitPrimary',
            angle: isLandscape ? 90 : 0
          }
        })
      } catch (err: any) {
        logger.warn('browser', `Could not set mobile CDP device metrics: ${err.message}`)
      }

      try {
        await client.send('Emulation.setTouchEmulationEnabled', {
          enabled: true,
          maxTouchPoints: fingerprint.navigator?.maxTouchPoints || 5
        })
        await client.send('Emulation.setEmitTouchEventsForMouse', {
          enabled: true,
          configuration: 'mobile'
        })
      } catch {}
    } else {
      // Desktop: keep viewport fluidly resizable while screen/DPR/UA/Client Hints match the selected desktop OS
      await client.send('Emulation.clearDeviceMetricsOverride')
    }

    // Hardware Concurrency CDP Override (applies to main thread + Web Workers / ServiceWorkers)
    if (fingerprint.navigator?.hardwareConcurrency) {
      try {
        await client.send('Emulation.setHardwareConcurrencyOverride', {
          hardwareConcurrency: fingerprint.navigator.hardwareConcurrency
        })
      } catch {}
    }

    // Locale CDP Override (V8 ICU / Intl level)
    if (fingerprint.locale?.language) {
      try {
        await client.send('Emulation.setLocaleOverride', {
          locale: fingerprint.locale.language.replace('-', '_')
        })
      } catch {}
    }

    // Geolocation CDP Override
    if (fingerprint.geolocation && (fingerprint.geolocation.mode === 'custom' || fingerprint.geolocation.mode === 'ip-based')) {
      try {
        await client.send('Emulation.setGeolocationOverride', {
          latitude: fingerprint.geolocation.latitude || 40.7128,
          longitude: fingerprint.geolocation.longitude || -74.006,
          accuracy: fingerprint.geolocation.accuracy || 50
        })
      } catch (err: any) {
        logger.warn('browser', `Could not set CDP Geolocation override: ${err.message}`)
      }
    }

    // Timezone CDP Override (Native V8 ICU / Date / Intl level)
    if (fingerprint.timezone?.timezone) {
      try {
        await client.send('Emulation.setTimezoneOverride', {
          timezoneId: fingerprint.timezone.timezone
        })
      } catch (err: any) {
        logger.warn('browser', `Could not set CDP Timezone override: ${err.message}`)
      }
    }

    // ── Universal User-Agent & Client Hints Override ──
    const osType: OSType = (fingerprint as any).osType || (fingerprint.navigator as any)?.osType || (isAndroid ? 'android' : isIOS ? 'ios' : 'windows-10')
    const browserType: 'chrome' | 'firefox' = isFirefox ? 'firefox' : 'chrome'
    const engine = getEngineForBrowser(osType, browserType)
    const shouldSendClientHints = engine === 'blink' && hasFeatureFlag(osType, browserType, 'client-hints')

    const nav = fingerprint.navigator || ({} as any)
    const resolvedPlatform = DeviceConsistencyValidator.resolvePlatformProfile({
      osType,
      browserType,
      userAgent: nav.userAgent,
      platform: nav.platform,
      browserVersion: nav.browserVersion || '131.0.0.0',
      hardwareConcurrency: nav.hardwareConcurrency,
      deviceMemory: nav.deviceMemory,
      touchSupport: nav.touchSupport,
      maxTouchPoints: nav.maxTouchPoints,
      deviceModel: (nav as any).deviceModelCode || (nav as any).deviceModel
    })

    const userAgentMetadata = buildUserAgentMetadata(fingerprint)
    const acceptLanguage = (fingerprint.locale?.languages || ['en-US', 'en']).join(',')
    const uaString = nav.userAgent || resolvedPlatform.userAgent

    // Override at Network CDP domain cleanly:
    // Note: top-level `platform` sets navigator.platform (e.g. 'Win32', 'MacIntel', 'Linux armv8l', 'iPhone'),
    // while `userAgentMetadata.platform` sets Sec-CH-UA-Platform (e.g. 'Windows', 'macOS', 'Android').
    await client.send('Network.setUserAgentOverride', {
      userAgent: uaString,
      acceptLanguage,
      platform: nav.platform || resolvedPlatform.platformString,
      userAgentMetadata: shouldSendClientHints ? userAgentMetadata : undefined
    })
  } catch (err: any) {
    logger.warn('browser', `Could not apply CDP page emulation: ${err.message}`)
  }

  // ── Passive Verification Page Diagnostic Recording ──
  try {
    page.on('response', (response) => {
      try {
        const url = response.url()
        const status = response.status()
        if (
          url.includes('google.com/sorry/') ||
          url.includes('challenges.cloudflare.com') ||
          url.includes('geo.captcha-delivery.com') ||
          url.includes('arkoselabs.com') ||
          url.includes('recaptcha/enterprise')
        ) {
          logger.info('diagnostics', `[AuthNetworkDiagnostic] Status: ${status} on URL: ${url.split('?')[0].slice(0, 100)}`, {
            status,
            endpoint: url.split('?')[0],
            platform: fingerprint.navigator?.platform,
            locale: fingerprint.locale?.language,
            timezone: fingerprint.timezone?.timezone
          })
        }
      } catch {}
    })
  } catch {}
}

/**
 * Set up fingerprint injection for all current and future pages in a browser.
 */
export async function setupBrowserInjection(browser: Browser, fingerprint: Fingerprint): Promise<void> {
  // Inject into all existing pages
  try {
    const pages = await browser.pages()
    for (const page of pages) {
      await applyPageEmulation(page, fingerprint)
    }
  } catch (err: any) {
    logger.warn('browser', `Could not inject into existing pages: ${err.message}`)
  }

  // Inject into all future pages/tabs AND Dedicated/Service Workers
  browser.on('targetcreated', async (target) => {
    try {
      const targetType = String(target.type())
      if (targetType === 'page') {
        const page = await target.page()
        if (page) {
          await applyPageEmulation(page, fingerprint)
        }
      } else if (targetType === 'worker' || targetType === 'service_worker' || targetType === 'shared_worker') {
        // Synchronize worker thread User-Agent, Client Hints, HardwareConcurrency, and Timezone via CDP
        const workerClient = await target.createCDPSession()
        const nav = fingerprint.navigator || ({} as any)
        const userAgentMetadata = buildUserAgentMetadata(fingerprint)
        const acceptLanguage = (fingerprint.locale?.languages || ['en-US', 'en']).join(',')

        if (nav.hardwareConcurrency) {
          await workerClient.send('Emulation.setHardwareConcurrencyOverride', {
            hardwareConcurrency: nav.hardwareConcurrency
          }).catch(() => {})
        }
        if (fingerprint.timezone?.timezone) {
          await workerClient.send('Emulation.setTimezoneOverride', {
            timezoneId: fingerprint.timezone.timezone
          }).catch(() => {})
        }
        if (nav.userAgent) {
          await workerClient.send('Network.setUserAgentOverride', {
            userAgent: nav.userAgent,
            acceptLanguage,
            platform: nav.platform || 'Win32',
            userAgentMetadata
          }).catch(() => {})
        }
      }
    } catch {
      // Ignore errors for transient targets
    }
  })

  logger.info('browser', 'Browser injection setup complete (Pages + Workers synchronized)')
}
