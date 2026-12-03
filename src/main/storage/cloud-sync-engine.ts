// ──────────────────────────────────────────────────────────────────
// AntiProfiles — E2E Encrypted Cloud Profile Sync Engine
// Client-side AES-256-GCM + scrypt key derivation + SHA-256 integrity
// Supports S3 / Cloudflare R2 provider interface & local encrypted vault
// Encryption keys are NEVER stored alongside encrypted archives
// ──────────────────────────────────────────────────────────────────

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { v4 as uuidv4 } from 'uuid'
import { getDatabase } from '../database/connection'
import { getProfileDataDir } from '../browser/chromium-resolver'
import { getBaseUserDataDir } from '../browser/runtime-provisioner'
import { createS3ProviderFromEnv } from './s3-r2-provider'
import { encryptPassword, decryptPassword } from '../security/encryption'
import { centralApi } from '../services/api-client.service'
import { logger } from '../logging/logger'

export interface CloudStorageProvider {
  name: string
  uploadObject(key: string, data: Buffer): Promise<void>
  downloadObject(key: string): Promise<Buffer>
  deleteObject(key: string): Promise<void>
}

export interface EncryptedArchiveMetadata {
  id: string
  profileId: string
  versionNum: number
  provider: string
  remoteKey: string
  sha256: string
  sizeBytes: number
  ivHex: string
  saltHex: string
  authTagHex: string
  createdBy: string
  createdAt: string
}

/**
 * Local encrypted vault provider (used when S3/R2 env credentials are not configured).
 * External S3/R2 adapters implement the exact same CloudStorageProvider interface.
 */
class LocalVaultStorageProvider implements CloudStorageProvider {
  name = 'local-vault'

  private getBaseDir(): string {
    const dir = path.join(getBaseUserDataDir(), 'encrypted-cloud-vault')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  private resolveSafePath(key: string): string {
    const safeName = key.replace(/[^a-zA-Z0-9._-]/g, '_')
    return path.join(this.getBaseDir(), safeName)
  }

  async uploadObject(key: string, data: Buffer): Promise<void> {
    fs.writeFileSync(this.resolveSafePath(key), data)
  }

  async downloadObject(key: string): Promise<Buffer> {
    const p = this.resolveSafePath(key)
    if (!fs.existsSync(p)) throw new Error(`Encrypted backup object not found: ${key}`)
    return fs.readFileSync(p)
  }

  async deleteObject(key: string): Promise<void> {
    const p = this.resolveSafePath(key)
    if (fs.existsSync(p)) fs.unlinkSync(p)
  }
}

/**
 * Derive a 256-bit key from user passphrase + random 256-bit salt using scrypt.
 */
export function deriveSyncKey(passphrase: string, salt: Buffer): Buffer {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Sync encryption passphrase must be at least 8 characters.')
  }
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 })
}

/**
 * Encrypt a plaintext buffer using AES-256-GCM with AAD binding (profileId + version).
 */
