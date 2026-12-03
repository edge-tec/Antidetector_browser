// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Encrypted 1-Click Profile Transfer Bundle (.apbundle)
// Exports & imports a complete warmed-up profile (Fingerprint + Cookies
// + LocalStorage + IndexedDB + SessionStorage + Optional Proxy & 2FA Vault)
// protected with AES-256-GCM + scrypt + SHA-256 integrity verification.
// ──────────────────────────────────────────────────────────────────

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { v4 as uuidv4 } from 'uuid'
import { getDatabase } from '../database/connection'
import { getProfileDataDir, ensureProfileDataDir } from '../browser/chromium-resolver'
import { encryptPassword, decryptPassword } from '../security/encryption'
import { logger } from '../logging/logger'

export interface ExportBundleOptions {
  profileId: string
  passphrase: string
  outputPath: string
  includeProxy?: boolean
  includeVault?: boolean
}

export interface ExportBundleResult {
  filePath: string
  profileName: string
  filesIncluded: number
  vaultAccountsIncluded: number
  proxyIncluded: boolean
  sizeBytes: number
  sha256: string
}

export interface ImportBundleOptions {
  filePath: string
  passphrase: string
  newName?: string
}

export interface ImportBundleResult {
  profileId: string
  profileName: string
  filesRestored: number
  vaultAccountsRestored: number
  proxyRestored: boolean
}

const BUNDLE_AAD = 'antiprofiles:transfer-bundle:v1'

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Transfer bundle passphrase must be at least 6 characters.')
  }
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 })
}

function collectProfileFiles(profileId: string): Record<string, string> {
  const dataDir = getProfileDataDir(profileId)
  const files: Record<string, string> = {}
  const maxTotal = 28 * 1024 * 1024
  let usedBytes = 0

  const singleTargets = [
    'managed-cookies.json',
    'metadata.json',
    'settings.json',
    path.join('Default', 'Bookmarks'),
    path.join('Default', 'Preferences'),
    path.join('Default', 'Cookies'),
    path.join('Default', 'Network', 'Cookies'),
    path.join('Default', 'Login Data'),
    path.join('Default', 'Web Data'),
    'user.js',
    'prefs.js',
    'cookies.sqlite',
    'webappsstore.sqlite',
    'permissions.sqlite',
    'logins.json',
    'key4.db',
    'xulstore.json'
  ]

  for (const rel of singleTargets) {
    const abs = path.join(dataDir, rel)
    try {
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        const st = fs.statSync(abs)
        if (st.size <= 10 * 1024 * 1024 && usedBytes + st.size <= maxTotal) {
          files[rel] = fs.readFileSync(abs).toString('base64')
          usedBytes += st.size
        }
      }
    } catch {}
  }

  const walkDir = (relDir: string, maxFile: number, maxDepth: number, depth = 0): void => {
    if (depth > maxDepth || usedBytes >= maxTotal) return
    const absDir = path.join(dataDir, relDir)
    try {
      if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return
      for (const entry of fs.readdirSync(absDir)) {
        if (entry === 'LOCK' || entry === 'LOG.old' || entry.endsWith('.tmp')) continue
        const childRel = path.join(relDir, entry)
        const childAbs = path.join(dataDir, childRel)
        let st: fs.Stats
        try { st = fs.statSync(childAbs) } catch { continue }
        if (st.isDirectory()) {
          walkDir(childRel, maxFile, maxDepth, depth + 1)
        } else if (st.isFile() && st.size <= maxFile && usedBytes + st.size <= maxTotal) {
          files[childRel] = fs.readFileSync(childAbs).toString('base64')
          usedBytes += st.size
        }
      }
    } catch {}
  }

  walkDir(path.join('Default', 'Local Storage', 'leveldb'), 2 * 1024 * 1024, 2)
  walkDir(path.join('Default', 'Session Storage'), 2 * 1024 * 1024, 2)
  walkDir(path.join('Default', 'IndexedDB'), 2 * 1024 * 1024, 4)
  walkDir(path.join('storage', 'default'), 2 * 1024 * 1024, 4)

  return files
}

function safeDecryptField(val: any): string {
  if (!val) return ''
  try {
    const buf = Buffer.isBuffer(val) ? val : Buffer.from(String(val), 'base64')
    return decryptPassword(buf)
  } catch {
    return typeof val === 'string' ? val : ''
  }
}

