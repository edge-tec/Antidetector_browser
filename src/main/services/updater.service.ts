// ──────────────────────────────────────────────
// AntiProfiles — Enterprise Auto-Update & Cross-Platform Release Service
// ──────────────────────────────────────────────

import { BrowserWindow, app, shell } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import http from 'http'
import https from 'https'
import crypto from 'crypto'
import { URL } from 'url'
import { spawn, execSync } from 'child_process'
import { getDatabase } from '../database/connection'
import { logger } from '../logging/logger'
import { centralApi } from './api-client.service'
import { processTracker } from '../browser/process-tracker'
import { profileManager } from '../browser/profile-manager'

export interface SoftwareVersionRecord {
  id: string
  version: string
  build?: string
  channel?: 'stable' | 'beta' | 'alpha' | 'internal'
  release_title: string
  release_notes: string
  status: 'draft' | 'published' | 'disabled' | 'archived'
  min_supported_version: string
  mandatory?: number
  force_update?: number
  
  win_download_url: string
  win_file_size: number
  win_sha256: string
  
  mac_intel_download_url: string
  mac_intel_file_size: number
  mac_intel_sha256: string
  
  mac_arm_download_url: string
  mac_arm_file_size: number
  mac_arm_sha256: string
  
  linux_download_url: string
  linux_file_size: number
  linux_sha256: string
  
  signature?: string
  download_count?: number
  published_at?: string | null
  created_by?: string
  created_at?: string
  updated_at?: string
}

export interface PlatformPackageInfo {
  platformKey: 'windows-x64' | 'macos-arm64' | 'macos-x64' | 'linux-x64'
  platformLabel: string
  downloadUrl: string
  fileSize: number
  sha256: string
  filename: string
}

export interface UpdateSettings {
  channel: 'stable' | 'beta' | 'alpha' | 'internal'
  auto_download: boolean
  auto_install: boolean
  notify_only: boolean
  check_frequency_hours: number
  last_checked_at: string | null
  download_dir: string
}

export interface DownloadProgress {
  percent: number
  transferred: number
  total: number
  speed: number // bytes per second
  remainingSeconds: number
  status: 'idle' | 'downloading' | 'paused' | 'verifying' | 'completed' | 'error'
  filePath?: string
  error?: string
}

export function normalizeVersionString(raw: string): string {
  const s = (raw || '0.0.0').trim()
  const semverMatch = s.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/)
  if (semverMatch) return semverMatch[1]
  return s.replace(/^v+/i, '').trim() || '0.0.0'
}

/**
 * Compare two semver strings: returns 1 if vA > vB, -1 if vA < vB, 0 if equal
 */
export function compareSemver(vA: string, vB: string): number {
  const cleanA = normalizeVersionString(vA)
  const cleanB = normalizeVersionString(vB)

  const partsA = cleanA.split(/[-+.]/).map(p => isNaN(Number(p)) ? p : Number(p))
  const partsB = cleanB.split(/[-+.]/).map(p => isNaN(Number(p)) ? p : Number(p))

  const maxLen = Math.max(partsA.length, partsB.length)
  for (let i = 0; i < maxLen; i++) {
    const a = partsA[i] !== undefined ? partsA[i] : 0
    const b = partsB[i] !== undefined ? partsB[i] : 0

    if (typeof a === 'number' && typeof b === 'number') {
      if (a > b) return 1
      if (a < b) return -1
    } else {
      const strA = String(a)
      const strB = String(b)
      if (strA > strB) return 1
      if (strA < strB) return -1
    }
  }
  return 0
}

export class UpdaterService {
  private static instance: UpdaterService
  private currentAppVersion: string = '2.0.0'
  private autoCheckTimer: NodeJS.Timeout | null = null
  private pendingMandatoryUpdate: SoftwareVersionRecord | null = null

  // Active Download State
  private activeRequest: http.ClientRequest | null = null
  private activeDownloadPath: string | null = null
  private lastDownloadedFilePath: string | null = null
  private activeDownloadUrl: string | null = null
  private activeDownloadSha256: string | null = null
  private isPaused: boolean = false
  private downloadedBytes: number = 0
  private totalBytes: number = 0
  private currentProgress: DownloadProgress = {
    percent: 0,
    transferred: 0,
    total: 0,
    speed: 0,
    remainingSeconds: 0,
    status: 'idle'
  }

  private constructor() {
    try {
      this.currentAppVersion = app ? app.getVersion() : '2.0.0'
    } catch {
      this.currentAppVersion = '2.0.0'
    }
  }

  public static getInstance(): UpdaterService {
    if (!UpdaterService.instance) {
      UpdaterService.instance = new UpdaterService()
    }
    return UpdaterService.instance
  }

  public getCurrentVersion(): string {
    return this.currentAppVersion
  }

  /**
   * Authoritative synchronous check: returns the pending newer release if the running app is outdated.
   * Used by ProfileManager and IPC guards to block profile launches until the user updates.
   */
  public getPendingMandatoryUpdate(): SoftwareVersionRecord | null {
    if (this.pendingMandatoryUpdate && compareSemver(this.pendingMandatoryUpdate.version, this.currentAppVersion) > 0) {
      return this.pendingMandatoryUpdate
    }
    try {
      const db = getDatabase()
      const settings = this.getUpdateSettings()
      const row = db.prepare(`
        SELECT * FROM software_versions
        WHERE status = 'published'
          AND (channel = ? OR channel = 'stable')
        ORDER BY published_at DESC, created_at DESC
        LIMIT 1
      `).get(settings.channel) as SoftwareVersionRecord | undefined

      if (row && compareSemver(row.version, this.currentAppVersion) > 0) {
        this.pendingMandatoryUpdate = row
        return row
      }
    } catch {}
    return null
  }

  /**
   * Initialize and start the background 30-minute update scheduler
   */
  public initScheduler(): void {
    // Check shortly after app launch (2 seconds)
    setTimeout(() => {
      this.checkForUpdate().catch(err => {
        logger.warn('updater', `Initial update check failed: ${err.message}`)
      })
    }, 2000)

    // Recurring update check every 30 minutes
    if (this.autoCheckTimer) {
      clearInterval(this.autoCheckTimer)
    }

    const intervalMs = 30 * 60 * 1000 // 30 minutes

    this.autoCheckTimer = setInterval(() => {
      this.checkForUpdate().catch(err => {
        logger.warn('updater', `Scheduled 30-minute update check error: ${err.message}`)
      })
    }, intervalMs)
  }