export function encryptProfilePayload(
  plaintext: Buffer,
  passphrase: string,
  aadContext: string
): { ciphertext: Buffer; ivHex: string; saltHex: string; authTagHex: string; sha256: string } {
  const salt = crypto.randomBytes(32)
  const iv = crypto.randomBytes(12)
  const key = deriveSyncKey(passphrase, salt)

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(aadContext, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const authTag = cipher.getAuthTag()
  const sha256 = crypto.createHash('sha256').update(ciphertext).digest('hex')

  return {
    ciphertext,
    ivHex: iv.toString('hex'),
    saltHex: salt.toString('hex'),
    authTagHex: authTag.toString('hex'),
    sha256
  }
}

/**
 * Verify SHA-256 integrity and decrypt an AES-256-GCM profile archive.
 */
export function decryptProfilePayload(
  ciphertext: Buffer,
  passphrase: string,
  meta: { ivHex: string; saltHex: string; authTagHex: string; sha256: string },
  aadContext: string
): Buffer {
  const actualHash = crypto.createHash('sha256').update(ciphertext).digest('hex')
  if (actualHash !== meta.sha256) {
    throw new Error('Integrity verification failed: encrypted archive SHA-256 mismatch.')
  }

  const salt = Buffer.from(meta.saltHex, 'hex')
  const iv = Buffer.from(meta.ivHex, 'hex')
  const authTag = Buffer.from(meta.authTagHex, 'hex')
  const key = deriveSyncKey(passphrase, salt)

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(aadContext, 'utf8'))
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

/**
 * Collect persistent profile data files (cookies, bookmarks, preferences, managed-cookies,
 * Chromium Network/Cookies SQLite, Local Storage LevelDB, and Firefox cookies/webappsstore)
 * into a compressed JSON bundle for deterministic E2E encrypted sync.
 */
function serializeProfileSnapshot(profileId: string): Buffer {
  const dataDir = getProfileDataDir(profileId)
  const files: Record<string, string> = {}
  const targetRelPaths = [
    'managed-cookies.json',
    'metadata.json',
    'settings.json',
    path.join('Default', 'Bookmarks'),
    path.join('Default', 'Preferences'),
    path.join('Default', 'Cookies'),
    path.join('Default', 'Network', 'Cookies'),
    path.join('Default', 'Login Data'),
    path.join('Default', 'Web Data'),
    path.join('Default', 'Extension State', 'CURRENT'),
    'user.js',
    'prefs.js',
    'cookies.sqlite',
    'webappsstore.sqlite',
    'permissions.sqlite',
    'logins.json',
    'key4.db',
    'xulstore.json'
  ]

  let totalCapturedBytes = 0
  const MAX_TOTAL_BYTES = 24 * 1024 * 1024 // 24MB archive budget

  for (const rel of targetRelPaths) {
    const full = path.join(dataDir, rel)
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const stat = fs.statSync(full)
        if (stat.size <= 10 * 1024 * 1024 && totalCapturedBytes + stat.size <= MAX_TOTAL_BYTES) {
          files[rel] = fs.readFileSync(full).toString('base64')
          totalCapturedBytes += stat.size
        }
      }
    } catch {}
  }

  // Recursively collect Chromium Local Storage, Session Storage, IndexedDB & Firefox storage/default
  // (Essential for Meta Ads, TikTok, Telegram Web, WhatsApp Web, Discord session persistence)
  const collectDirRecursive = (relDir: string, maxFileBytes: number, maxDepth: number, depth = 0): void => {
    if (depth > maxDepth || totalCapturedBytes >= MAX_TOTAL_BYTES) return
    const absDir = path.join(dataDir, relDir)
    try {
      if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return
      for (const entry of fs.readdirSync(absDir)) {
        if (entry === 'LOCK' || entry === 'LOG.old' || entry.endsWith('.tmp')) continue
        const entryRel = path.join(relDir, entry)
        const entryAbs = path.join(dataDir, entryRel)
        let stat: fs.Stats
        try { stat = fs.statSync(entryAbs) } catch { continue }
        if (stat.isDirectory()) {
          collectDirRecursive(entryRel, maxFileBytes, maxDepth, depth + 1)
        } else if (stat.isFile() && stat.size <= maxFileBytes && totalCapturedBytes + stat.size <= MAX_TOTAL_BYTES) {
          files[entryRel] = fs.readFileSync(entryAbs).toString('base64')
          totalCapturedBytes += stat.size
        }
      }
    } catch {}
  }

  collectDirRecursive(path.join('Default', 'Local Storage', 'leveldb'), 2 * 1024 * 1024, 2)
  collectDirRecursive(path.join('Default', 'Session Storage'), 2 * 1024 * 1024, 2)
  collectDirRecursive(path.join('Default', 'IndexedDB'), 2 * 1024 * 1024, 4)
  collectDirRecursive(path.join('storage', 'default'), 2 * 1024 * 1024, 4)

  return zlib.gzipSync(Buffer.from(JSON.stringify({ profileId, capturedAt: new Date().toISOString(), files }), 'utf8'))
}

function restoreProfileSnapshot(profileId: string, compressed: Buffer): number {
  const raw = zlib.gunzipSync(compressed).toString('utf8')
  const parsed = JSON.parse(raw) as { files: Record<string, string> }
  const dataDir = getProfileDataDir(profileId)
  const canonicalDataDir = path.resolve(dataDir)
  let restoredCount = 0

  for (const [rel, b64] of Object.entries(parsed.files || {})) {
    const target = path.resolve(canonicalDataDir, rel)
    if (!target.startsWith(canonicalDataDir + path.sep)) {
      throw new Error(`Security rejection: unsafe restore path "${rel}"`)
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, Buffer.from(b64, 'base64'))
    restoredCount++
  }

  return restoredCount
}