function safeEncryptField(plain: string): string {
  if (!plain) return ''
  try {
    const enc = encryptPassword(plain)
    return Buffer.isBuffer(enc) ? enc.toString('base64') : String(enc)
  } catch {
    return Buffer.from(plain, 'utf8').toString('base64')
  }
}

export function exportProfileBundle(options: ExportBundleOptions): ExportBundleResult {
  const { profileId, passphrase, outputPath, includeProxy = true, includeVault = true } = options
  const db = getDatabase()
  const profileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(profileId) as any
  if (!profileRow) {
    throw new Error(`Profile not found: ${profileId}`)
  }

  let proxyPayload: any = null
  if (includeProxy && profileRow.proxy_id) {
    const p = db.prepare('SELECT * FROM proxies WHERE id = ?').get(profileRow.proxy_id) as any
    if (p) {
      proxyPayload = {
        name: p.name,
        type: p.type,
        host: p.host,
        port: p.port,
        username: p.username || '',
        password: safeDecryptField(p.encrypted_password),
        rotationUrl: p.rotation_url || '',
        country: p.country || '',
        city: p.city || '',
        timezone: p.timezone || ''
      }
    }
  }

  const vaultPayload: any[] = []
  if (includeVault) {
    try {
      const rows = db.prepare('SELECT * FROM profile_vault_accounts WHERE profile_id = ?').all(profileId) as any[]
      for (const v of rows) {
        vaultPayload.push({
          platform: v.platform || '',
          loginUrl: v.login_url || '',
          username: v.username || '',
          password: safeDecryptField(v.encrypted_password),
          totpSecret: safeDecryptField(v.encrypted_totp),
          notes: v.notes || ''
        })
      }
    } catch {}
  }

  const files = collectProfileFiles(profileId)
  const bundleBody = {
    format: 'antiprofiles-transfer-bundle',
    version: 1,
    exportedAt: new Date().toISOString(),
    profile: {
      name: profileRow.name,
      notes: profileRow.notes || '',
      os_type: profileRow.os_type || 'windows-10',
      browser_type: profileRow.browser_type || 'chrome',
      browser_version: profileRow.browser_version || '136.0.7103.92',
      user_agent: profileRow.user_agent || '',
      screen_width: profileRow.screen_width || 1920,
      screen_height: profileRow.screen_height || 1080,
      timezone: profileRow.timezone || 'America/New_York',
      language: profileRow.language || 'en-US',
      webrtc_mode: profileRow.webrtc_mode || 'altered',
      start_url: profileRow.start_url || '',
      fingerprint: profileRow.fingerprint || '{}'
    },
    proxy: proxyPayload,
    vaultAccounts: vaultPayload,
    files
  }

  const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(bundleBody), 'utf8'))
  const salt = crypto.randomBytes(32)
  const iv = crypto.randomBytes(12)
  const key = deriveKey(passphrase, salt)

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(BUNDLE_AAD, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()])
  const authTag = cipher.getAuthTag()
  const sha256 = crypto.createHash('sha256').update(ciphertext).digest('hex')

  const envelope = {
    magic: 'APBUNDLE_V1',
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    saltHex: salt.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    sha256,
    ciphertextB64: ciphertext.toString('base64')
  }

  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true })
  const outBuf = Buffer.from(JSON.stringify(envelope), 'utf8')
  fs.writeFileSync(outputPath, outBuf)

  logger.info('sync', `[ProfileTransfer] Exported "${profileRow.name}" (${Object.keys(files).length} files, ${outBuf.length} bytes) -> ${outputPath}`)
  return {
    filePath: outputPath,
    profileName: profileRow.name,
    filesIncluded: Object.keys(files).length,
    vaultAccountsIncluded: vaultPayload.length,
    proxyIncluded: !!proxyPayload,
    sizeBytes: outBuf.length,
    sha256
  }
}