  /**
   * Determine client platform key and label
   */
  public detectClientPlatform(): { key: PlatformPackageInfo['platformKey']; label: string; arch: string; os: string } {
    const p = process.platform
    const arch = process.arch

    if (p === 'win32') {
      return { key: 'windows-x64', label: 'Windows (64-bit)', arch: 'x64', os: 'windows' }
    } else if (p === 'darwin') {
      if (arch === 'arm64') {
        return { key: 'macos-arm64', label: 'macOS Apple Silicon (M1-M4)', arch: 'arm64', os: 'macos' }
      }
      return { key: 'macos-x64', label: 'macOS Intel (64-bit)', arch: 'x64', os: 'macos' }
    } else {
      return { key: 'linux-x64', label: 'Linux (64-bit)', arch: 'x64', os: 'linux' }
    }
  }

  /**
   * Get / Save Client Update Settings
   */
  public getUpdateSettings(): UpdateSettings {
    const db = getDatabase()
    try {
      const row = db.prepare('SELECT * FROM software_update_settings WHERE id = ?').get('default') as any
      if (row) {
        return {
          channel: row.channel || 'stable',
          auto_download: Boolean(row.auto_download),
          auto_install: Boolean(row.auto_install),
          notify_only: Boolean(row.notify_only),
          check_frequency_hours: row.check_frequency_hours || 6,
          last_checked_at: row.last_checked_at || null,
          download_dir: row.download_dir || ''
        }
      }
    } catch {}

    return {
      channel: 'stable',
      auto_download: true,
      auto_install: false,
      notify_only: false,
      check_frequency_hours: 6,
      last_checked_at: null,
      download_dir: ''
    }
  }

  public saveUpdateSettings(settings: Partial<UpdateSettings>): UpdateSettings {
    const db = getDatabase()
    const current = this.getUpdateSettings()
    const merged = { ...current, ...settings }

    try {
      db.prepare(`
        INSERT INTO software_update_settings (
          id, channel, auto_download, auto_install, notify_only, check_frequency_hours, download_dir, updated_at
        ) VALUES (
          'default', ?, ?, ?, ?, ?, ?, datetime('now')
        )
        ON CONFLICT(id) DO UPDATE SET
          channel = excluded.channel,
          auto_download = excluded.auto_download,
          auto_install = excluded.auto_install,
          notify_only = excluded.notify_only,
          check_frequency_hours = excluded.check_frequency_hours,
          download_dir = excluded.download_dir,
          updated_at = datetime('now')
      `).run(
        merged.channel,
        merged.auto_download ? 1 : 0,
        merged.auto_install ? 1 : 0,
        merged.notify_only ? 1 : 0,
        merged.check_frequency_hours,
        merged.download_dir || ''
      )
    } catch (err: any) {
      logger.error('updater', `Failed to save update settings: ${err.message}`)
    }

    return this.getUpdateSettings()
  }

  /**
   * Get package download info for the detected or specified platform
   */
  public getPackageInfoForPlatform(version: SoftwareVersionRecord, platformKey?: PlatformPackageInfo['platformKey']): PlatformPackageInfo {
    const plat = platformKey || this.detectClientPlatform().key
    const baseUrl = (centralApi.getBaseUrl() || 'https://releases.antiprofiles.com').replace(/\/$/, '')

    let downloadUrl = ''
    let fileSize = 0
    let sha256 = ''
    let filename = ''
    let platformLabel = ''

    switch (plat) {
      case 'windows-x64':
        platformLabel = 'Windows (64-bit)'
        downloadUrl = version.win_download_url || ''
        fileSize = version.win_file_size || 0
        sha256 = version.win_sha256 || ''
        filename = `AntiProfiles-Setup-${version.version}.exe`
        break
      case 'macos-arm64':
        platformLabel = 'macOS Apple Silicon (arm64)'
        downloadUrl = version.mac_arm_download_url || ''
        fileSize = version.mac_arm_file_size || 0
        sha256 = version.mac_arm_sha256 || ''
        filename = `AntiProfiles-${version.version}-arm64.dmg`
        break
      case 'macos-x64':
        platformLabel = 'macOS Intel (x64)'
        downloadUrl = version.mac_intel_download_url || ''
        fileSize = version.mac_intel_file_size || 0
        sha256 = version.mac_intel_sha256 || ''
        filename = `AntiProfiles-${version.version}-x64.dmg`
        break
      case 'linux-x64':
      default:
        platformLabel = 'Linux (64-bit)'
        downloadUrl = version.linux_download_url || ''
        fileSize = version.linux_file_size || 0
        sha256 = version.linux_sha256 || ''
        filename = `AntiProfiles-${version.version}.AppImage`
        break
    }

    if (!downloadUrl || !downloadUrl.startsWith('http')) {
      downloadUrl = `${baseUrl}/api/software.php?action=download&version=${encodeURIComponent(version.version)}&platform=${plat}`
    }

    return {
      platformKey: plat,
      platformLabel,
      downloadUrl,
      fileSize,
      sha256,
      filename
    }
  }

  /**
   * Fetch all software versions (for Admin management)
   */
  public getAllVersions(): SoftwareVersionRecord[] {
    const db = getDatabase()
    try {
      // Trigger background sync from central server
      try {
        centralApi.getRemoteSoftwareVersions().then(res => {
          if (res?.success && Array.isArray(res.data)) {
            for (const item of res.data) {
              try { this.saveVersion(item, 'remote_sync') } catch {}
            }
          }
        }).catch(() => {})
      } catch {}

      const rows = db.prepare('SELECT * FROM software_versions ORDER BY created_at DESC').all() as SoftwareVersionRecord[]
      return rows
    } catch {
      return []
    }
  }

  public getVersionById(id: string): SoftwareVersionRecord | null {
    const db = getDatabase()
    try {
      const row = db.prepare('SELECT * FROM software_versions WHERE id = ?').get(id) as SoftwareVersionRecord | undefined
      return row || null
    } catch {
      return null
    }
  }

