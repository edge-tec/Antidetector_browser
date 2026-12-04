// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Navigator Injection Script Builder
// Overrides navigator.* properties, Client Hints, plugins, and native fidelity
// ──────────────────────────────────────────────────────────────────

import { NavigatorFingerprint } from '../../../fingerprint/types'

export function buildNavigatorScript(
  nav: NavigatorFingerprint,
  browserType: 'chrome' | 'firefox' = 'chrome'
): string {
  const isMobile = !!nav.touchSupport || nav.platform === 'iPhone' || (nav.platform && nav.platform.includes('Android')) || (nav.platform && nav.platform.includes('arm'))
  const isFirefox = browserType === 'firefox' || (nav.userAgent && nav.userAgent.includes('Firefox')) || (nav.userAgent && nav.userAgent.includes('FxiOS'))
  const isIos = nav.platform === 'iPhone' || (nav.userAgent && nav.userAgent.includes('iPhone'))
  const isWin = nav.platform === 'Win32' || nav.platform === 'Win64' || (nav.userAgent && nav.userAgent.includes('Windows'))
  const isMac = !isWin && (nav.platform.includes('Mac') || (nav.userAgent && nav.userAgent.includes('Macintosh')))
  const isLinux = !isWin && !isMac && !isMobile && (nav.platform.includes('Linux') || (nav.userAgent && nav.userAgent.includes('Linux')))

  const uaChromeVerMatch = (nav.userAgent || '').match(/(?:Chrome|CriOS)\/(\d+(?:\.\d+)*)/i)
  const resolvedBrowserVer = (uaChromeVerMatch && uaChromeVerMatch[1]) || nav.browserVersion || '136.0.7103.92'
  const brandVersion = resolvedBrowserVer.split('.')[0] || '136'
  const fullChVersion = resolvedBrowserVer.split('.').length >= 4 && !resolvedBrowserVer.endsWith('.0.0.0')
    ? resolvedBrowserVer
    : (nav.browserVersion && nav.browserVersion.startsWith(`${brandVersion}.`) && !nav.browserVersion.endsWith('.0.0.0')
        ? nav.browserVersion
        : `${brandVersion}.0.0.0`)
  const rawDeviceMem = Number(nav.deviceMemory || 8)
  // Real Chromium strictly quantizes navigator.deviceMemory to [0.25, 0.5, 1, 2, 4, 8] (never > 8)
  const specDeviceMemory = rawDeviceMem >= 8 ? 8 : rawDeviceMem >= 4 ? 4 : rawDeviceMem >= 2 ? 2 : rawDeviceMem >= 1 ? 1 : 0.5
  const clientPlatform = isMobile
    ? (isIos ? 'iOS' : 'Android')
    : (isWin ? 'Windows' : isMac ? 'macOS' : 'Linux')

  // Extract accurate device model for mobile Client Hints
  const uaModelMatch = (nav.userAgent || '').match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\)/i)
  const resolvedModel = isMobile
    ? ((nav as any).deviceModelCode || (nav as any).deviceModel || (uaModelMatch && uaModelMatch[1] && uaModelMatch[1] !== 'K' ? uaModelMatch[1].trim() : '') || (isIos ? 'iPhone' : 'SM-S938B'))
    : ''

  // Extract accurate OS platformVersion for Client Hints
  const uaAndroidVerMatch = (nav.userAgent || '').match(/Android\s+(\d+(?:\.\d+)?)/i)
  const rawAndroidVer = (nav as any).androidVersion || (uaAndroidVerMatch ? uaAndroidVerMatch[1] : '')
  const uaIosVerMatch = (nav.userAgent || '').match(/iPhone OS\s+(\d+(?:_\d+)*)/i)
  const rawIosVer = (nav as any).iosVersion || (uaIosVerMatch ? uaIosVerMatch[1].replace(/_/g, '.') : '')
  const resolvedPlatformVersion = (() => {
    if (clientPlatform === 'Android') {
      if (rawAndroidVer) {
        const parts = String(rawAndroidVer).split('.')
        return `${parts[0]}.${parts[1] || '0'}.${parts[2] || '0'}`
      }
      return '15.0.0'
    }
    if (clientPlatform === 'Windows') {
      return (nav as any).osType === 'windows-10' ? '10.0.0' : '15.0.0'
    }
    if (clientPlatform === 'macOS') return '15.2.0'
    if (clientPlatform === 'iOS') {
      if (rawIosVer) {
        const parts = String(rawIosVer).split('.')
        return `${parts[0]}.${parts[1] || '0'}.${parts[2] || '0'}`
      }
      return '26.1.0'
    }
    return '6.8.0'
  })()

  const resolvedChArch = (clientPlatform === 'Android' || (nav.cpuArchitecture || '').toLowerCase().includes('arm') || (nav as any).osType === 'macos-arm')
    ? 'arm'
    : 'x86'

  const resolvedOscpu = isWin
    ? 'Windows NT 10.0; Win64; x64'
    : isMac
      ? 'Intel Mac OS X 10.15'
      : isMobile
        ? (isIos ? 'iPhone' : 'Linux armv8l')
        : 'Linux x86_64'

  return `
// ═══ Navigator Override & Environment Integrity ═══
(function() {
  'use strict';

  const cloak = typeof __cloakFunction === 'function' ? __cloakFunction : function(f) { return f; };
  const cloakGetter = typeof __cloakGetter === 'function' ? __cloakGetter : function(f) { return f; };

  // 1. Prototype Property Traps
  const protoOverrides = {
    platform: ${JSON.stringify(nav.platform || (isIos ? 'iPhone' : isWin ? 'Win32' : isMac ? 'MacIntel' : isMobile ? 'Linux armv8l' : 'Linux x86_64'))},
    vendor: ${JSON.stringify(nav.vendor || (isIos ? 'Apple Computer, Inc.' : isFirefox ? '' : 'Google Inc.'))},
    vendorSub: ${JSON.stringify(nav.vendorSub || '')},
    product: ${JSON.stringify(nav.product || 'Gecko')},
    productSub: ${JSON.stringify(nav.productSub || (isFirefox ? '20100101' : '20030107'))},
    appCodeName: 'Mozilla',
    appName: 'Netscape',
    appVersion: ${JSON.stringify(nav.appVersion || (isFirefox ? '5.0 (Windows)' : '5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'))},
    userAgent: ${JSON.stringify(nav.userAgent || '')},
    hardwareConcurrency: ${nav.hardwareConcurrency || 8},
    ${!isIos ? `deviceMemory: ${specDeviceMemory},` : ''}
    ${isFirefox ? `oscpu: ${JSON.stringify(resolvedOscpu)},` : ''}
    maxTouchPoints: ${nav.maxTouchPoints ?? (isMobile ? 5 : 0)},
    doNotTrack: ${JSON.stringify(nav.doNotTrack || null)},
    webdriver: false,
    cookieEnabled: true,
    pdfViewerEnabled: ${!isMobile && !isFirefox}
  };

  for (const [key, value] of Object.entries(protoOverrides)) {
    if (value === undefined) continue;
    try {
      const getter = cloakGetter(function() {
        return value;
      }, key);

      Object.defineProperty(Navigator.prototype, key, {
        get: getter,
        configurable: true,
        enumerable: true
      });
      if (typeof navigator !== 'undefined' && key in navigator) {
        try {
          Object.defineProperty(navigator, key, {
            get: getter,
            configurable: true,
            enumerable: true
          });
        } catch(e) {}
      }
    } catch(e) {}
  }

  // 2. Override navigator.languages (frozen array)
  const _languages = ${JSON.stringify(nav.languages || ['en-US', 'en'])};
  try {
    const langGetter = cloakGetter(function() { return _languages[0] || 'en-US'; }, 'language');
    const langsGetter = cloakGetter(function() { return Object.freeze([..._languages]); }, 'languages');

    Object.defineProperty(Navigator.prototype, 'languages', {
      get: langsGetter,
      configurable: true,
      enumerable: true
    });
    Object.defineProperty(Navigator.prototype, 'language', {
      get: langGetter,
      configurable: true,
      enumerable: true
    });
  } catch(e) {}

  ${(isFirefox || isIos) ? `
  // ── Firefox & iOS Safari Integrity: Ensure window.chrome & Client Hints are NOT Present ──
  try {
    if (typeof window !== 'undefined' && 'chrome' in window) {
      delete window.chrome;
    }
    if ('userAgentData' in Navigator.prototype) {
      delete Navigator.prototype.userAgentData;
    }
    if (typeof navigator !== 'undefined' && 'userAgentData' in navigator) {
      try { delete navigator.userAgentData; } catch(e) {}
    }
  } catch(e) {}
  ` : `
  // ── Chromium Integrity: Standard window.chrome Object ──
  try {
    if (typeof window !== 'undefined') {
      if (!window.chrome) {
        window.chrome = {};
      }

      // Chrome App Object (ONLY ON DESKTOP CHROME, NOT ON ANDROID CHROME)
      if (!${isMobile ? 'true' : 'false'}) {
        if (!window.chrome.app) {
          window.chrome.app = {
            isInstalled: false,
            InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
            RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
            getDetails: cloak(function() { return null; }, 'getDetails'),
            getIsInstalled: cloak(function() { return false; }, 'getIsInstalled'),
            runningState: cloak(function() { return 'cannot_run'; }, 'runningState')
          };
        }
      } else if (window.chrome && window.chrome.app) {
        try { delete window.chrome.app; } catch(e) {}
      }

      // Chrome Runtime Object
      if (!window.chrome.runtime) {
        window.chrome.runtime = {
          OnInstalledReason: { CHROME_UPDATE: 'chrome_update', INSTALL: 'install', SHARED_MODULE_UPDATE: 'shared_module_update', UPDATE: 'update' },
          OnRestartRequiredReason: { APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' },
          PlatformArch: { ARM: 'arm', ARM64: 'arm64', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
          PlatformNaclArch: { ARM: 'arm', MIPS: 'mips', MIPS64: 'mips64', X86_32: 'x86-32', X86_64: 'x86-64' },
          PlatformOs: { ANDROID: 'android', CROS: 'cros', LINUX: 'linux', MAC: 'mac', OPENBSD: 'openbsd', WIN: 'win' },
          RequestUpdateCheckStatus: { NO_UPDATE: 'no_update', THROTTLED: 'throttled', UPDATE_AVAILABLE: 'update_available' },
          connect: cloak(function() {
            return {
              disconnect: cloak(function() {}, 'disconnect'),
              onDisconnect: { addListener: cloak(function() {}, 'addListener') },
              onMessage: { addListener: cloak(function() {}, 'addListener') },
              postMessage: cloak(function() {}, 'postMessage')
            };
          }, 'connect'),
          sendMessage: cloak(function() {}, 'sendMessage'),
          id: undefined
        };
      }
    }
  } catch(e) {}

  ${isMobile ? `
  // ── Native Mobile Touch Capability Support ──
  try {
    if (typeof window !== 'undefined' && !('ontouchstart' in window)) {
      window.ontouchstart = null;
    }
  } catch(e) {}
  ` : ''}

  // ── Chromium Client Hints (navigator.userAgentData) ──
  ${(!isIos && !isFirefox) ? `
  try {
    const brandsList = [
      { brand: 'Chromium', version: ${JSON.stringify(brandVersion)} },
      { brand: 'Google Chrome', version: ${JSON.stringify(brandVersion)} },
      { brand: 'Not_A Brand', version: '24' }
    ];
    const fullVersionList = [
      { brand: 'Chromium', version: ${JSON.stringify(fullChVersion)} },
      { brand: 'Google Chrome', version: ${JSON.stringify(fullChVersion)} },
      { brand: 'Not_A Brand', version: '24.0.0.0' }
    ];

    const uaDataObj = {
      brands: Object.freeze(brandsList),
      mobile: ${isMobile ? 'true' : 'false'},
      platform: ${JSON.stringify(clientPlatform)},
      getHighEntropyValues: cloak(function(hints) {
        return Promise.resolve({
          brands: brandsList,
          mobile: ${isMobile ? 'true' : 'false'},
          platform: ${JSON.stringify(clientPlatform)},
          architecture: ${JSON.stringify(resolvedChArch)},
          bitness: '64',
          model: ${JSON.stringify(resolvedModel)},
          platformVersion: ${JSON.stringify(resolvedPlatformVersion)},
          fullVersionList: fullVersionList,
          uaFullVersion: ${JSON.stringify(fullChVersion)},
          wow64: false
        });
      }, 'getHighEntropyValues'),
      toJSON: cloak(function() {
        return {
          brands: brandsList,
          mobile: ${isMobile ? 'true' : 'false'},
          platform: ${JSON.stringify(clientPlatform)}
        };
      }, 'toJSON')
    };

    const uaDataGetter = cloakGetter(function() { return uaDataObj; }, 'userAgentData');
    Object.defineProperty(Navigator.prototype, 'userAgentData', {
      get: uaDataGetter,
      enumerable: true,
      configurable: true
    });
  } catch(e) {}
  ` : ''}

  // ── Desktop Chromium Plugins Emulation ──
  if (!${isMobile ? 'true' : 'false'} && typeof navigator !== 'undefined' && (!navigator.plugins || navigator.plugins.length === 0)) {
    try {
      const pluginDefs = [
        { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] },
        { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] },
        { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format', mimeTypes: [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }, { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }] }
      ];

      if (typeof PluginArray !== 'undefined' && typeof MimeTypeArray !== 'undefined') {
        const pluginsObj = Object.create(PluginArray.prototype);
        const mimeTypesObj = Object.create(MimeTypeArray.prototype);
        const rawPlugins = [];
        const rawMimes = [];

        pluginDefs.forEach(function(p) {
          const plugin = Object.create(Plugin.prototype);
          Object.defineProperties(plugin, {
            name: { value: p.name, enumerable: true },
            filename: { value: p.filename, enumerable: true },
            description: { value: p.description, enumerable: true },
            length: { value: p.mimeTypes.length, enumerable: true }
          });

          p.mimeTypes.forEach(function(m, mIdx) {
            const mime = Object.create(MimeType.prototype);
            Object.defineProperties(mime, {
              type: { value: m.type, enumerable: true },
              suffixes: { value: m.suffixes, enumerable: true },
              description: { value: m.description, enumerable: true },
              enabledPlugin: { value: plugin, enumerable: true }
            });
            plugin[mIdx] = mime;
            plugin[m.type] = mime;
            rawMimes.push(mime);
          });

          rawPlugins.push(plugin);
        });

        rawPlugins.forEach(function(pl, i) {
          pluginsObj[i] = pl;
          pluginsObj[pl.name] = pl;
        });

        rawMimes.forEach(function(m, i) {
          mimeTypesObj[i] = m;
          mimeTypesObj[m.type] = m;
        });

        Object.defineProperty(pluginsObj, 'length', { value: rawPlugins.length, enumerable: false });
        Object.defineProperty(pluginsObj, 'item', { value: cloak(function(i) { return this[i] || null; }, 'item') });
        Object.defineProperty(pluginsObj, 'namedItem', { value: cloak(function(name) { return this[name] || null; }, 'namedItem') });
        Object.defineProperty(pluginsObj, 'refresh', { value: cloak(function() {}, 'refresh') });

        Object.defineProperty(mimeTypesObj, 'length', { value: rawMimes.length, enumerable: false });
        Object.defineProperty(mimeTypesObj, 'item', { value: cloak(function(i) { return this[i] || null; }, 'item') });
        Object.defineProperty(mimeTypesObj, 'namedItem', { value: cloak(function(name) { return this[name] || null; }, 'namedItem') });

        Object.defineProperty(Navigator.prototype, 'plugins', {
          get: cloakGetter(function() { return pluginsObj; }, 'plugins'),
          enumerable: true,
          configurable: true
        });

        Object.defineProperty(Navigator.prototype, 'mimeTypes', {
          get: cloakGetter(function() { return mimeTypesObj; }, 'mimeTypes'),
          enumerable: true,
          configurable: true
        });
      }
    } catch(e) {}
  }
  `}
})();`
}