/**
 * Zero-Config Central Server Cloud Vault Provider (antiprofiles.com/api/cloud-sync/*).
 * Stores client-side AES-256-GCM encrypted blobs so any logged-in user gets multi-PC sync
 * out of the box without configuring S3/R2 buckets.
 */
class CentralCloudStorageProvider implements CloudStorageProvider {
  name = 'antiprofiles-cloud'

  async uploadObject(key: string, data: Buffer): Promise<void> {
    const res = await centralApi.uploadCloudSnapshot({
      profileId: key.split('_v')[0] || 'unknown',
      remoteKey: key,
      versionNum: 1,
      ivHex: '',
      saltHex: '',
      authTagHex: '',
      dataBase64: data.toString('base64')
    })
    if (!res.success) {
      throw new Error(res.error || 'Central cloud upload failed')
    }
  }

  async downloadObject(key: string): Promise<Buffer> {
    const res = await centralApi.downloadCloudSnapshot(key)
    if (!res.success || !res.dataBase64) {
      throw new Error(res.error || `Central cloud snapshot not found: ${key}`)
    }
    return Buffer.from(res.dataBase64, 'base64')
  }

  async deleteObject(key: string): Promise<void> {
    await centralApi.deleteCloudSnapshot(key).catch(() => {})
  }
}

class CloudSyncEngine {
  private customProvider: CloudStorageProvider | null = createS3ProviderFromEnv()
  private centralProvider: CentralCloudStorageProvider = new CentralCloudStorageProvider()
  private localProvider: LocalVaultStorageProvider = new LocalVaultStorageProvider()
  private activeAutoSyncProfiles: Set<string> = new Set()

  private get provider(): CloudStorageProvider {
    if (this.customProvider) return this.customProvider
    if (centralApi.getSessionToken()) return this.centralProvider
    return this.localProvider
  }

  setProvider(provider: CloudStorageProvider): void {
    this.customProvider = provider
  }

  getProviderStatus(): { provider: string; s3Configured: boolean; centralCloudActive?: boolean } {
    const s3Configured = !!(process.env.ANTIPROFILES_S3_ENDPOINT && process.env.ANTIPROFILES_S3_BUCKET && process.env.ANTIPROFILES_S3_ACCESS_KEY)
    const centralCloudActive = !s3Configured && Boolean(centralApi.getSessionToken())
    return {
      provider: this.provider.name,
      s3Configured: s3Configured || centralCloudActive,
      centralCloudActive
    }
  }