export function importProfileBundle(options: ImportBundleOptions): ImportBundleResult {
  const { filePath, passphrase, newName } = options
  if (!fs.existsSync(filePath)) {
    throw new Error(`Bundle file not found: ${filePath}`)
  }

  const envelope = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  if (envelope?.magic !== 'APBUNDLE_V1' || !envelope.ciphertextB64) {
    throw new Error('Invalid or unsupported .apbundle file format.')
  }

  const ciphertext = Buffer.from(envelope.ciphertextB64, 'base64')
  const actualHash = crypto.createHash('sha256').update(ciphertext).digest('hex')
  if (actualHash !== envelope.sha256) {
    throw new Error('Bundle integrity check failed (SHA-256 mismatch — file corrupted or tampered).')
  }

  const salt = Buffer.from(envelope.saltHex, 'hex')
  const iv = Buffer.from(envelope.ivHex, 'hex')
  const authTag = Buffer.from(envelope.authTagHex, 'hex')
  const key = deriveKey(passphrase, salt)

  let compressed: Buffer
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.from(BUNDLE_AAD, 'utf8'))
    decipher.setAuthTag(authTag)
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  } catch {
    throw new Error('Decryption failed: incorrect passphrase.')
  }

  const bundle = JSON.parse(zlib.gunzipSync(compressed).toString('utf8'))
  const pData = bundle.profile || {}
  const db = getDatabase()
  const now = new Date().toISOString()

  let importedProxyId: string | null = null
  if (bundle.proxy && bundle.proxy.host && bundle.proxy.port) {
    try {
      importedProxyId = uuidv4()
      const encPass = bundle.proxy.password ? encryptPassword(bundle.proxy.password) : null
      db.prepare(`
        INSERT INTO proxies (id, name, type, host, port, username, encrypted_password, country, city, timezone, rotation_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        importedProxyId,
        `${bundle.proxy.name || bundle.proxy.host} (Transferred)`,
        bundle.proxy.type || 'socks5',
        bundle.proxy.host,
        Number(bundle.proxy.port),
        bundle.proxy.username || '',
        encPass,
        bundle.proxy.country || '',
        bundle.proxy.city || '',
        bundle.proxy.timezone || '',
        bundle.proxy.rotationUrl || '',
        now,
        now
      )
    } catch {
      importedProxyId = null
    }
  }

  const newProfileId = uuidv4()
  const finalName = (newName && newName.trim()) ? newName.trim() : `${pData.name || 'Imported Profile'} (Transferred)`
  const fpStr = typeof pData.fingerprint === 'string' ? pData.fingerprint : JSON.stringify(pData.fingerprint || {})

  db.prepare(`
    INSERT INTO profiles (
      id, name, notes, os_type, browser_type, browser_version, user_agent,
      screen_width, screen_height, timezone, language, webrtc_mode,
      proxy_id, start_url, fingerprint, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newProfileId,
    finalName,
    pData.notes || '',
    pData.os_type || 'windows-10',
    pData.browser_type || 'chrome',
    pData.browser_version || '136.0.7103.92',
    pData.user_agent || '',
    Number(pData.screen_width || 1920),
    Number(pData.screen_height || 1080),
    pData.timezone || 'America/New_York',
    pData.language || 'en-US',
    pData.webrtc_mode || 'altered',
    importedProxyId,
    pData.start_url || '',
    fpStr,
    now,
    now
  )

  // Restore profile data directory safely with canonical path containment check
  const dataDir = ensureProfileDataDir(newProfileId)
  const canonicalRoot = path.resolve(dataDir)
  let filesRestored = 0
  for (const [rel, b64] of Object.entries(bundle.files || {})) {
    const target = path.resolve(canonicalRoot, rel)
    if (!target.startsWith(canonicalRoot + path.sep)) {
      throw new Error(`Security rejection: unsafe bundle path "${rel}"`)
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, Buffer.from(String(b64), 'base64'))
    filesRestored++
  }

  let vaultAccountsRestored = 0
  if (Array.isArray(bundle.vaultAccounts) && bundle.vaultAccounts.length > 0) {
    for (const v of bundle.vaultAccounts) {
      try {
        db.prepare(`
          INSERT INTO profile_vault_accounts (id, profile_id, platform, login_url, username, encrypted_password, encrypted_totp, notes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          uuidv4(),
          newProfileId,
          v.platform || 'Imported Account',
          v.loginUrl || '',
          v.username || '',
          safeEncryptField(v.password || ''),
          safeEncryptField(v.totpSecret || ''),
          v.notes || '',
          now,
          now
        )
        vaultAccountsRestored++
      } catch {}
    }
  }

  logger.info('sync', `[ProfileTransfer] Imported "${finalName}" (${newProfileId}): ${filesRestored} files, ${vaultAccountsRestored} vault accounts`)
  return {
    profileId: newProfileId,
    profileName: finalName,
    filesRestored,
    vaultAccountsRestored,
    proxyRestored: !!importedProxyId
  }
}
