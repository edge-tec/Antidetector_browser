// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Ultra-Pro Suite IPC Handlers
// Exposes: Cookie Robot, 2FA TOTP Account Vault, Stealth Score Audit,
// and Synchronizer Humanize (Delay & Click Jitter) Controls.
// ──────────────────────────────────────────────────────────────────

import { ipcMain, dialog } from 'electron'
import {
  listVaultAccounts,
  upsertVaultAccount,
  revealVaultPassword,
  deleteVaultAccount,
  generateTotpCode,
  autoFillVaultAccount,
  type VaultAccountInput
} from '../security/totp.service'
import {
  COOKIE_ROBOT_PRESETS,
  getCookieRobotRuns,
  runCookieRobot,
  runBatchCookieRobot,
  type CookieRobotOptions,
  type BatchCookieRobotOptions
} from '../automation/cookie-robot.service'
import { auditProfileStealthScore } from '../browser/stealth-score.service'
import { windowSynchronizer, type SyncHumanizeConfig } from '../browser/window-synchronizer'
import { parseBulkProxies, importBulkProxies, checkIpFraudScore } from '../network/proxy-bulk-fraud.service'
import { ProxyRotationManager } from '../network/proxy-rotation'
import { humanTypeIntoProfile, type HumanTypeOptions } from '../browser/human-typing.service'
import { exportProfileBundle, importProfileBundle } from '../storage/profile-transfer.service'
import { getOrCreateApiToken } from '../security/api-auth'
import { buildCamoufoxEnvConfig } from '../browser/multi-kernel-manager'
import { ProfileRepository } from '../database/repositories/profile.repo'