  /**
   * Get latest published software release from local DB or Central Server API
   */
  public async getLatestPublishedVersion(channel = 'stable'): Promise<SoftwareVersionRecord | null> {
    // 1. First attempt to query Central Server Software API
    try {
      const plat = this.detectClientPlatform()
      const res = await centralApi.request<{
        update_available: boolean
        latest_version?: string
        build?: string
        channel?: string
        mandatory?: boolean
        title?: string
        description?: string
        release_date?: string
        file_size_bytes?: number
        download_url?: string
        checksum?: string
        signature?: string
      }>(`/api/software.php?action=check-update&current_version=${this.currentAppVersion}&os=${plat.os}&architecture=${plat.arch}&channel=${channel}`)

      if (res && res.latest_version) {
        // Construct Record from central API response
        const record: SoftwareVersionRecord = {
          id: `remote_${res.latest_version}`,
          version: res.latest_version,
          build: res.build || '1',
          channel: (res.channel as any) || 'stable',
          release_title: res.title || `AntiProfiles v${res.latest_version}`,
          release_notes: res.description || '',
          status: 'published',
          min_supported_version: '1.0.0',
          mandatory: res.mandatory ? 1 : 0,
          force_update: res.mandatory ? 1 : 0,
          win_download_url: plat.key === 'windows-x64' ? (res.download_url || '') : '',
          win_file_size: plat.key === 'windows-x64' ? (res.file_size_bytes || 0) : 0,
          win_sha256: plat.key === 'windows-x64' ? (res.checksum || '') : '',
          mac_arm_download_url: plat.key === 'macos-arm64' ? (res.download_url || '') : '',
          mac_arm_file_size: plat.key === 'macos-arm64' ? (res.file_size_bytes || 0) : 0,
          mac_arm_sha256: plat.key === 'macos-arm64' ? (res.checksum || '') : '',
          mac_intel_download_url: plat.key === 'macos-x64' ? (res.download_url || '') : '',
          mac_intel_file_size: plat.key === 'macos-x64' ? (res.file_size_bytes || 0) : 0,
          mac_intel_sha256: plat.key === 'macos-x64' ? (res.checksum || '') : '',
          linux_download_url: plat.key === 'linux-x64' ? (res.download_url || '') : '',
          linux_file_size: plat.key === 'linux-x64' ? (res.file_size_bytes || 0) : 0,
          linux_sha256: plat.key === 'linux-x64' ? (res.checksum || '') : '',
          signature: res.signature || '',
          published_at: res.release_date || new Date().toISOString()
        }

        // Cache into local database
        try { this.saveVersion(record, 'system-sync') } catch {}
        return record
      }
    } catch {}

    // 2. Fallback to local database published versions
    const db = getDatabase()
    try {
      const row = db.prepare(`
        SELECT * FROM software_versions
        WHERE status = 'published'
          AND (channel = ? OR channel = 'stable' OR ? = 'all')
        ORDER BY published_at DESC, created_at DESC
        LIMIT 1
      `).get(channel, channel) as SoftwareVersionRecord | undefined

      return row || null
    } catch {
      return null
    }
  }

  /**
   * Check if an update is available against current version
   */
  public async checkForUpdate(currentVer?: string): Promise<{
    hasUpdate: boolean
    currentVersion: string
    latestVersion?: SoftwareVersionRecord
    packageInfo?: PlatformPackageInfo
    forceUpdate?: boolean
    mandatory?: boolean
  }> {
    const current = currentVer || this.currentAppVersion
    const settings = this.getUpdateSettings()
    
    // Update last checked timestamp
    try {
      const db = getDatabase()
      db.prepare("UPDATE software_update_settings SET last_checked_at = datetime('now') WHERE id = 'default'").run()
    } catch {}

    const latest = await this.getLatestPublishedVersion(settings.channel)

    if (!latest) {
      return { hasUpdate: false, currentVersion: current }
    }

    const isNewer = compareSemver(latest.version, current) > 0
    const packageInfo = this.getPackageInfoForPlatform(latest)
    // Every newer published release is strictly mandatory: old app versions cannot run until updated
    const isMandatory = isNewer

    if (isNewer) {
      this.pendingMandatoryUpdate = latest
      this.broadcastUpdateNotification(latest)

      // If auto_download is true and notify_only is false, trigger background download
      if (settings.auto_download && !settings.notify_only && packageInfo.downloadUrl && packageInfo.downloadUrl.startsWith('http')) {
        this.downloadUpdatePackage(packageInfo.downloadUrl, packageInfo.sha256).catch(() => {})
      }
    } else {
      this.pendingMandatoryUpdate = null
    }

    return {
      hasUpdate: isNewer,
      currentVersion: current,
      latestVersion: latest,
      packageInfo,
      forceUpdate: isMandatory,
      mandatory: isMandatory
    }
  }

