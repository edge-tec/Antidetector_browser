// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Master Profile Model & Canonical Resolver
// Single authoritative source of truth for resolved browser profiles.
// Unifies Chromium & Firefox profiles across all supported OS & device targets.
// ──────────────────────────────────────────────────────────────────

import crypto from 'crypto'
import {
  OSType,
  OSFamily,
  getOSFamily,
  Fingerprint,
  createDefaultFingerprint,
  NavigatorFingerprint,
  ScreenFingerprint,
  WebGLFingerprint,
  FontsFingerprint,
  MediaDevicesFingerprint,
  BatteryFingerprint,
  NetworkInfoFingerprint
} from './types'
import {
  DeviceTemplate,
  getDeviceTemplateById,
  getDefaultDeviceTemplate
} from './device-templates'
import {
  getEngineForBrowser,
  buildConsistentUA,
  getNavigatorVendor,
  getNavigatorPlatform,
  buildAppVersion,
  validateBrowserCompat
} from './browser-compat-matrix'
import { getDeviceById, ANDROID_DEVICES, AndroidDeviceSpec } from './android-devices'
import { getIosDeviceById, IOS_DEVICES, IosDeviceSpec } from './ios-devices'
import { SeededRandom } from './generator'
import fontListsData from './datasets/font-lists.json'

export interface MasterProfileInput {
  profileId?: string
  name?: string
  osType: OSType
  osVersion?: string
  browserType: 'chrome' | 'firefox'
  browserVersion: string
  deviceTemplateId?: string
  deviceModelId?: string
  processorGen?: string
  seed?: string
  existingFingerprint?: Partial<Fingerprint>
  proxy?: {
    type?: string
    host?: string
    port?: number
    username?: string
    password?: string
  } | null
  customOverrides?: {
    osVersion?: string
    processorGen?: string
    language?: string
    languages?: string[]
    timezone?: string
    latitude?: number
    longitude?: number
    accuracy?: number
    webrtcMode?: string
  }
}

export interface MasterResolvedProfile {
  profileId: string
  name: string
  operatingSystem: OSType
  osFamily: OSFamily
  browserType: 'chrome' | 'firefox'
  browserEngine: 'blink' | 'gecko' | 'webkit'
  browserVersion: string
  majorBrowserVersion: string
  deviceTemplateId: string
  deviceModel: string
  deviceManufacturer: string
  platform: string
  vendor: string
  userAgent: string
  appVersion: string
  oscpu: string
  screenWidth: number
  screenHeight: number
  availScreenWidth: number
  availScreenHeight: number
  viewportWidth: number
  viewportHeight: number
  devicePixelRatio: number
  touchSupport: boolean
  maxTouchPoints: number
  hardwareConcurrency: number
  deviceMemory: number
  gpuVendor: string
  gpuRenderer: string
  unmaskedVendor: string
  unmaskedRenderer: string
  language: string
  languages: string[]
  timezone: string
  geolocation: {
    latitude: number
    longitude: number
    accuracy: number
  }
  webrtcMode: string
  proxyConfig: {
    enabled: boolean
    type: string
    host: string
    port: number
    hasAuth: boolean
  }
  fingerprint: Fingerprint
  resolvedAt: string
}

/**
 * Resolves an authoritative, completely coherent MasterResolvedProfile
 * without any cross-engine or cross-OS token pollution.
 */
