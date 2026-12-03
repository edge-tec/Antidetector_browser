// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Agency Bulk Profile Engine
// CSV / TSV Batch Profile Importer (up to 500 profiles) +
// Bulk Start, Bulk Stop, Bulk Proxy Assign, Bulk Move Group, Bulk Delete
// ──────────────────────────────────────────────────────────────────

import { profileRepo } from '../database/repositories/profile.repo'
import { proxyRepo } from '../database/repositories/proxy.repo'
import { groupRepo } from '../database/repositories/group.repo'
import { profileManager } from '../browser/profile-manager'
import { ProxyType } from '../database/models'
import { logger } from '../logging/logger'

export interface BatchProfileRow {
  name: string
  osType?: string
  browserType?: string
  group?: string
  proxy?: string
  startUrl?: string
  tags?: string[]
  notes?: string
}

export interface BatchImportResult {
  total: number
  created: number
  failed: number
  createdIds: string[]
  errors: Array<{ row: number; name: string; error: string }>
}

export interface BulkActionResult {
  total: number
  succeeded: number
  failed: number
  errors: Array<{ profileId: string; error: string }>
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

function normalizeOsType(raw?: string): string {
  const v = String(raw || '').trim().toLowerCase()
  if (!v) return 'windows-11'
  if (v.includes('mac') && v.includes('intel')) return 'macos-intel'
  if (v.includes('mac') || v.includes('osx')) return 'macos-arm'
  if (v.includes('linux') || v.includes('ubuntu')) return 'linux'
  if (v.includes('android')) return 'android'
  if (v.includes('ios') || v.includes('iphone')) return 'ios'
  if (v.includes('10')) return 'windows-10'
  return 'windows-11'
}

function normalizeBrowserType(raw?: string): 'chrome' | 'firefox' | 'camoufox' {
  const v = String(raw || '').trim().toLowerCase()
  if (v.includes('camoufox')) return 'camoufox'
  if (v.includes('firefox') || v.includes('gecko')) return 'firefox'
  return 'chrome'
}

function parseProxySpec(raw: string): { type: ProxyType; host: string; port: number; username?: string; password?: string } | null {
  const clean = raw.trim()
  if (!clean || clean.toLowerCase() === 'direct' || clean.toLowerCase() === 'none') return null

  // Format 1: scheme://user:pass@host:port or scheme://host:port
  if (clean.includes('://')) {
    try {
      const u = new URL(clean)
      const proto = u.protocol.replace(':', '').toLowerCase()
      const type: ProxyType =
        proto === 'socks5' || proto === 'socks5h' ? 'socks5'
          : proto === 'socks4' ? 'socks4'
            : proto === 'https' ? 'https'
              : 'http'
      const port = Number(u.port) || (type === 'https' ? 443 : type.startsWith('socks') ? 1080 : 8080)
      if (!u.hostname) return null
      return {
        type,
        host: u.hostname,
        port,
        username: decodeURIComponent(u.username || ''),
        password: decodeURIComponent(u.password || '')
      }
    } catch {
      return null
    }
  }

  // Format 2: host:port:user:pass or host:port
  const parts = clean.split(':')
  if (parts.length >= 2) {
    const host = parts[0].trim()
    const port = Number(parts[1].trim())
    if (!host || !Number.isFinite(port) || port <= 0) return null
    return {
      type: 'http',
      host,
      port,
      username: parts[2]?.trim() || '',
      password: parts.slice(3).join(':').trim() || ''
    }
  }

  return null
}

/**
 * Parse CSV or TSV text into structured profile rows.
 * Supported headers (case-insensitive): name, os/osType, browser/browserType, group/folder, proxy/proxyUrl, start_url/startUrl, tags, notes
 */
export function parseBatchProfileCsv(csvText: string): BatchProfileRow[] {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  if (lines.length === 0) return []

  const firstLine = lines[0]
  const delimiter = firstLine.includes('\t') ? '\t' : ','
  const firstCols = splitCsvLine(firstLine, delimiter).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''))
  const hasHeader = firstCols.some((h) => ['name', 'profilename', 'proxy', 'os', 'ostype', 'browser', 'group', 'starturl'].includes(h))

  const headerMap = hasHeader
    ? firstCols
    : ['name', 'ostype', 'browsertype', 'group', 'proxy', 'starturl', 'tags', 'notes']

  const dataLines = hasHeader ? lines.slice(1) : lines
  const rows: BatchProfileRow[] = []

  for (let idx = 0; idx < dataLines.length; idx++) {
    const cols = splitCsvLine(dataLines[idx], delimiter)
    const get = (...keys: string[]): string => {
      for (const k of keys) {
        const colIdx = headerMap.indexOf(k)
        if (colIdx !== -1 && cols[colIdx] !== undefined) return cols[colIdx].trim()
      }
      return ''
    }

    const name = get('name', 'profilename', 'title') || `Batch Profile #${idx + 1}`
    const tagsRaw = get('tags', 'labels')
    rows.push({
      name,
      osType: get('ostype', 'os', 'platform'),
      browserType: get('browsertype', 'browser', 'engine', 'kernel'),
      group: get('group', 'groupname', 'folder'),
      proxy: get('proxy', 'proxyurl', 'proxystring'),
      startUrl: get('starturl', 'url', 'homepage'),
      tags: tagsRaw ? tagsRaw.split(/[;|]/).map((t) => t.trim()).filter(Boolean) : [],
      notes: get('notes', 'note', 'memo', 'account')
    })
  }

  return rows
}