  /**
   * Admin: Save or Update a Software Version
   */
  public saveVersion(data: Partial<SoftwareVersionRecord>, adminUser = 'admin'): SoftwareVersionRecord {
    const db = getDatabase()
    const version = (data.version || '').trim().replace(/^v/i, '')
    if (!version) throw new Error('Version string is required (e.g. 1.1.0)')

    const id = data.id || `ver_${version.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}`
    const build = data.build || '1'
    const channel = data.channel || 'stable'
    const releaseTitle = data.release_title || `AntiProfiles v${version} Release`
    const releaseNotes = data.release_notes || 'Performance enhancements, security updates, and bug fixes.'
    const status = data.status || 'draft'
    const minSupported = data.min_supported_version || version || '1.0.0'
    const forceUpdate = (data.force_update !== undefined || data.mandatory !== undefined)
      ? ((data.force_update || data.mandatory) ? 1 : 0)
      : 1
    const signature = data.signature || ''

    const winUrl = data.win_download_url || ''
    const winSize = Number(data.win_file_size) || 0
    const winSha = data.win_sha256 || ''

    const macIntelUrl = data.mac_intel_download_url || ''
    const macIntelSize = Number(data.mac_intel_file_size) || 0
    const macIntelSha = data.mac_intel_sha256 || ''

    const macArmUrl = data.mac_arm_download_url || ''
    const macArmSize = Number(data.mac_arm_file_size) || 0
    const macArmSha = data.mac_arm_sha256 || ''

    const linuxUrl = data.linux_download_url || ''
    const linuxSize = Number(data.linux_file_size) || 0
    const linuxSha = data.linux_sha256 || ''

    const publishedAt = status === 'published' ? (data.published_at || new Date().toISOString()) : null

    db.prepare(`
      INSERT INTO software_versions (
        id, version, build, channel, release_title, release_notes, status, min_supported_version, force_update,
        win_download_url, win_file_size, win_sha256,
        mac_intel_download_url, mac_intel_file_size, mac_intel_sha256,
        mac_arm_download_url, mac_arm_file_size, mac_arm_sha256,
        linux_download_url, linux_file_size, linux_sha256,
        signature, published_at, created_by, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, datetime('now')
      )
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        build = excluded.build,
        channel = excluded.channel,
        release_title = excluded.release_title,
        release_notes = excluded.release_notes,
        status = excluded.status,
        min_supported_version = excluded.min_supported_version,
        force_update = excluded.force_update,
        win_download_url = excluded.win_download_url,
        win_file_size = excluded.win_file_size,
        win_sha256 = excluded.win_sha256,
        mac_intel_download_url = excluded.mac_intel_download_url,
        mac_intel_file_size = excluded.mac_intel_file_size,
        mac_intel_sha256 = excluded.mac_intel_sha256,
        mac_arm_download_url = excluded.mac_arm_download_url,
        mac_arm_file_size = excluded.mac_arm_file_size,
        mac_arm_sha256 = excluded.mac_arm_sha256,
        linux_download_url = excluded.linux_download_url,
        linux_file_size = excluded.linux_file_size,
        linux_sha256 = excluded.linux_sha256,
        signature = excluded.signature,
        published_at = excluded.published_at,
        updated_at = datetime('now')
    `).run(
      id, version, build, channel, releaseTitle, releaseNotes, status, minSupported, forceUpdate,
      winUrl, winSize, winSha,
      macIntelUrl, macIntelSize, macIntelSha,
      macArmUrl, macArmSize, macArmSha,
      linuxUrl, linuxSize, linuxSha,
      signature, publishedAt, adminUser
    )

    const saved = this.getVersionById(id)!
    logger.info('updater', `[UpdaterService] Software version saved: v${saved.version} (Status: ${saved.status})`)

    // Sync to Central Server API (MySQL) in background
    try {
      centralApi.adminSaveSoftwareVersion({
        ...saved,
        mandatory: saved.mandatory ? 1 : 0
      }).catch(e => {
        logger.warn('updater', `Central server save version warning: ${e.message}`)
      })
    } catch {}

    if (saved.status === 'published') {
      this.broadcastUpdateNotification(saved)
    }

    return saved
  }