export function registerUltraProHandlers(): void {
  // ── 2FA (TOTP) & Account Vault ──
  ipcMain.handle('ultrapro:vault:list', (_e, profileId?: string) => {
    try {
      return { success: true, accounts: listVaultAccounts(profileId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:vault:upsert', (_e, input: VaultAccountInput) => {
    try {
      return { success: true, account: upsertVaultAccount(input) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:vault:reveal', (_e, accountId: string) => {
    try {
      return { success: true, ...revealVaultPassword(accountId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:vault:delete', (_e, accountId: string) => {
    try {
      return { success: true, deleted: deleteVaultAccount(accountId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:vault:totp', (_e, secret: string) => {
    try {
      return { success: true, ...generateTotpCode(secret) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:vault:autofill', async (_e, accountId: string) => {
    try {
      const res = await autoFillVaultAccount(accountId)
      return { success: true, ...res }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Cookie Robot (Profile Warm-Up) ──
  ipcMain.handle('ultrapro:cookie-robot:presets', () => {
    return { success: true, presets: COOKIE_ROBOT_PRESETS }
  })

  ipcMain.handle('ultrapro:cookie-robot:runs', (_e, profileId?: string) => {
    try {
      return { success: true, runs: getCookieRobotRuns(profileId) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:cookie-robot:run', async (_e, options: CookieRobotOptions) => {
    try {
      const run = await runCookieRobot(options)
      return { success: true, run }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:cookie-robot:run-batch', async (_e, options: BatchCookieRobotOptions) => {
    try {
      const summary = await runBatchCookieRobot(options)
      return { success: true, ...summary }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Built-in Fingerprint Stealth Score Audit ──
  ipcMain.handle('ultrapro:stealth:audit', (_e, profileId: string) => {
    try {
      const report = auditProfileStealthScore(profileId)
      return { success: true, report }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Window Synchronizer Humanize Controls ──
  ipcMain.handle('ultrapro:sync:humanize', (_e, cfg: Partial<SyncHumanizeConfig>) => {
    try {
      return { success: true, humanize: windowSynchronizer.setHumanizeConfig(cfg) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Bulk Proxy Importer & Live IP Fraud Score ──
  ipcMain.handle('ultrapro:proxy:parse-bulk', (_e, rawText: string, defaultType?: any) => {
    try {
      return { success: true, ...parseBulkProxies(rawText, defaultType) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:proxy:import-bulk', (_e, rawText: string, defaultType?: any) => {
    try {
      return { success: true, ...importBulkProxies(rawText, defaultType) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:proxy:fraud-score', async (_e, ipOrHost: string) => {
    try {
      const report = await checkIpFraudScore(ipOrHost)
      return { success: true, report }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Camoufox C++ Native Kernel Config Preview ──
  ipcMain.handle('ultrapro:camoufox:config', (_e, profileId: string) => {
    try {
      const profile = ProfileRepository.findById(profileId)
      if (!profile) throw new Error('Profile not found')
      return { success: true, env: buildCamoufoxEnvConfig(profile) }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Humanized Smart Paste ("Paste as Human Typing") ──
  ipcMain.handle('ultrapro:human-type', async (_e, options: HumanTypeOptions) => {
    try {
      const result = await humanTypeIntoProfile(options)
      return { success: true, result }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── 1-Click Encrypted Profile Transfer Bundle (.apbundle) ──
  ipcMain.handle('ultrapro:transfer:export', async (_e, opts: { profileId: string; passphrase: string; includeProxy?: boolean; includeVault?: boolean }) => {
    try {
      const profile = ProfileRepository.findById(opts.profileId)
      const safeSlug = (profile?.name || 'profile').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40)
      const saveRes = await dialog.showSaveDialog({
        title: 'Export Encrypted Profile Transfer Bundle',
        defaultPath: `${safeSlug}.apbundle`,
        filters: [{ name: 'AntiProfiles Transfer Bundle', extensions: ['apbundle'] }]
      })
      if (saveRes.canceled || !saveRes.filePath) {
        return { success: false, canceled: true }
      }
      const res = exportProfileBundle({
        profileId: opts.profileId,
        passphrase: opts.passphrase,
        outputPath: saveRes.filePath,
        includeProxy: opts.includeProxy !== false,
        includeVault: opts.includeVault !== false
      })
      return { success: true, ...res }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:transfer:import', async (_e, opts: { passphrase: string; newName?: string }) => {
    try {
      const openRes = await dialog.showOpenDialog({
        title: 'Import Encrypted Profile Transfer Bundle',
        properties: ['openFile'],
        filters: [{ name: 'AntiProfiles Transfer Bundle', extensions: ['apbundle'] }]
      })
      if (openRes.canceled || !openRes.filePaths[0]) {
        return { success: false, canceled: true }
      }
      const res = importProfileBundle({
        filePath: openRes.filePaths[0],
        passphrase: opts.passphrase,
        newName: opts.newName
      })
      return { success: true, ...res }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── Mobile Proxy 1-Click Rotation & Auto-Rotate Config ──
  ipcMain.handle('ultrapro:proxy:configure-rotation', (_e, proxyId: string, config: { rotationUrl?: string; autoRotateOnLaunch?: boolean }) => {
    try {
      const updated = ProxyRotationManager.configureProxyEnterprise(proxyId, config)
      return { success: updated }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('ultrapro:proxy:rotate', async (_e, proxyId: string) => {
    try {
      const result = await ProxyRotationManager.rotateProxy(proxyId)
      return { success: result.success, result, error: result.success ? undefined : result.message }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── 1-Click Automation SDK Snippets (Playwright / Puppeteer / Selenium) ──
  ipcMain.handle('ultrapro:sdk:snippets', (_e, profileId: string) => {
    try {
      const token = getOrCreateApiToken()
      const apiBase = 'http://127.0.0.1:37100/api/v1'
      const pid = profileId || 'YOUR_PROFILE_ID'
      return {
        success: true,
        apiBase,
        token,
        snippets: {
          playwright: `// Playwright (Node.js) — Connect to AntiProfiles Stealth Session
import { chromium } from 'playwright';

const res = await fetch('${apiBase}/profiles/${pid}/start', {
  method: 'POST',
  headers: { Authorization: 'Bearer ${token}' }
});
const { wsEndpoint } = await res.json();
const browser = await chromium.connectOverCDP(wsEndpoint);
const page = browser.contexts()[0].pages()[0];
await page.goto('https://browserleaks.com/canvas');`,
          puppeteer: `// Puppeteer (Node.js) — Connect to AntiProfiles Stealth Session
import puppeteer from 'puppeteer-core';

const res = await fetch('${apiBase}/profiles/${pid}/start', {
  method: 'POST',
  headers: { Authorization: 'Bearer ${token}' }
});
const { wsEndpoint } = await res.json();
const browser = await puppeteer.connect({ browserWSEndpoint: wsEndpoint, defaultViewport: null });
const [page] = await browser.pages();
await page.goto('https://pixelscan.net');`,
          selenium: `# Selenium (Python) — Connect to AntiProfiles via CDP Debugger
import requests
from selenium import webdriver
from selenium.webdriver.chrome.options import Options

resp = requests.post(
    "${apiBase}/profiles/${pid}/start",
    headers={"Authorization": "Bearer ${token}"}
).json()
ws = resp["wsEndpoint"]  # ws://127.0.0.1:<port>/devtools/browser/...
debug_addr = ws.split("://")[1].split("/")[0]

opts = Options()
opts.add_experimental_option("debuggerAddress", debug_addr)
driver = webdriver.Chrome(options=opts)
driver.get("https://pixelscan.net")`
        }
      }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })
}