export function resolveMasterProfile(input: MasterProfileInput): MasterResolvedProfile {
  const osType = input.osType || 'macos-arm'
  const osFamily = getOSFamily(osType)
  const isMobile = osFamily === 'android' || osFamily === 'ios'
  const isIos = osFamily === 'ios'
  const isAndroid = osFamily === 'android'
  const isMac = osFamily === 'macos'
  const isWindows = osFamily === 'windows'
  const isLinux = osFamily === 'linux'

  const browserType: 'chrome' | 'firefox' = input.browserType === 'firefox' ? 'firefox' : 'chrome'
  const defaultVer = browserType === 'firefox' ? '135.0' : '136.0.7103.92'
  let rawVersion = (input.browserVersion && input.browserVersion.trim()) || defaultVer
  if (browserType === 'firefox' && (rawVersion.split('.').length > 2 || rawVersion.includes('6613') || rawVersion.includes('7103') || rawVersion.includes('Chrome'))) {
    rawVersion = '135.0'
  }
  if (browserType === 'chrome' && rawVersion.split('.').length <= 2) {
    rawVersion = '136.0.7103.92'
  }
  const match = rawVersion.match(/\d+(\.\d+)*/)
  const browserVersion = match ? match[0] : defaultVer
  const majorBrowserVersion = browserVersion.split('.')[0] || (browserType === 'firefox' ? '135' : '136')
  const engine = getEngineForBrowser(osType, browserType)

  const seed = input.seed || (input.existingFingerprint as any)?.seed || crypto.randomBytes(16).toString('hex')
  const rng = new SeededRandom(seed)

  // 1. Resolve Device Template & Model
  let template: DeviceTemplate | null = null
  let iosDev: IosDeviceSpec | null = null
  let androidDev: AndroidDeviceSpec | null = null

  if (input.deviceTemplateId) {
    template = getDeviceTemplateById(input.deviceTemplateId)
  }

  if (isIos) {
    iosDev = (input.deviceModelId ? getIosDeviceById(input.deviceModelId) : null) || IOS_DEVICES[0]
  } else if (isAndroid) {
    androidDev = (input.deviceModelId ? getDeviceById(input.deviceModelId) : null) || ANDROID_DEVICES[0]
  }

  if (!template) {
    template = getDefaultDeviceTemplate(osType)
  }

  const deviceModel = isIos
    ? (iosDev?.modelName || 'iPhone 15 Pro')
    : isAndroid
    ? (androidDev?.modelName || 'Samsung Galaxy S24 Ultra')
    : (template?.model || (isMac ? 'MacBook Pro (Apple Silicon)' : isWindows ? 'Custom Desktop PC' : 'Linux Workstation'))

  const deviceManufacturer = isIos
    ? 'Apple'
    : isAndroid
    ? (androidDev?.brand || 'Samsung')
    : (template?.manufacturer || (isMac ? 'Apple' : isWindows ? 'Microsoft' : 'Generic'))

  // 2. Resolve Platform & OSCPU
  const platform = isIos ? 'iPhone' : isAndroid ? 'Linux armv8l' : isWindows ? 'Win32' : isLinux ? 'Linux x86_64' : 'MacIntel'
  const oscpu = isWindows
    ? 'Windows NT 10.0; Win64; x64'
    : isMac
    ? 'Intel Mac OS X 10.15'
    : isLinux
    ? 'Linux x86_64'
    : isIos
    ? `CPU iPhone OS ${(input.osVersion || input.customOverrides?.osVersion || iosDev?.iosVersion || '26.0').replace(/\./g, '_')} like Mac OS X`
    : 'Linux armv8l'

  // 3. Resolve User-Agent Strictly Without Contradicting Tokens
  const resolvedOsVersion = input.osVersion || input.customOverrides?.osVersion || (isIos ? (iosDev?.iosVersion || '26.1') : isAndroid ? (androidDev?.androidVersion || '15') : undefined)

  const userAgent = buildConsistentUA({
    osType,
    browserType,
    browserVersion,
    deviceModel: isIos ? (iosDev?.id || 'iphone-17-pro-max') : isAndroid ? (androidDev?.modelCode || 'SM-S938B') : undefined,
    osVersion: resolvedOsVersion
  })

  const appVersion = buildAppVersion(userAgent)
  const vendor = isIos ? 'Apple Computer, Inc.' : browserType === 'firefox' ? '' : 'Google Inc.'

  // 4. Resolve Hardware (CPU / RAM) — Always prioritize explicit device model/template specs
  const proc = input.processorGen || input.customOverrides?.processorGen || ''
  let hardwareConcurrency = isIos && iosDev
    ? iosDev.cores
    : isAndroid && androidDev
    ? androidDev.cores
    : template
    ? template.cpuThreads
    : (input.existingFingerprint?.navigator?.hardwareConcurrency || (isIos ? 6 : isAndroid ? 8 : isMac ? 10 : 8))

  let deviceMemory = isIos && iosDev
    ? iosDev.memory
    : isAndroid && androidDev
    ? androidDev.memory
    : template
    ? template.memoryGB
    : (input.existingFingerprint?.navigator?.deviceMemory || (isIos ? 8 : isAndroid ? 12 : 16))

  // 5. Resolve Display & Screen Metrics — Prioritize selected device/template over stale dimensions
  const screenWidth = isIos && iosDev
    ? iosDev.screenWidth
    : isAndroid && androidDev
    ? androidDev.screenWidth
    : template
    ? template.screenWidth
    : (input.existingFingerprint?.screen?.width || (isIos ? 440 : isAndroid ? 412 : isMac ? 1512 : 1920))

  const screenHeight = isIos && iosDev
    ? iosDev.screenHeight
    : isAndroid && androidDev
    ? androidDev.screenHeight
    : template
    ? template.screenHeight
    : (input.existingFingerprint?.screen?.height || (isIos ? 956 : isAndroid ? 919 : isMac ? 982 : 1080))

  const taskbarHeight = isMobile ? 0 : (isMac ? 25 : isLinux ? 27 : 40)
  const availScreenWidth = screenWidth
  const availScreenHeight = isMobile ? screenHeight : Math.max(600, screenHeight - taskbarHeight)
  const viewportWidth = screenWidth
  const viewportHeight = isMobile ? Math.floor(screenHeight * 0.9) : availScreenHeight
  const devicePixelRatio = isIos ? (iosDev?.dpr || 3) : isAndroid ? (androidDev?.dpr || 3) : isMac ? 2 : (template?.devicePixelRatio || 1)
  const touchSupport = isMobile
  const maxTouchPoints = isMobile ? 5 : 0

  // 6. Resolve WebGL & GPU
  let gpuVendor = isWindows ? 'NVIDIA' : isMac ? 'Apple' : isLinux ? 'Intel' : isIos ? 'Apple Inc.' : (androidDev?.gpuVendor || 'ARM')
  let gpuRenderer = isWindows
    ? 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    : isMac
    ? (osType === 'macos-arm' ? 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)' : 'ANGLE (Intel, Intel(R) Iris(TM) Plus Graphics 655, OpenGL 4.1)')
    : isIos
    ? (iosDev?.gpuRenderer || 'Apple GPU')
    : isAndroid
    ? (androidDev?.gpuRenderer || 'Mali-G720 Immortalis')
    : 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)'

  let unmaskedVendor = isWindows
    ? 'Google Inc. (NVIDIA)'
    : isMac
    ? (osType === 'macos-arm' ? 'Google Inc. (Apple)' : 'Google Inc. (Intel)')
    : isIos
    ? 'Apple Inc.'
    : isAndroid
    ? (androidDev?.gpuVendor || 'ARM')
    : 'Google Inc. (Intel)'

  if (proc) {
    const PROC_HARDWARE_MAP: Record<string, { cores: number; mem: number; gpuVendor: string; unmaskedVendor: string; gpuRenderer: string }> = {
      // Apple Silicon
      'M4 Max':   { cores: 16, mem: 48, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)' },
      'M4 Pro':   { cores: 14, mem: 24, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)' },
      'M4':       { cores: 10, mem: 16, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)' },
      'M3 Max':   { cores: 16, mem: 48, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)' },
      'M3 Pro':   { cores: 12, mem: 18, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)' },
      'M3':       { cores: 8,  mem: 16, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)' },
      'M2 Ultra': { cores: 24, mem: 64, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Ultra, Unspecified Version)' },
      'M2 Max':   { cores: 12, mem: 32, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Max, Unspecified Version)' },
      'M2 Pro':   { cores: 12, mem: 16, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)' },
      'M2':       { cores: 8,  mem: 8,  gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)' },
      'M1 Max':   { cores: 10, mem: 32, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Max, Unspecified Version)' },
      'M1 Pro':   { cores: 10, mem: 16, gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)' },
      'M1':       { cores: 8,  mem: 8,  gpuVendor: 'Apple', unmaskedVendor: 'Google Inc. (Apple)', gpuRenderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)' },
      // macOS Intel
      'Intel Core i9-9980HK':  { cores: 16, mem: 32, gpuVendor: 'AMD',   unmaskedVendor: 'Google Inc. (ATI Technologies Inc.)', gpuRenderer: 'ANGLE (ATI Technologies Inc., AMD Radeon Pro 5500M OpenGL Engine, OpenGL 4.1)' },
      'Intel Core i9-9880H':   { cores: 16, mem: 16, gpuVendor: 'AMD',   unmaskedVendor: 'Google Inc. (ATI Technologies Inc.)', gpuRenderer: 'ANGLE (ATI Technologies Inc., AMD Radeon Pro 560X OpenGL Engine, OpenGL 4.1)' },
      'Intel Core i7-10700K':  { cores: 16, mem: 32, gpuVendor: 'AMD',   unmaskedVendor: 'Google Inc. (ATI Technologies Inc.)', gpuRenderer: 'ANGLE (ATI Technologies Inc., AMD Radeon Pro 5500 XT OpenGL Engine, OpenGL 4.1)' },
      'Intel Core i7-8750H':   { cores: 12, mem: 16, gpuVendor: 'AMD',   unmaskedVendor: 'Google Inc. (ATI Technologies Inc.)', gpuRenderer: 'ANGLE (ATI Technologies Inc., AMD Radeon Pro 560X OpenGL Engine, OpenGL 4.1)' },
      'Intel Core i5-1038NG7': { cores: 8,  mem: 16, gpuVendor: 'Intel', unmaskedVendor: 'Google Inc. (Intel)',                 gpuRenderer: 'ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics OpenGL Engine, OpenGL 4.1)' },
      'Intel Xeon W-3275M':    { cores: 56, mem: 96, gpuVendor: 'AMD',   unmaskedVendor: 'Google Inc. (ATI Technologies Inc.)', gpuRenderer: 'ANGLE (ATI Technologies Inc., AMD Radeon Pro Vega II Duo OpenGL Engine, OpenGL 4.1)' },
      // Windows x64
      'Intel Core i9-14900K':  { cores: 32, mem: 64, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'Intel Core i9-13900K':  { cores: 32, mem: 64, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: isLinux ? 'ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4080/PCIe/SSE2, OpenGL 4.6)' : 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'Intel Core i7-13700K':  { cores: 24, mem: 32, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'Intel Core i7-12700K':  { cores: 20, mem: 32, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'Intel Core i5-13400':   { cores: 16, mem: 16, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'Intel Core i5-11400':   { cores: 12, mem: 16, gpuVendor: 'Intel',  unmaskedVendor: 'Google Inc. (Intel)',  gpuRenderer: 'ANGLE (Intel, Intel(R) UHD Graphics 730 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'AMD Ryzen 9 7950X':     { cores: 32, mem: 64, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'AMD Ryzen 7 7800X3D':   { cores: 16, mem: 32, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Ti Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'AMD Ryzen 7 5800X':     { cores: 16, mem: 32, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA)', gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      'AMD Ryzen 5 7600X':     { cores: 12, mem: 16, gpuVendor: 'AMD',    unmaskedVendor: 'Google Inc. (AMD)',    gpuRenderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      // Linux x86_64
      'Intel Core i7-1365U':   { cores: 12, mem: 16, gpuVendor: 'Intel',  unmaskedVendor: 'Google Inc. (Intel)',              gpuRenderer: 'ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (RPL-P), OpenGL 4.6)' },
      'Intel Core i5-10400':   { cores: 12, mem: 16, gpuVendor: 'Intel',  unmaskedVendor: 'Google Inc. (Intel)',              gpuRenderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)' },
      'AMD Ryzen 9 5950X':     { cores: 32, mem: 64, gpuVendor: 'NVIDIA', unmaskedVendor: 'Google Inc. (NVIDIA Corporation)', gpuRenderer: 'ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1080/PCIe/SSE2, OpenGL 4.6)' },
      'AMD Ryzen 9 7900X':     { cores: 24, mem: 32, gpuVendor: 'AMD',    unmaskedVendor: 'Google Inc. (AMD)',                gpuRenderer: 'ANGLE (AMD, AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 15.0.7), OpenGL 4.6)' }
    }
    const exactMatch = PROC_HARDWARE_MAP[proc]
    if (exactMatch) {
      hardwareConcurrency = exactMatch.cores
      deviceMemory = exactMatch.mem
      gpuVendor = exactMatch.gpuVendor
      unmaskedVendor = exactMatch.unmaskedVendor
      gpuRenderer = exactMatch.gpuRenderer
    }
  }

  let unmaskedRenderer = gpuRenderer

  if (template?.webglProfile && !proc) {
    unmaskedVendor = template.webglProfile.unmaskedVendor || unmaskedVendor
    unmaskedRenderer = template.webglProfile.unmaskedRenderer || unmaskedRenderer
    gpuVendor = template.gpuVendor || gpuVendor
    gpuRenderer = template.gpuModel || gpuRenderer
  }

  // 7. Resolve Locale, Timezone, Geolocation
  const language = input.customOverrides?.language || 'en-US'
  const languages = input.customOverrides?.languages && input.customOverrides.languages.length > 0
    ? input.customOverrides.languages
    : ['en-US', 'en']
  const timezone = input.customOverrides?.timezone || 'America/New_York'
  const geolocation = {
    latitude: input.customOverrides?.latitude ?? 40.7128,
    longitude: input.customOverrides?.longitude ?? -74.006,
    accuracy: input.customOverrides?.accuracy ?? 50
  }
  const webrtcMode = input.customOverrides?.webrtcMode || 'real'

  // 8. Resolve Proxy Info
  const proxyConfig = {
    enabled: !!(input.proxy && input.proxy.host && input.proxy.type !== 'direct'),
    type: input.proxy?.type || 'direct',
    host: input.proxy?.host || '',
    port: input.proxy?.port || 0,
    hasAuth: !!(input.proxy?.username && input.proxy?.password)
  }

  // 9. Build Coherent Master Fingerprint
  const fontList = (fontListsData as any)[osFamily] || (fontListsData as any)['windows'] || ['Segoe UI', 'Arial', 'Tahoma']

  const fingerprint: Fingerprint = {
    version: 3,
    generatedAt: new Date().toISOString(),
    seed,
    osType,
    browser: {
      name: browserType === 'firefox' ? 'Firefox' : 'Chrome',
      type: browserType,
      version: browserVersion,
      saveHistory: true,
      clearHistoryOnDelete: true,
      savePasswords: false,
      googleServicesEnabled: false,
      safeBrowsing: false,
      spellCheck: true,
      backgroundServices: false,
      systemExtensionsEnabled: false,
      startUrlMode: 'new-tab',
      startUrls: [],
      customLaunchArgs: [],
      dnsMode: 'system',
      primaryDns: '',
      secondaryDns: ''
    },
    navigator: {
      userAgent,
      browserVersion,
      chromiumVersion: browserType === 'firefox' ? majorBrowserVersion : majorBrowserVersion,
      platform,
      vendor,
      vendorSub: '',
      product: 'Gecko',
      productSub: browserType === 'firefox' ? '20100101' : '20030107',
      appCodeName: 'Mozilla',
      appName: 'Netscape',
      appVersion,
      hardwareConcurrency,
      deviceMemory,
      cpuArchitecture: isIos || isAndroid || osType === 'macos-arm' ? 'arm64' : 'x86_64',
      platformArchitecture: isIos || isAndroid || osType === 'macos-arm' ? 'arm64' : 'x86_64',
      maxTouchPoints,
      touchSupport,
      pdfViewerEnabled: !isMobile && browserType === 'chrome',
      webdriver: false,
      doNotTrack: null,
      cookieEnabled: true,
      javaEnabled: false,
      localStorageEnabled: true,
      sessionStorageEnabled: true,
      indexedDBEnabled: true,
      webSQLEnabled: false,
      ...(isIos ? { deviceBrand: 'Apple', deviceModel, deviceModelCode: iosDev?.id } : {}),
      ...(isAndroid ? { deviceBrand: androidDev?.brand, deviceModel, deviceModelCode: androidDev?.modelCode } : {})
    },
    screen: {
      width: screenWidth,
      height: screenHeight,
      availWidth: availScreenWidth,
      availHeight: availScreenHeight,
      colorDepth: isIos ? 32 : 24,
      pixelDepth: isIos ? 32 : 24,
      devicePixelRatio,
      orientation: isMobile ? 'portrait-primary' : 'landscape-primary',
      orientationAngle: 0,
      viewportWidth,
      viewportHeight,
      outerWidth: screenWidth,
      outerHeight: screenHeight,
      screenX: 0,
      screenY: 0,
      isMultiMonitor: false,
      isPrimaryDisplay: true
    },
    webgl: {
      enabled: true,
      version: 'WebGL 2.0',
      vendor: isIos ? 'Apple Inc.' : isAndroid ? 'WebKit' : 'WebKit',
      renderer: isIos ? (iosDev?.gpuRenderer || 'Apple GPU') : 'WebKit WebGL',
      unmaskedVendor,
      unmaskedRenderer,
      maxTextureSize: 16384,
      maxViewportDims: [16384, 16384],
      maxRenderbufferSize: 16384,
      shadingLanguageVersion: `WebGL GLSL ES 3.00 (${browserType === 'firefox' ? 'OpenGL ES GLSL ES 3.0 Firefox' : 'OpenGL ES GLSL ES 3.0 Chromium'})`,
      extensions: [],
      antialiasing: true,
      gpuVendor,
      gpuRenderer,
      driverInfo: ''
    },
    locale: {
      language,
      languages,
      country: 'US',
      region: '',
      currency: 'USD',
      numberFormat: 'en-US',
      dateFormat: 'M/d/yyyy',
      firstDayOfWeek: 0,
      measurementSystem: 'imperial',
      hourCycle: '12h'
    },
    timezone: {
      mode: 'auto',
      timezone,
      utcOffset: -300,
      hasDST: true,
      dstOffset: 60
    },
    geolocation: {
      mode: 'ask',
      latitude: geolocation.latitude,
      longitude: geolocation.longitude,
      accuracy: geolocation.accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      permissionState: 'prompt'
    },
    webrtc: {
      mode: webrtcMode as any,
      ipPolicy: webrtcMode === 'disabled' ? 'disable_non_proxied_udp' : 'default_public_interface_only',
      localIP: '',
      publicIP: ''
    },
    canvas: {
      mode: 'noise',
      noiseSeed: rng.int(100000, 999999)
    },
    audio: {
      mode: 'noise',
      noiseSeed: rng.int(100000, 999999),
      sampleRate: 44100,
      channelCount: 2,
      maxChannelCount: 2,
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCountMode: 'max',
      channelInterpretation: 'speakers'
    },
    clientRects: {
      mode: 'noise',
      noiseSeed: rng.int(100000, 999999)
    },
    fonts: {
      enableMasking: true,
      mode: 'automatic',
      fontList: [...fontList]
    },
    mediaDevices: {
      videoInputs: isMobile ? 2 : 1,
      audioInputs: 1,
      audioOutputs: isMobile ? 1 : 2,
      cameraLabels: isMobile ? ['camera2 0, facing back', 'camera2 1, facing front'] : ['Integrated HD Camera'],
      microphoneLabels: ['Default Microphone'],
      speakerLabels: ['Default Speaker'],
      deviceIds: [rng.hex(64), rng.hex(64), rng.hex(64)]
    },
    battery: {
      enabled: isMobile || isMac,
      charging: true,
      level: 0.92,
      chargingTime: 0,
      dischargingTime: Infinity
    },
    networkInfo: {
      effectiveType: '4g',
      downlink: isMobile ? 15 : 100,
      rtt: isMobile ? 50 : 20,
      saveData: false,
      type: isMobile ? 'cellular' : 'wifi'
    },
    permissions: {
      camera: 'prompt',
      microphone: 'prompt',
      geolocation: 'prompt',
      notifications: 'prompt',
      clipboard: 'prompt',
      midi: 'prompt',
      sensors: 'prompt',
      usb: 'prompt',
      bluetooth: 'prompt',
      backgroundSync: 'prompt',
      persistentStorage: 'prompt'
    }
  }

  return {
    profileId: input.profileId || `prof-${Date.now()}`,
    name: input.name || 'Default Profile',
    operatingSystem: osType,
    osFamily,
    browserType,
    browserEngine: engine,
    browserVersion,
    majorBrowserVersion,
    deviceTemplateId: template.deviceId,
    deviceModel,
    deviceManufacturer,
    platform,
    vendor,
    userAgent,
    appVersion,
    oscpu,
    screenWidth,
    screenHeight,
    availScreenWidth,
    availScreenHeight,
    viewportWidth,
    viewportHeight,
    devicePixelRatio,
    touchSupport,
    maxTouchPoints,
    hardwareConcurrency,
    deviceMemory,
    gpuVendor,
    gpuRenderer,
    unmaskedVendor,
    unmaskedRenderer,
    language,
    languages,
    timezone,
    geolocation,
    webrtcMode,
    proxyConfig,
    fingerprint,
    resolvedAt: new Date().toISOString()
  }
}