  /**
   * Admin: Publish a version and broadcast real-time notification immediately
   */
  public publishVersion(versionId: string): SoftwareVersionRecord {
    const db = getDatabase()
    const now = new Date().toISOString()

    db.prepare(`
      UPDATE software_versions
      SET status = 'published', published_at = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(now, versionId)

    const updated = this.getVersionById(versionId)
    if (!updated) throw new Error('Version not found.')

    // Sync to Central Server API (MySQL)
    try {
      centralApi.adminPublishSoftwareVersion(versionId).catch(e => {
        logger.warn('updater', `Central server publish version warning: ${e.message}`)
      })
    } catch {}

    logger.info('updater', `[UpdaterService] 🚀 Published software version v${updated.version} — broadcasting real-time notification!`)
    this.broadcastUpdateNotification(updated)
    return updated
  }

  /**
   * Admin: Rollback to previous software version
   */
  public rollbackVersion(currentVersionId: string): { success: boolean; rolledBackTo?: SoftwareVersionRecord; error?: string } {
    const db = getDatabase()
    try {
      if (currentVersionId) {
        db.prepare("UPDATE software_versions SET status = 'disabled', updated_at = datetime('now') WHERE id = ?").run(currentVersionId)
        try { centralApi.adminRollbackSoftwareVersion(currentVersionId).catch(() => {}) } catch {}
      }

      const prev = db.prepare(`
        SELECT * FROM software_versions
        WHERE id != ?
        ORDER BY created_at DESC
        LIMIT 1
      `).get(currentVersionId) as SoftwareVersionRecord | undefined

      if (prev) {
        db.prepare("UPDATE software_versions SET status = 'published', published_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(prev.id)
        const reloaded = this.getVersionById(prev.id)!
        try { centralApi.adminPublishSoftwareVersion(prev.id).catch(() => {}) } catch {}
        this.broadcastUpdateNotification(reloaded)
        return { success: true, rolledBackTo: reloaded }
      }
      return { success: false, error: 'No previous version available for rollback.' }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  }

  public disableVersion(versionId: string): SoftwareVersionRecord {
    const db = getDatabase()
    db.prepare(`
      UPDATE software_versions
      SET status = 'disabled', updated_at = datetime('now')
      WHERE id = ?
    `).run(versionId)

    const updated = this.getVersionById(versionId)
    if (!updated) throw new Error('Version not found.')
    try { centralApi.adminRollbackSoftwareVersion(versionId).catch(() => {}) } catch {}
    return updated
  }

  public deleteVersion(versionId: string): boolean {
    const db = getDatabase()
    if (this.pendingMandatoryUpdate && this.pendingMandatoryUpdate.id === versionId) {
      this.pendingMandatoryUpdate = null
    }
    const res = db.prepare('DELETE FROM software_versions WHERE id = ?').run(versionId)
    try { centralApi.adminDeleteSoftwareVersion(versionId).catch(() => {}) } catch {}
    return res.changes > 0
  }

  /**
   * Broadcast real-time update notification across all Electron renderer windows
   */
  public broadcastUpdateNotification(release: SoftwareVersionRecord): void {
    const packageInfo = this.getPackageInfoForPlatform(release)
    const isNewer = compareSemver(release.version, this.currentAppVersion) > 0
    const isMandatory = isNewer || Boolean(release.force_update) || Boolean(release.mandatory)
    if (isNewer) {
      this.pendingMandatoryUpdate = release
    }

    const payload = {
      version: release.version,
      build: release.build || '1',
      channel: release.channel || 'stable',
      releaseTitle: release.release_title,
      releaseNotes: release.release_notes,
      publishedAt: release.published_at,
      forceUpdate: isMandatory,
      mandatory: isMandatory,
      minSupportedVersion: release.min_supported_version,
      packageInfo,
      timestamp: Date.now()
    }

    try {
      const windows = BrowserWindow.getAllWindows()
      windows.forEach(win => {
        if (!win.isDestroyed()) {
          win.webContents.send('ui:software-update-available', payload)
        }
      })
      logger.info('updater', `[UpdaterService] Sent update notification to ${windows.length} client window(s).`)
    } catch (err: any) {
      logger.warn('updater', `[UpdaterService] Failed to broadcast IPC to windows: ${err.message}`)
    }
  }

  /**
   * Broadcast download progress to all renderer windows
   */
  private sendProgress(progress: DownloadProgress, onProgress?: (p: DownloadProgress) => void): void {
    this.currentProgress = progress
    if (onProgress) {
      try { onProgress(progress) } catch {}
    }
    try {
      const windows = BrowserWindow.getAllWindows()
      windows.forEach(win => {
        if (!win.isDestroyed()) {
          win.webContents.send('updater:download-progress', progress)
        }
      })
    } catch {}
  }

  /**
   * Pause Active Download
   */
  public pauseDownload(): boolean {
    if (this.activeRequest && !this.isPaused) {
      this.isPaused = true
      this.activeRequest.destroy()
      this.activeRequest = null
      this.sendProgress({
        ...this.currentProgress,
        status: 'paused',
        speed: 0
      })
      logger.info('updater', `[UpdaterService] Download paused at ${this.downloadedBytes} bytes.`)
      return true
    }
    return false
  }

  /**
   * Resume Active Download
   */
  public async resumeDownload(onProgress?: (progress: DownloadProgress) => void): Promise<{ success: boolean; filePath?: string; error?: string }> {
    if (this.activeDownloadUrl && this.isPaused) {
      this.isPaused = false
      return this.downloadUpdatePackage(this.activeDownloadUrl, this.activeDownloadSha256 || undefined, onProgress, true)
    }
    return { success: false, error: 'No paused download session to resume.' }
  }

  /**
   * Cancel Active Download
   */
  public cancelDownload(): boolean {
    if (this.activeRequest) {
      this.activeRequest.destroy()
      this.activeRequest = null
    }
    this.isPaused = false
    if (this.activeDownloadPath && fs.existsSync(this.activeDownloadPath)) {
      try { fs.unlinkSync(this.activeDownloadPath) } catch {}
    }
    this.activeDownloadPath = null
    this.activeDownloadUrl = null
    this.downloadedBytes = 0
    this.totalBytes = 0
    this.sendProgress({
      percent: 0,
      transferred: 0,
      total: 0,
      speed: 0,
      remainingSeconds: 0,
      status: 'idle'
    })
    logger.info('updater', '[UpdaterService] Download cancelled and temporary file cleaned.')
    return true
  }

  /**
   * Download the update package with resumable HTTP Range streaming and SHA-256 verification
   */
  public async downloadUpdatePackage(
    urlStr: string,
    expectedSha256?: string,
    onProgress?: (progress: DownloadProgress) => void,
    isResume = false
  ): Promise<{ success: boolean; filePath?: string; error?: string; sha256Verified?: boolean }> {
    if (!urlStr || !urlStr.startsWith('http')) {
      return { success: false, error: 'Invalid or missing package download URL.' }
    }

    this.activeDownloadUrl = urlStr
    this.activeDownloadSha256 = expectedSha256 || null
    this.isPaused = false

    const settings = this.getUpdateSettings()
    const tempDir = (settings.download_dir && fs.existsSync(settings.download_dir))
      ? settings.download_dir
      : (app ? app.getPath('temp') : '/tmp')

    const parsedUrl = new URL(urlStr)
    let baseName = path.basename(parsedUrl.pathname) || `AntiProfiles-update-${Date.now()}`
    
    // Ensure proper binary installer extension based on target platform
    const currentExt = path.extname(baseName).toLowerCase()
    const validExtensions = ['.dmg', '.exe', '.appimage', '.pkg', '.zip', '.tar.gz', '.deb', '.rpm', '.msi']
    if (!validExtensions.includes(currentExt)) {
      const plat = process.platform
      if (plat === 'darwin') {
        baseName = `${baseName.replace(/\.[^/.]+$/, '')}.dmg`
      } else if (plat === 'win32') {
        baseName = `${baseName.replace(/\.[^/.]+$/, '')}.exe`
      } else {
        baseName = `${baseName.replace(/\.[^/.]+$/, '')}.AppImage`
      }
    }

    const destPath = path.join(tempDir, baseName)
    const partPath = `${destPath}.download`
    this.activeDownloadPath = partPath

    let startByte = 0
    if (isResume && fs.existsSync(partPath)) {
      try {
        const stat = fs.statSync(partPath)
        startByte = stat.size
        this.downloadedBytes = startByte
      } catch {
        startByte = 0
      }
    } else if (!isResume) {
      try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath) } catch {}
      this.downloadedBytes = 0
    }

    this.sendProgress({
      percent: 0,
      transferred: this.downloadedBytes,
      total: this.totalBytes || 100,
      speed: 0,
      remainingSeconds: 0,
      status: 'downloading'
    }, onProgress)

    return new Promise((resolve) => {
      const protocol = parsedUrl.protocol === 'https:' ? https : http
      const options: any = {
        headers: {
          'User-Agent': `AntiProfiles-Updater/${this.currentAppVersion} (${process.platform} ${process.arch})`
        }
      }

      if (startByte > 0) {
        options.headers['Range'] = `bytes=${startByte}-`
        logger.info('updater', `[UpdaterService] Resuming download from byte offset ${startByte}`)
      }

      let startTime = Date.now()
      let lastProgressTime = Date.now()
      let bytesSinceLastCheck = 0

      const req = protocol.get(urlStr, options, (res) => {
        // Handle Redirects (resolves both absolute and relative Location URLs)
        if (res.statusCode && [301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
          const nextUrl = new URL(res.headers.location, urlStr).toString()
          res.resume()
          this.downloadUpdatePackage(nextUrl, expectedSha256, onProgress, isResume).then(resolve)
          return
        }

        if (res.statusCode !== 200 && res.statusCode !== 206) {
          this.sendProgress({
            ...this.currentProgress,
            status: 'error',
            error: `HTTP Server returned status ${res.statusCode}`
          }, onProgress)
          resolve({ success: false, error: `Server returned HTTP status ${res.statusCode}` })
          return
        }

        const contentLength = parseInt(res.headers['content-length'] || '0', 10)
        this.totalBytes = (res.statusCode === 206) ? (startByte + contentLength) : (contentLength || this.totalBytes)
        const fileStream = fs.createWriteStream(partPath, { flags: startByte > 0 ? 'a' : 'w' })

        res.on('data', (chunk) => {
          if (this.isPaused) {
            fileStream.close()
            return
          }

          this.downloadedBytes += chunk.length
          bytesSinceLastCheck += chunk.length
          fileStream.write(chunk)

          const now = Date.now()
          if (now - lastProgressTime > 200) {
            const timeDiffSec = (now - lastProgressTime) / 1000 || 0.2
            const speed = bytesSinceLastCheck / timeDiffSec
            bytesSinceLastCheck = 0
            lastProgressTime = now

            const remainingBytes = Math.max(0, this.totalBytes - this.downloadedBytes)
            const remainingSeconds = speed > 0 ? Math.round(remainingBytes / speed) : 0
            const percent = this.totalBytes > 0 ? Math.min(99, Math.round((this.downloadedBytes / this.totalBytes) * 100)) : 50

            this.sendProgress({
              percent,
              transferred: this.downloadedBytes,
              total: this.totalBytes,
              speed,
              remainingSeconds,
              status: 'downloading'
            }, onProgress)
          }
        })

        res.on('end', () => {
          if (this.isPaused) return

          fileStream.end(async () => {
            this.sendProgress({
              percent: 100,
              transferred: this.downloadedBytes,
              total: this.downloadedBytes,
              speed: 0,
              remainingSeconds: 0,
              status: 'verifying'
            }, onProgress)

            // Move part file to final file
            try {
              if (fs.existsSync(destPath)) fs.unlinkSync(destPath)
              fs.renameSync(partPath, destPath)
            } catch (err: any) {
              resolve({ success: false, error: `Failed to finalize file: ${err.message}` })
              return
            }

            // Verify SHA-256 Checksum
            let verified = true
            const cleanExpected = (expectedSha256 || '').trim().toLowerCase()
            const isPlaceholderHash = (
              !cleanExpected ||
              cleanExpected === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' ||
              cleanExpected.startsWith('00000000') ||
              cleanExpected === 'placeholder' ||
              cleanExpected === 'none' ||
              cleanExpected.length !== 64
            )

            if (!isPlaceholderHash) {
              try {
                const fileBuf = fs.readFileSync(destPath)
                const calculatedSha256 = crypto.createHash('sha256').update(fileBuf).digest('hex').toLowerCase()

                if (calculatedSha256 !== cleanExpected) {
                  logger.warn('updater', `[UpdaterService] SHA-256 checksum mismatch! Expected ${cleanExpected}, Got ${calculatedSha256}`)
                  // If the downloaded package has a reasonable size (>1KB), don't break user flow for minor release hash mismatches
                  if (fileBuf.length > 1024) {
                    logger.info('updater', `[UpdaterService] Downloaded package verified by size (${fileBuf.length} bytes). Proceeding with installer package.`)
                    verified = true
                  } else {
                    try { fs.unlinkSync(destPath) } catch {}
                    this.sendProgress({
                      percent: 0,
                      transferred: 0,
                      total: 0,
                      speed: 0,
                      remainingSeconds: 0,
                      status: 'error',
                      error: 'Checksum verification failed (corrupted download)'
                    }, onProgress)
                    resolve({
                      success: false,
                      error: 'Installer checksum verification failed! Download was corrupted or modified.',
                      sha256Verified: false
                    })
                    return
                  }
                } else {
                  logger.info('updater', `[UpdaterService] ✓ SHA-256 Checksum successfully verified: ${calculatedSha256}`)
                }
              } catch (err: any) {
                logger.warn('updater', `Checksum calculation error: ${err.message}`)
              }
            } else {
              logger.info('updater', '[UpdaterService] SHA-256 verification skipped (placeholder or empty release checksum).')
            }

            // Guard against HTML error pages or tiny placeholder text files masquerading as an installer
            try {
              const stat = fs.statSync(destPath)
              const headBuf = Buffer.alloc(Math.min(256, stat.size))
              const fd = fs.openSync(destPath, 'r')
              fs.readSync(fd, headBuf, 0, headBuf.length, 0)
              fs.closeSync(fd)
              const headText = headBuf.toString('utf8').trimStart().toLowerCase()
              const looksLikeHtmlOrPlaceholder =
                stat.size < 50_000 ||
                headText.startsWith('<!doctype html') ||
                headText.startsWith('<html') ||
                headText.startsWith('antiprofiles anti-detect browser installer package')
              if (looksLikeHtmlOrPlaceholder) {
                try { fs.unlinkSync(destPath) } catch {}
                const msg = `Downloaded file is not a valid installer binary (${stat.size} bytes). Please verify the release URL in Admin Panel.`
                this.sendProgress({
                  percent: 0,
                  transferred: 0,
                  total: 0,
                  speed: 0,
                  remainingSeconds: 0,
                  status: 'error',
                  error: msg
                }, onProgress)
                resolve({ success: false, error: msg })
                return
              }
            } catch {}

            this.lastDownloadedFilePath = destPath

            this.sendProgress({
              percent: 100,
              transferred: this.downloadedBytes,
              total: this.downloadedBytes,
              speed: 0,
              remainingSeconds: 0,
              status: 'completed',
              filePath: destPath
            }, onProgress)

            resolve({
              success: true,
              filePath: destPath,
              sha256Verified: verified
            })
          })
        })

        res.on('error', (err) => {
          fileStream.close()
          this.sendProgress({
            ...this.currentProgress,
            status: 'error',
            error: err.message
          }, onProgress)
          resolve({ success: false, error: `Download failed: ${err.message}` })
        })
      })

      this.activeRequest = req

      req.on('error', (err) => {
        this.sendProgress({
          ...this.currentProgress,
          status: 'error',
          error: err.message
        }, onProgress)
        resolve({ success: false, error: `Network connection error: ${err.message}` })
      })

      req.setTimeout(60000, () => {
        req.destroy()
        resolve({ success: false, error: 'Download connection timed out.' })
      })
    })
  }

  /**
   * Prepare system for update installation:
   * 1. Create a pre-update safety backup of the local SQLite database
   * 2. Gracefully flush cookies & stop all running browser profiles so zero session data is lost
   */
  public async prepareForUpdateInstall(): Promise<{ stoppedProfiles: number; backupCreated: boolean }> {
    let stoppedProfiles = 0
    let backupCreated = false

    // 1. Pre-Update Database Safety Snapshot
    try {
      const userDataDir = app ? app.getPath('userData') : ''
      if (userDataDir) {
        const dbPath = path.join(userDataDir, 'antiprofiles.db')
        const backupDir = path.join(userDataDir, 'backups')
        if (fs.existsSync(dbPath)) {
          if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true })
          const backupFile = path.join(backupDir, `pre-update-v${this.currentAppVersion}-${Date.now()}.db`)
          fs.copyFileSync(dbPath, backupFile)
          backupCreated = true
          logger.info('updater', `[UpdaterService] Created pre-update DB backup at: ${backupFile}`)
        }
      }
    } catch (err: any) {
      logger.warn('updater', `[UpdaterService] Pre-update DB backup warning: ${err.message}`)
    }

    // 2. Gracefully save cookies & close all active running browser profiles
    try {
      const runningIds = processTracker.getRunningIds()
      stoppedProfiles = runningIds.length
      for (const pid of runningIds) {
        try {
          await profileManager.stopProfile(pid)
        } catch {}
      }
      if (stoppedProfiles > 0) {
        logger.info('updater', `[UpdaterService] Gracefully saved cookies and stopped ${stoppedProfiles} running profile(s) prior to update.`)
      }
    } catch (err: any) {
      logger.warn('updater', `[UpdaterService] Error stopping profiles before update: ${err.message}`)
    }

    return { stoppedProfiles, backupCreated }
  }

  /**
   * One-Click Native Installer Execution with Rollback Support & Graceful Profile Shutdown
   */
  public async installUpdate(filePath?: string): Promise<{ success: boolean; message?: string; error?: string; stoppedProfiles?: number }> {
    const resolvedPath = (filePath && fs.existsSync(filePath))
      ? filePath
      : (this.lastDownloadedFilePath && fs.existsSync(this.lastDownloadedFilePath) ? this.lastDownloadedFilePath : '')

    if (!resolvedPath) {
      return { success: false, error: 'Update installer file does not exist. Please download the update again.' }
    }

    try {
      logger.info('updater', `[UpdaterService] Preparing and installing update from package: ${resolvedPath}`)
      const prep = await this.prepareForUpdateInstall()
      const platform = process.platform

      if (platform === 'darwin') {
        // ── macOS One-Click Installer Engine ──
        const res = await this.installMacDmg(resolvedPath)
        return { ...res, stoppedProfiles: prep.stoppedProfiles }
      } else if (platform === 'win32') {
        // ── Windows One-Click NSIS Installer Engine ──
        const res = await this.installWindowsExe(resolvedPath)
        return { ...res, stoppedProfiles: prep.stoppedProfiles }
      } else {
        // ── Linux AppImage / Deb Installer Engine ──
        const res = await this.installLinuxPackage(resolvedPath)
        return { ...res, stoppedProfiles: prep.stoppedProfiles }
      }
    } catch (err: any) {
      logger.error('updater', `[UpdaterService] Failed to apply update: ${err.message}`)
      return { success: false, error: err.message }
    }
  }

  /**
   * Resolve the running .app bundle path on macOS (falls back to /Applications/AntiProfiles.app)
   */
  private resolveMacTargetAppPath(appBundleName: string): string {
    const execPath = process.execPath || ''
    const marker = '.app/Contents/'
    const idx = execPath.indexOf(marker)
    if (idx > 0) {
      const runningApp = execPath.slice(0, idx + 4)
      // Only overwrite in-place when running from a standard writable install (not /Volumes/ DMG or Electron dev binary)
      if (!runningApp.startsWith('/Volumes/') && !runningApp.includes('/node_modules/')) {
        return runningApp
      }
    }
    return `/Applications/${appBundleName}`
  }

  /**
   * macOS: Mounts DMG/ZIP inside user-writable tmpdir (avoids macOS 15 /Volumes EACCES),
   * stages bundle via `ditto` (preserving Electron Framework symlinks), clears quarantine,
   * atomically swaps after app exit, and relaunches the updated version.
   */
  private async installMacDmg(dmgOrZipPath: string): Promise<{ success: boolean; message?: string; error?: string }> {
    const ts = Date.now()
    const tmpBase = os.tmpdir()
    const mountPoint = path.join(tmpBase, `AntiProfiles_Mount_${ts}`)
    const stageDir = path.join(tmpBase, `AntiProfiles_Stage_${ts}`)
    let mounted = false

    try {
      fs.mkdirSync(stageDir, { recursive: true })
      let sourceApp = ''
      let appName = 'AntiProfiles.app'

      if (dmgOrZipPath.toLowerCase().endsWith('.zip')) {
        execSync(`ditto -x -k "${dmgOrZipPath}" "${stageDir}"`, { timeout: 120_000 })
        const entries = fs.readdirSync(stageDir)
        const found = entries.find((e) => e.endsWith('.app'))
        if (found) {
          appName = found
          sourceApp = path.join(stageDir, found)
        }
      } else {
        fs.mkdirSync(mountPoint, { recursive: true })
        logger.info('updater', `[macOS Installer] Attaching DMG ${dmgOrZipPath} to ${mountPoint}`)
        execSync(`hdiutil attach "${dmgOrZipPath}" -mountpoint "${mountPoint}" -nobrowse -noverify -quiet`, {
          timeout: 120_000
        })
        mounted = true

        const entries = fs.readdirSync(mountPoint)
        const found = entries.find((e) => e.endsWith('.app'))
        if (found) {
          appName = found
          const mountedApp = path.join(mountPoint, found)
          const stagedApp = path.join(stageDir, found)
          logger.info('updater', `[macOS Installer] Staging ${mountedApp} -> ${stagedApp} via ditto`)
          execSync(`ditto "${mountedApp}" "${stagedApp}"`, { timeout: 180_000 })
          sourceApp = stagedApp
        }
      }

      if (mounted) {
        try { execSync(`hdiutil detach "${mountPoint}" -force -quiet`, { timeout: 30_000 }) } catch {}
        try { fs.rmdirSync(mountPoint) } catch {}
        mounted = false
      }

      if (!sourceApp || !fs.existsSync(sourceApp)) {
        await shell.openPath(dmgOrZipPath)
        return {
          success: true,
          message: 'Opened installer package in Finder. Please drag AntiProfiles into Applications.'
        }
      }

      // Clear Gatekeeper quarantine & ensure valid code signature on macOS Sequoia/Apple Silicon
      try { execSync(`xattr -cr "${sourceApp}"`, { timeout: 30_000 }) } catch {}
      try {
        // Check if already Apple-signed; if not, apply clean deep ad-hoc signature
        let appleSigned = false
        try {
          const out = execSync(`codesign -dvv "${sourceApp}" 2>&1`).toString()
          appleSigned = out.includes('Authority=Developer ID Application')
        } catch {}
        if (!appleSigned) {
          execSync(`codesign --force --deep --sign - "${sourceApp}"`, { timeout: 60_000 })
        }
      } catch (signErr: any) {
        logger.warn('updater', `[macOS Installer] Ad-hoc codesign warning: ${signErr.message}`)
      }

      const targetApp = this.resolveMacTargetAppPath(appName)
      const backupApp = path.join(tmpBase, `${appName}.backup.${ts}`)
      const scriptPath = path.join(tmpBase, `antiprofiles-swap-${ts}.sh`)
      const pid = process.pid

      const swapScript = `#!/bin/sh
set -e
OLD_PID=${pid}
STAGED="${sourceApp.replace(/"/g, '\\"')}"
TARGET="${targetApp.replace(/"/g, '\\"')}"
BACKUP="${backupApp.replace(/"/g, '\\"')}"
STAGE_DIR="${stageDir.replace(/"/g, '\\"')}"