/**
 * Batch-create up to 500 isolated profiles from CSV/TSV with auto group & proxy resolution.
 */
export function importProfilesFromCsv(csvText: string, userId?: string): BatchImportResult {
  const rows = parseBatchProfileCsv(csvText).slice(0, 500)
  const existingGroups = new Map(groupRepo.getAll().map((g) => [g.name.toLowerCase(), g.id]))
  const existingProxies = new Map(
    proxyRepo.getAll().map((p) => [`${p.type}://${p.host}:${p.port}:${p.username || ''}`, p.id])
  )

  const createdIds: string[] = []
  const errors: Array<{ row: number; name: string; error: string }> = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    try {
      let groupId: string | null = null
      if (row.group) {
        const key = row.group.toLowerCase()
        if (existingGroups.has(key)) {
          groupId = existingGroups.get(key)!
        } else {
          const createdGroup = groupRepo.create({ name: row.group })
          existingGroups.set(key, createdGroup.id)
          groupId = createdGroup.id
        }
      }

      let proxyId: string | null = null
      if (row.proxy) {
        const parsed = parseProxySpec(row.proxy)
        if (parsed) {
          const pKey = `${parsed.type}://${parsed.host}:${parsed.port}:${parsed.username || ''}`
          if (existingProxies.has(pKey)) {
            proxyId = existingProxies.get(pKey)!
          } else {
            const createdProxy = proxyRepo.create({
              name: `${parsed.host}:${parsed.port}`,
              type: parsed.type,
              host: parsed.host,
              port: parsed.port,
              username: parsed.username || '',
              password: parsed.password || ''
            })
            existingProxies.set(pKey, createdProxy.id)
            proxyId = createdProxy.id
          }
        }
      }

      const osType = normalizeOsType(row.osType)
      const browserType = normalizeBrowserType(row.browserType)
      const created = profileManager.createProfile(
        {
          name: row.name,
          osType,
          browserType,
          groupId,
          proxyId,
          startUrl: row.startUrl || '',
          tags: row.tags || [],
          notes: row.notes || ''
        },
        userId
      )
      createdIds.push(created.id)
    } catch (err: any) {
      errors.push({ row: i + 1, name: row.name, error: err?.message || 'Failed to create profile' })
    }
  }

  logger.info('profile', `[BulkImport] Imported ${createdIds.length}/${rows.length} profiles from CSV (${errors.length} failed)`)
  return {
    total: rows.length,
    created: createdIds.length,
    failed: errors.length,
    createdIds,
    errors
  }
}

export async function bulkStartProfiles(profileIds: string[], concurrency = 3): Promise<BulkActionResult> {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)))
  const errors: Array<{ profileId: string; error: string }> = []
  let succeeded = 0
  const maxParallel = Math.max(1, Math.min(concurrency, 8))

  for (let i = 0; i < uniqueIds.length; i += maxParallel) {
    const batch = uniqueIds.slice(i, i + maxParallel)
    await Promise.all(
      batch.map(async (id) => {
        try {
          await profileManager.startProfile(id)
          succeeded++
        } catch (err: any) {
          errors.push({ profileId: id, error: err?.message || 'Start failed' })
        }
      })
    )
  }

  return { total: uniqueIds.length, succeeded, failed: errors.length, errors }
}

export async function bulkStopProfiles(profileIds: string[]): Promise<BulkActionResult> {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)))
  const errors: Array<{ profileId: string; error: string }> = []
  let succeeded = 0

  await Promise.all(
    uniqueIds.map(async (id) => {
      try {
        await profileManager.stopProfile(id)
        succeeded++
      } catch (err: any) {
        errors.push({ profileId: id, error: err?.message || 'Stop failed' })
      }
    })
  )

  return { total: uniqueIds.length, succeeded, failed: errors.length, errors }
}

export function bulkAssignProxy(profileIds: string[], proxyId: string | null): BulkActionResult {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)))
  const errors: Array<{ profileId: string; error: string }> = []
  let succeeded = 0

  for (const id of uniqueIds) {
    try {
      const updated = profileRepo.update(id, { proxyId })
      if (!updated) throw new Error('Profile not found')
      succeeded++
    } catch (err: any) {
      errors.push({ profileId: id, error: err?.message || 'Update failed' })
    }
  }

  return { total: uniqueIds.length, succeeded, failed: errors.length, errors }
}

export function bulkMoveGroup(profileIds: string[], groupId: string | null): BulkActionResult {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)))
  const errors: Array<{ profileId: string; error: string }> = []
  let succeeded = 0

  for (const id of uniqueIds) {
    try {
      const updated = profileRepo.update(id, { groupId })
      if (!updated) throw new Error('Profile not found')
      succeeded++
    } catch (err: any) {
      errors.push({ profileId: id, error: err?.message || 'Move failed' })
    }
  }

  return { total: uniqueIds.length, succeeded, failed: errors.length, errors }
}

export async function bulkDeleteProfiles(profileIds: string[]): Promise<BulkActionResult> {
  const uniqueIds = Array.from(new Set(profileIds.filter(Boolean)))
  const errors: Array<{ profileId: string; error: string }> = []
  let succeeded = 0

  for (const id of uniqueIds) {
    try {
      await profileManager.stopProfile(id).catch(() => {})
      profileRepo.delete(id)
      succeeded++
    } catch (err: any) {
      errors.push({ profileId: id, error: err?.message || 'Delete failed' })
    }
  }

  return { total: uniqueIds.length, succeeded, failed: errors.length, errors }
}