  getAutoSyncConfig(): {
    enabled: boolean
    autoPullOnStart: boolean
    autoPushOnStop: boolean
    hasPassphrase: boolean
    provider: string
    s3Configured: boolean
  } {
    const db = getDatabase()
    const read = (key: string): string => {
      try {
        const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value?: string } | undefined
        return row?.value || ''
      } catch {
        return ''
      }
    }
    const status = this.getProviderStatus()
    return {
      enabled: read('cloud_auto_sync_enabled') === '1',
      autoPullOnStart: read('cloud_auto_pull_on_start') !== '0',
      autoPushOnStop: read('cloud_auto_push_on_stop') !== '0',
      hasPassphrase: Boolean(read('cloud_auto_sync_passphrase_enc')),
      provider: status.provider,
      s3Configured: status.s3Configured
    }
  }

  setAutoSyncConfig(input: {
    enabled?: boolean
    autoPullOnStart?: boolean
    autoPushOnStop?: boolean
    passphrase?: string
  }): ReturnType<CloudSyncEngine['getAutoSyncConfig']> {
    const db = getDatabase()
    const upsert = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
    if (typeof input.enabled === 'boolean') {
      upsert.run('cloud_auto_sync_enabled', input.enabled ? '1' : '0')
    }
    if (typeof input.autoPullOnStart === 'boolean') {
      upsert.run('cloud_auto_pull_on_start', input.autoPullOnStart ? '1' : '0')
    }
    if (typeof input.autoPushOnStop === 'boolean') {
      upsert.run('cloud_auto_push_on_stop', input.autoPushOnStop ? '1' : '0')
    }
    if (typeof input.passphrase === 'string' && input.passphrase.trim().length > 0) {
      if (input.passphrase.trim().length < 8) {
        throw new Error('Auto-sync encryption passphrase must be at least 8 characters.')
      }
      const encBuf = encryptPassword(input.passphrase.trim())
      upsert.run('cloud_auto_sync_passphrase_enc', encBuf.toString('base64'))
    }
    return this.getAutoSyncConfig()
  }

  private getStoredAutoSyncPassphrase(): string | null {
    try {
      const db = getDatabase()
      const row = db.prepare("SELECT value FROM settings WHERE key = 'cloud_auto_sync_passphrase_enc'").get() as { value?: string } | undefined
      if (!row?.value) return null
      return decryptPassword(Buffer.from(row.value, 'base64'))
    } catch {
      return null
    }
  }

  async autoPullIfEnabled(profileId: string): Promise<{ synced: boolean; restoredFiles?: number; versionNum?: number }> {
    const cfg = this.getAutoSyncConfig()
    if (!cfg.enabled || !cfg.autoPullOnStart) return { synced: false }
    const passphrase = this.getStoredAutoSyncPassphrase()
    if (!passphrase) return { synced: false }

    // 1. Check Central Cloud Server for newer cross-PC snapshots first when signed in
    if (!this.customProvider && centralApi.getSessionToken()) {
      try {
        const remoteList = await centralApi.listCloudSnapshots(profileId)
        if (remoteList.success && Array.isArray(remoteList.snapshots) && remoteList.snapshots.length > 0) {
          const newest = remoteList.snapshots[0]
          const localBackups = this.listBackups(profileId)
          const localTopVer = localBackups[0]?.versionNum || 0
          if (Number(newest.version_num || 0) >= localTopVer && newest.remote_key) {
            const dl = await centralApi.downloadCloudSnapshot(newest.remote_key)
            if (dl.success && dl.dataBase64 && dl.ivHex && dl.saltHex && dl.authTagHex && dl.sha256) {
              const aad = `${profileId}:v${dl.versionNum || newest.version_num || 1}`
              const compressed = decryptProfilePayload(
                Buffer.from(dl.dataBase64, 'base64'),
                passphrase,
                { ivHex: dl.ivHex, saltHex: dl.saltHex, authTagHex: dl.authTagHex, sha256: dl.sha256 },
                aad
              )
              const restoredFiles = restoreProfileSnapshot(profileId, compressed)
              logger.info('sync', `[AutoCloudSync] Cross-PC pull v${dl.versionNum} (${restoredFiles} files) from antiprofiles-cloud for ${profileId}`)
              return { synced: true, restoredFiles, versionNum: dl.versionNum }
            }
          }
        }
      } catch (err: any) {
        logger.warn('sync', `[AutoCloudSync] Remote cloud pull skipped for ${profileId}: ${err.message}`)
      }
    }

    // 2. Fallback to local/S3 tracked backups
    const backups = this.listBackups(profileId)
    if (!backups.length) return { synced: false }
    const latest = backups[0]
    try {
      const res = await this.restoreBackup(latest.id, passphrase)
      logger.info('sync', `[AutoCloudSync] Pulled v${res.versionNum} (${res.restoredFiles} files) before starting profile ${profileId}`)
      return { synced: true, restoredFiles: res.restoredFiles, versionNum: res.versionNum }
    } catch (err: any) {
      logger.warn('sync', `[AutoCloudSync] Auto-pull skipped for ${profileId}: ${err.message}`)
      return { synced: false }
    }
  }

  async autoPushIfEnabled(profileId: string): Promise<{ synced: boolean; versionNum?: number; sizeBytes?: number }> {
    if (this.activeAutoSyncProfiles.has(profileId)) return { synced: false }
    const cfg = this.getAutoSyncConfig()
    if (!cfg.enabled || !cfg.autoPushOnStop) return { synced: false }
    const passphrase = this.getStoredAutoSyncPassphrase()
    if (!passphrase) return { synced: false }

    this.activeAutoSyncProfiles.add(profileId)
    try {
      const meta = await this.backupProfile(profileId, passphrase, 'auto-sync')
      // Retain latest 10 encrypted versions per profile to prevent unbounded storage growth
      const all = this.listBackups(profileId)
      if (all.length > 10) {
        const db = getDatabase()
        for (const stale of all.slice(10)) {
          try {
            await this.provider.deleteObject(stale.remoteKey)
            db.prepare('DELETE FROM cloud_backups WHERE id = ?').run(stale.id)
          } catch {}
        }
      }
      logger.info('sync', `[AutoCloudSync] Pushed v${meta.versionNum} (${meta.sizeBytes} bytes) after stopping profile ${profileId}`)
      return { synced: true, versionNum: meta.versionNum, sizeBytes: meta.sizeBytes }
    } catch (err: any) {
      logger.warn('sync', `[AutoCloudSync] Auto-push failed for ${profileId}: ${err.message}`)
      return { synced: false }
    } finally {
      this.activeAutoSyncProfiles.delete(profileId)
    }
  }

  async backupProfile(profileId: string, passphrase: string, createdBy = 'user'): Promise<EncryptedArchiveMetadata> {
    const db = getDatabase()
    const last = db
      .prepare('SELECT MAX(version_num) as maxVer FROM cloud_backups WHERE profile_id = ?')
      .get(profileId) as { maxVer: number | null }
    const versionNum = (last?.maxVer || 0) + 1

    const compressed = serializeProfileSnapshot(profileId)
    const aad = `${profileId}:v${versionNum}`
    const encrypted = encryptProfilePayload(compressed, passphrase, aad)

    const id = uuidv4()
    const remoteKey = `${profileId}_v${versionNum}_${id.slice(0, 8)}.apenc`
    const activeProvider = this.provider
    if (activeProvider === this.centralProvider) {
      const up = await centralApi.uploadCloudSnapshot({
        profileId,
        remoteKey,
        versionNum,
        ivHex: encrypted.ivHex,
        saltHex: encrypted.saltHex,
        authTagHex: encrypted.authTagHex,
        dataBase64: encrypted.ciphertext.toString('base64')
      })
      if (!up.success) {
        // Fallback to local vault if central server is temporarily unreachable
        await this.localProvider.uploadObject(remoteKey, encrypted.ciphertext)
      }
    } else {
      await activeProvider.uploadObject(remoteKey, encrypted.ciphertext)
    }

    const now = new Date().toISOString()
    db.prepare(`
      INSERT INTO cloud_backups (id, profile_id, version_num, provider, remote_key, sha256, size_bytes, iv_hex, salt_hex, auth_tag_hex, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, profileId, versionNum, this.provider.name, remoteKey,
      encrypted.sha256, encrypted.ciphertext.length,
      encrypted.ivHex, encrypted.saltHex, encrypted.authTagHex,
      createdBy, now
    )

    logger.info('sync', `[CloudSync] Created E2E encrypted backup v${versionNum} for profile ${profileId} (${encrypted.ciphertext.length} bytes)`)
    return {
      id,
      profileId,
      versionNum,
      provider: this.provider.name,
      remoteKey,
      sha256: encrypted.sha256,
      sizeBytes: encrypted.ciphertext.length,
      ivHex: encrypted.ivHex,
      saltHex: encrypted.saltHex,
      authTagHex: encrypted.authTagHex,
      createdBy,
      createdAt: now
    }
  }

  listBackups(profileId: string): EncryptedArchiveMetadata[] {
    const db = getDatabase()
    const rows = db
      .prepare('SELECT * FROM cloud_backups WHERE profile_id = ? ORDER BY version_num DESC')
      .all(profileId) as any[]

    return rows.map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      versionNum: r.version_num,
      provider: r.provider,
      remoteKey: r.remote_key,
      sha256: r.sha256,
      sizeBytes: r.size_bytes,
      ivHex: r.iv_hex,
      saltHex: r.salt_hex,
      authTagHex: r.auth_tag_hex,
      createdBy: r.created_by,
      createdAt: r.created_at
    }))
  }

  async restoreBackup(backupId: string, passphrase: string): Promise<{ restoredFiles: number; profileId: string; versionNum: number }> {
    const db = getDatabase()
    const row = db.prepare('SELECT * FROM cloud_backups WHERE id = ?').get(backupId) as any
    if (!row) throw new Error(`Backup not found: ${backupId}`)

    const ciphertext = await this.provider.downloadObject(row.remote_key)
    const aad = `${row.profile_id}:v${row.version_num}`
    const compressed = decryptProfilePayload(
      ciphertext,
      passphrase,
      {
        ivHex: row.iv_hex,
        saltHex: row.salt_hex,
        authTagHex: row.auth_tag_hex,
        sha256: row.sha256
      },
      aad
    )

    const restoredFiles = restoreProfileSnapshot(row.profile_id, compressed)
    logger.info('sync', `[CloudSync] Restored backup v${row.version_num} (${restoredFiles} files) for profile ${row.profile_id}`)
    return { restoredFiles, profileId: row.profile_id, versionNum: row.version_num }
  }
}

export const cloudSyncEngine = new CloudSyncEngine()