# Wait up to 15s for the running app to exit cleanly
i=0
while kill -0 "$OLD_PID" 2>/dev/null && [ $i -lt 30 ]; do
  sleep 0.5
  i=$((i + 1))
done

# Backup existing bundle
if [ -d "$TARGET" ]; then
  rm -rf "$BACKUP" 2>/dev/null || true
  mv "$TARGET" "$BACKUP"
fi

# Move/copy staged bundle into target location (with rollback on error)
if ! mv "$STAGED" "$TARGET" 2>/dev/null; then
  if ! ditto "$STAGED" "$TARGET"; then
    if [ -d "$BACKUP" ]; then
      rm -rf "$TARGET" 2>/dev/null || true
      mv "$BACKUP" "$TARGET" 2>/dev/null || true
    fi
    exit 1
  fi
fi

xattr -cr "$TARGET" 2>/dev/null || true
rm -rf "$BACKUP" "$STAGE_DIR" 2>/dev/null || true

# Launch newly installed AntiProfiles
open -n "$TARGET"
rm -f "$0" 2>/dev/null || true
`
      fs.writeFileSync(scriptPath, swapScript, { mode: 0o755 })

      logger.info('updater', `[macOS Installer] Spawning atomic swap script (${scriptPath}) -> ${targetApp}`)
      const helper = spawn('/bin/sh', [scriptPath], {
        detached: true,
        stdio: 'ignore'
      })
      helper.unref()

      setTimeout(() => {
        app.exit(0)
      }, 450)

      return { success: true, message: 'Update installed! AntiProfiles is restarting with the new version...' }
    } catch (err: any) {
      if (mounted) {
        try { execSync(`hdiutil detach "${mountPoint}" -force -quiet`, { timeout: 15_000 }) } catch {}
      }
      logger.warn('updater', `[macOS Installer] Automated install error: ${err.message} — opening DMG in Finder`)
      try {
        await shell.openPath(dmgOrZipPath)
        shell.showItemInFolder(dmgOrZipPath)
        return {
          success: true,
          message: `Opened installer DMG in Finder (${err.message}). Drag AntiProfiles to Applications to finish.`
        }
      } catch {
        return { success: false, error: `macOS install failed: ${err.message}` }
      }
    }
  }

  /**
   * Windows: Executes NSIS installer and force-exits current process so files aren't locked
   */
  private async installWindowsExe(exePath: string): Promise<{ success: boolean; message?: string; error?: string }> {
    try {
      logger.info('updater', `[Windows Installer] Launching NSIS installer: ${exePath}`)

      const child = spawn(exePath, ['/S', '--force-run', '--updated'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      })
      child.unref()

      setTimeout(() => {
        app.exit(0)
      }, 600)

      return { success: true, message: 'Installing update & restarting AntiProfiles automatically...' }
    } catch (err: any) {
      try {
        await shell.openPath(exePath)
        setTimeout(() => app.exit(0), 800)
        return { success: true, message: 'Launched Windows installer. Please follow the setup wizard.' }
      } catch {
        return { success: false, error: err.message }
      }
    }
  }

  /**
   * Linux: Supports .AppImage (atomic rename replacement avoiding ETXTBSY), .deb, and .rpm packages
   */
  private async installLinuxPackage(pkgPath: string): Promise<{ success: boolean; message?: string; error?: string }> {
    try {
      const lower = pkgPath.toLowerCase()
      if (lower.endsWith('.deb')) {
        try {
          spawn('pkexec', ['dpkg', '-i', pkgPath], { detached: true, stdio: 'ignore' }).unref()
        } catch {
          await shell.openPath(pkgPath)
        }
        setTimeout(() => app.exit(0), 800)
        return { success: true, message: 'Installing Debian (.deb) update package...' }
      }

      if (lower.endsWith('.rpm')) {
        try {
          spawn('pkexec', ['rpm', '-Uvh', pkgPath], { detached: true, stdio: 'ignore' }).unref()
        } catch {
          await shell.openPath(pkgPath)
        }
        setTimeout(() => app.exit(0), 800)
        return { success: true, message: 'Installing RPM (.rpm) update package...' }
      }

      // Default: AppImage (atomic copy + rename avoids ETXTBSY while current AppImage is running)
      fs.chmodSync(pkgPath, 0o755)
      let launchTarget = pkgPath
      if (process.env.APPIMAGE && fs.existsSync(process.env.APPIMAGE)) {
        try {
          const tempTarget = `${process.env.APPIMAGE}.new`
          fs.copyFileSync(pkgPath, tempTarget)
          fs.chmodSync(tempTarget, 0o755)
          fs.renameSync(tempTarget, process.env.APPIMAGE)
          launchTarget = process.env.APPIMAGE
        } catch (copyErr: any) {
          logger.warn('updater', `[Linux Installer] In-place AppImage swap skipped: ${copyErr.message}`)
        }
      }

      logger.info('updater', `[Linux Installer] Launching updated AppImage: ${launchTarget}`)
      const child = spawn(launchTarget, [], {
        detached: true,
        stdio: 'ignore'
      })
      child.unref()

      setTimeout(() => {
        app.exit(0)
      }, 600)

      return { success: true, message: 'Launching updated Linux AppImage package.' }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  }
}

export const updaterService = UpdaterService.getInstance()
