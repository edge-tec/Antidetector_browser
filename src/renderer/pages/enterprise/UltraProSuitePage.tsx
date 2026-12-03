import React, { useEffect, useState } from 'react'

interface Props {
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void
}

export const UltraProSuitePage: React.FC<Props> = ({ showToast }) => {
  const [activeTab, setActiveTab] = useState<
    'cookie-robot' | 'vault' | 'stealth' | 'bulk-proxy' | 'power-tools' | 'bulk-sync' | 'rpa-cron' | 'proxy-store'
  >('cookie-robot')
  const [profiles, setProfiles] = useState<any[]>([])
  const [groupsList, setGroupsList] = useState<any[]>([])
  const [selectedProfileId, setSelectedProfileId] = useState<string>('')

  // Phase 8: Built-in Proxy Marketplace (Reseller Store) State
  const [storePackages, setStorePackages] = useState<any[]>([])
  const [storeOrders, setStoreOrders] = useState<any[]>([])
  const [storeCountries, setStoreCountries] = useState<string[]>(['US', 'GB', 'DE', 'CA', 'NL', 'FR', 'SG', 'AU', 'JP', 'BR'])
  const [storeWalletUsd, setStoreWalletUsd] = useState<number>(0)
  const [storeCountry, setStoreCountry] = useState<string>('US')
  const [storeProtocol, setStoreProtocol] = useState<'socks5' | 'http'>('socks5')
  const [buyingPkgId, setBuyingPkgId] = useState<string>('')

  // Phase 6: Agency Bulk Actions, CSV Batch Importer, Auto Cloud Sync, RPA Templates & Cron Scheduler
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([])
  const [bulkProxyAssignId, setBulkProxyAssignId] = useState<string>('')
  const [bulkGroupAssignId, setBulkGroupAssignId] = useState<string>('')
  const [bulkBusy, setBulkBusy] = useState<boolean>(false)
  const [csvBatchText, setCsvBatchText] = useState<string>(
    'name,os,browser,group,proxy,start_url,tags,notes\nFB Ad Buyer #01,windows-11,chrome,MediaBuyers,,https://www.facebook.com,fb;ads,Warmup account 1\nTikTok Shop #02,macos-arm,camoufox,TikTokTeam,,https://www.tiktok.com,tiktok;shop,US store profile'
  )
  const [importingCsv, setImportingCsv] = useState<boolean>(false)

  const [autoSyncCfg, setAutoSyncCfg] = useState<{
    enabled: boolean
    autoPullOnStart: boolean
    autoPushOnStop: boolean
    hasPassphrase: boolean
    provider: string
    s3Configured: boolean
  }>({
    enabled: false,
    autoPullOnStart: true,
    autoPushOnStop: true,
    hasPassphrase: false,
    provider: 'local-vault',
    s3Configured: false
  })
  const [autoSyncPassphrase, setAutoSyncPassphrase] = useState<string>('')
  const [savingAutoSync, setSavingAutoSync] = useState<boolean>(false)

  const [rpaTemplates, setRpaTemplates] = useState<any[]>([])
  const [rpaSchedules, setRpaSchedules] = useState<any[]>([])
  const [runningTplId, setRunningTplId] = useState<string>('')
  const [schedName, setSchedName] = useState<string>('')
  const [schedTemplateId, setSchedTemplateId] = useState<string>('tpl_google_warmup')
  const [schedCron, setSchedCron] = useState<string>('0 9 * * *')
  const [schedAutoLaunch, setSchedAutoLaunch] = useState<boolean>(true)
  const [schedAutoStop, setSchedAutoStop] = useState<boolean>(true)
  const [savingSchedule, setSavingSchedule] = useState<boolean>(false)

  // Power Tools State (Humanized Smart Paste, Encrypted Profile Transfer, Mobile Proxy Rotate, Dev SDK)
  const [humanText, setHumanText] = useState<string>('')
  const [humanSpeed, setHumanSpeed] = useState<'natural' | 'fast' | 'careful'>('natural')
  const [humanTypos, setHumanTypos] = useState<boolean>(true)
  const [humanEnter, setHumanEnter] = useState<boolean>(false)
  const [typingNow, setTypingNow] = useState<boolean>(false)

  const [transferPassphrase, setTransferPassphrase] = useState<string>('')
  const [transferIncludeProxy, setTransferIncludeProxy] = useState<boolean>(true)
  const [transferIncludeVault, setTransferIncludeVault] = useState<boolean>(true)
  const [importNewName, setImportNewName] = useState<string>('')
  const [transferBusy, setTransferBusy] = useState<boolean>(false)

  const [proxiesList, setProxiesList] = useState<any[]>([])
  const [selectedProxyId, setSelectedProxyId] = useState<string>('')
  const [mobileRotationUrl, setMobileRotationUrl] = useState<string>('')
  const [autoRotateOnLaunch, setAutoRotateOnLaunch] = useState<boolean>(false)
  const [rotatingProxy, setRotatingProxy] = useState<boolean>(false)

  const [sdkLang, setSdkLang] = useState<'playwright' | 'puppeteer' | 'selenium'>('playwright')
  const [sdkSnippets, setSdkSnippets] = useState<Record<string, string>>({})

  // Bulk Proxy & Fraud Score State
  const [bulkProxyText, setBulkProxyText] = useState<string>('')
  const [bulkProxyProtocol, setBulkProxyProtocol] = useState<string>('socks5')
  const [importingProxies, setImportingProxies] = useState(false)
  const [fraudIpInput, setFraudIpInput] = useState<string>('')
  const [fraudReport, setFraudReport] = useState<any>(null)
  const [checkingFraud, setCheckingFraud] = useState(false)

  // Cookie Robot State
  const [presets, setPresets] = useState<any[]>([])
  const [customUrls, setCustomUrls] = useState<string>('https://www.wikipedia.org\nhttps://www.bbc.com\nhttps://www.imdb.com')
  const [robotRuns, setRobotRuns] = useState<any[]>([])
  const [runningRobot, setRunningRobot] = useState(false)

  // 2FA Vault State
  const [vaultAccounts, setVaultAccounts] = useState<any[]>([])
  const [platform, setPlatform] = useState('')
  const [loginUrl, setLoginUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [totpSecret, setTotpSecret] = useState('')

  // Stealth Audit & Live Verifier State
  const [auditReport, setAuditReport] = useState<any>(null)
  const [auditing, setAuditing] = useState(false)
  const [liveStealthResult, setLiveStealthResult] = useState<any>(null)
  const [verifyingLive, setVerifyingLive] = useState(false)

  const api = (window as any).api

  useEffect(() => {
    ;(async () => {
      try {
        const profs = await api?.getProfiles?.()
        const list = Array.isArray(profs) ? profs : profs?.profiles || []
        setProfiles(list)
        if (list.length > 0 && !selectedProfileId) setSelectedProfileId(list[0].id)
      } catch {}

      try {
        const pr = await api?.ultraPro?.getCookieRobotPresets?.()
        if (pr?.presets) setPresets(pr.presets)
      } catch {}

      try {
        const px = await api?.getProxies?.()
        const pxList = Array.isArray(px) ? px : px?.proxies || px?.data || []
        setProxiesList(pxList)
        if (pxList.length > 0) {
          setSelectedProxyId(pxList[0].id)
          setMobileRotationUrl(pxList[0].rotationUrl || pxList[0].rotation_url || '')
          setAutoRotateOnLaunch(Boolean(pxList[0].autoRotateOnLaunch || pxList[0].auto_rotate_on_launch))
        }
      } catch {}

      try {
        const gr = await api?.getGroups?.()
        const grList = Array.isArray(gr) ? gr : gr?.data || gr?.groups || []
        setGroupsList(grList)
      } catch {}

      try {
        const asRes = await api?.ultraPro?.getAutoSyncConfig?.()
        if (asRes?.success && asRes.config) setAutoSyncCfg(asRes.config)
      } catch {}

      try {
        const tplRes = await api?.ultraPro?.listRpaTemplates?.()
        if (tplRes?.success && Array.isArray(tplRes.templates)) setRpaTemplates(tplRes.templates)
      } catch {}

      try {
        const schRes = await api?.ultraPro?.listRpaSchedules?.()
        if (schRes?.success && Array.isArray(schRes.tasks)) setRpaSchedules(schRes.tasks)
      } catch {}

      try {
        const pkgRes = await api?.ultraPro?.getProxyStorePackages?.()
        if (pkgRes?.success) {
          if (Array.isArray(pkgRes.packages)) setStorePackages(pkgRes.packages)
          if (Array.isArray(pkgRes.countries) && pkgRes.countries.length) setStoreCountries(pkgRes.countries)
          if (typeof pkgRes.walletBalanceUsd === 'number') setStoreWalletUsd(pkgRes.walletBalanceUsd)
        }
        const ordRes = await api?.ultraPro?.getProxyStoreOrders?.()
        if (ordRes?.success) {
          if (Array.isArray(ordRes.orders)) setStoreOrders(ordRes.orders)
          if (typeof ordRes.walletBalanceUsd === 'number') setStoreWalletUsd(ordRes.walletBalanceUsd)
        }
      } catch {}
    })()
  }, [])

  const refreshRuns = async (pid?: string) => {
    const res = await api?.ultraPro?.getCookieRobotRuns?.(pid || undefined)
    if (res?.runs) setRobotRuns(res.runs)
  }

  const refreshVault = async (pid?: string) => {
    const res = await api?.ultraPro?.listVaultAccounts?.(pid || undefined)
    if (res?.accounts) setVaultAccounts(res.accounts)
  }

  useEffect(() => {
    refreshRuns(selectedProfileId)
    refreshVault(selectedProfileId)
    ;(async () => {
      try {
        const res = await api?.ultraPro?.getSdkSnippets?.(selectedProfileId)
        if (res?.snippets) setSdkSnippets(res.snippets)
      } catch {}
    })()
  }, [selectedProfileId])

  // Auto-refresh live 6-digit TOTP codes every 5 seconds while on Vault tab
  useEffect(() => {
    if (activeTab !== 'vault') return
    const timer = setInterval(() => refreshVault(selectedProfileId), 5000)
    return () => clearInterval(timer)
  }, [activeTab, selectedProfileId])

  const handleRunCookieRobot = async () => {
    if (!selectedProfileId) return showToast('Select a profile first', 'error')
    const urls = customUrls.split(/\r?\n/).map((u) => u.trim()).filter(Boolean)
    if (urls.length === 0) return showToast('Enter at least one URL', 'error')
    setRunningRobot(true)
    try {
      const res = await api.ultraPro.runCookieRobot({ profileId: selectedProfileId, urls, scrollSteps: 3, clickInternalLinks: true })
      if (res?.success) {
        showToast(`Cookie Robot completed! Visited ${res.run.urlsVisited} sites (+${res.run.cookiesGained} cookies)`, 'success')
        refreshRuns(selectedProfileId)
      } else {
        showToast(res?.error || 'Cookie Robot failed', 'error')
      }
    } catch (err: any) {
      showToast(err.message || 'Cookie Robot error', 'error')
    } finally {
      setRunningRobot(false)
    }
  }

  const handleRunBatchCookieRobot = async () => {
    const allIds = profiles.map((p) => p.id).filter(Boolean)
    if (allIds.length === 0) return showToast('No profiles available for batch warm-up', 'error')
    const urls = customUrls.split(/\r?\n/).map((u) => u.trim()).filter(Boolean)
    if (urls.length === 0) return showToast('Enter at least one URL', 'error')
    setRunningRobot(true)
    try {
      const res = await api.ultraPro.runBatchCookieRobot({ profileIds: allIds.slice(0, 15), urls, concurrency: 3, scrollSteps: 3 })
      if (res?.success) {
        showToast(`Batch Warm-Up done! ${res.succeeded}/${res.totalProfiles} profiles warmed up.`, 'success')
        refreshRuns(selectedProfileId)
      } else {
        showToast(res?.error || 'Batch Cookie Robot failed', 'error')
      }
    } catch (err: any) {
      showToast(err.message || 'Batch Cookie Robot error', 'error')
    } finally {
      setRunningRobot(false)
    }
  }

  const handleAutoFillVault = async (id: string) => {
    try {
      const res = await api.ultraPro.autoFillVaultAccount(id)
      if (res?.success) {
        const filled = [
          res.filledUsername && 'Username',
          res.filledPassword && 'Password',
          res.filledTotp && `2FA (${res.totpCode})`
        ].filter(Boolean)
        showToast(
          filled.length > 0 ? `Auto-filled: ${filled.join(', ')}` : 'Browser opened (focus login inputs and click again)',
          'success'
        )
      } else {
        showToast(res?.error || 'Auto-fill failed', 'error')
      }
    } catch (err: any) {
      showToast(err.message || 'Auto-fill error', 'error')
    }
  }

  const handleSaveVault = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedProfileId || !platform || !username) {
      return showToast('Profile, Platform, and Username are required', 'error')
    }
    const res = await api.ultraPro.upsertVaultAccount({
      profileId: selectedProfileId,
      platform,
      loginUrl,
      username,
      password,
      totpSecret
    })
    if (res?.success) {
      showToast('Account & 2FA TOTP saved securely!', 'success')
      setPlatform('')
      setLoginUrl('')
      setUsername('')
      setPassword('')
      setTotpSecret('')
      refreshVault(selectedProfileId)
    } else {
      showToast(res?.error || 'Failed to save account', 'error')
    }
  }

  const handleCopyTotp = (code: string) => {
    navigator.clipboard.writeText(code)
    showToast(`2FA Code ${code} copied!`, 'success')
  }

  const handleRevealPassword = async (id: string) => {
    const res = await api.ultraPro.revealVaultPassword(id)
    if (res?.success && res.password) {
      navigator.clipboard.writeText(res.password)
      showToast('Password copied to clipboard!', 'success')
    } else {
      showToast(res?.error || 'No password saved', 'info')
    }
  }

  const handleDeleteVault = async (id: string) => {
    await api.ultraPro.deleteVaultAccount(id)
    showToast('Account removed from vault', 'info')
    refreshVault(selectedProfileId)
  }

  const handleRunStealthAudit = async () => {
    if (!selectedProfileId) return showToast('Select a profile first', 'error')
    setAuditing(true)
    try {
      const res = await api.ultraPro.auditProfileStealth(selectedProfileId)
      if (res?.success) {
        setAuditReport(res.report)
        showToast(`Stealth Score: ${res.report.score}/100 (Grade ${res.report.grade})`, 'success')
      } else {
        showToast(res?.error || 'Audit failed', 'error')
      }
    } finally {
      setAuditing(false)
    }
  }

  const handleImportBulkProxies = async () => {
    if (!bulkProxyText.trim()) return showToast('Paste at least one proxy line first', 'error')
    setImportingProxies(true)
    try {
      const res = await api.ultraPro.importBulkProxies(bulkProxyText, bulkProxyProtocol)
      if (res?.success) {
        showToast(`Imported ${res.importedCount} proxies (${res.duplicatesRemoved} duplicates skipped, ${res.invalidCount} invalid)`, 'success')
        setBulkProxyText('')
      } else {
        showToast(res?.error || 'Bulk import failed', 'error')
      }
    } finally {
      setImportingProxies(false)
    }
  }

  const handleCheckFraudScore = async () => {
    if (!fraudIpInput.trim()) return showToast('Enter an IP address or proxy host', 'error')
    setCheckingFraud(true)
    try {
      const res = await api.ultraPro.checkIpFraudScore(fraudIpInput.trim())
      if (res?.success) {
        setFraudReport(res.report)
        showToast(`Fraud Score: ${res.report.fraudScore}/100 (${res.report.category})`, res.report.fraudScore <= 35 ? 'success' : 'error')
      } else {
        showToast(res?.error || 'Fraud check failed', 'error')
      }
    } finally {
      setCheckingFraud(false)
    }
  }

  const handleHumanType = async () => {
    if (!selectedProfileId) return showToast('Select a running profile first', 'error')
    if (!humanText.trim()) return showToast('Enter or paste text to type like a human', 'error')
    const speedMap = {
      fast: { minDelayMs: 28, maxDelayMs: 75 },
      natural: { minDelayMs: 48, maxDelayMs: 135 },
      careful: { minDelayMs: 85, maxDelayMs: 210 }
    }[humanSpeed]
    setTypingNow(true)
    try {
      const res = await api.ultraPro.humanTypeIntoProfile({
        profileId: selectedProfileId,
        text: humanText,
        ...speedMap,
        typoRate: humanTypos ? 0.025 : 0,
        pressEnter: humanEnter
      })
      if (res?.success) {
        showToast(`Typed ${res.result.typedChars} chars like human (${res.result.typosSimulated} natural self-corrections)`, 'success')
      } else {
        showToast(res?.error || 'Humanized typing failed', 'error')
      }
    } finally {
      setTypingNow(false)
    }
  }

  const handleExportBundle = async () => {
    if (!selectedProfileId) return showToast('Select a profile to export', 'error')
    if (transferPassphrase.length < 6) return showToast('Enter an encryption passphrase (min 6 chars)', 'error')
    setTransferBusy(true)
    try {
      const res = await api.ultraPro.exportProfileBundle({
        profileId: selectedProfileId,
        passphrase: transferPassphrase,
        includeProxy: transferIncludeProxy,
        includeVault: transferIncludeVault
      })
      if (res?.canceled) return
      if (res?.success) {
        showToast(`Exported "${res.profileName}" (${res.filesIncluded} session files, ${res.vaultAccountsIncluded} 2FA accounts)`, 'success')
      } else {
        showToast(res?.error || 'Export failed', 'error')
      }
    } finally {
      setTransferBusy(false)
    }
  }

  const handleImportBundle = async () => {
    if (transferPassphrase.length < 6) return showToast('Enter the bundle passphrase (min 6 chars)', 'error')
    setTransferBusy(true)
    try {
      const res = await api.ultraPro.importProfileBundle({
        passphrase: transferPassphrase,
        newName: importNewName.trim() || undefined
      })
      if (res?.canceled) return
      if (res?.success) {
        showToast(`Imported "${res.profileName}" (${res.filesRestored} files, ${res.vaultAccountsRestored} 2FA accounts)!`, 'success')
        const profs = await api?.getProfiles?.()
        const list = Array.isArray(profs) ? profs : profs?.profiles || []
        setProfiles(list)
        if (res.profileId) setSelectedProfileId(res.profileId)
      } else {
        showToast(res?.error || 'Import failed', 'error')
      }
    } finally {
      setTransferBusy(false)
    }
  }

  const handleSaveMobileRotation = async () => {
    if (!selectedProxyId) return showToast('Select a proxy first', 'error')
    const res = await api.ultraPro.configureProxyRotation(selectedProxyId, {
      rotationUrl: mobileRotationUrl.trim(),
      autoRotateOnLaunch
    })
    if (res?.success) {
      showToast('Mobile proxy rotation settings saved!', 'success')
    } else {
      showToast(res?.error || 'Failed to save rotation settings', 'error')
    }
  }

  const handleRotateMobileProxyNow = async () => {
    if (!selectedProxyId) return showToast('Select a proxy first', 'error')
    setRotatingProxy(true)
    try {
      const res = await api.ultraPro.rotateProxyIp(selectedProxyId)
      if (res?.success) {
        showToast(res.result?.message || 'Mobile proxy IP rotated!', 'success')
      } else {
        showToast(res?.error || 'IP rotation failed', 'error')
      }
    } finally {
      setRotatingProxy(false)
    }
  }

  const refreshProfilesList = async () => {
    try {
      const profs = await api?.getProfiles?.()
      const list = Array.isArray(profs) ? profs : profs?.data || profs?.profiles || []
      setProfiles(list)
    } catch {}
  }

  const toggleBulkSelect = (pid: string) => {
    setBulkSelectedIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]))
  }

  const handleBulkAction = async (action: 'start' | 'stop' | 'proxy' | 'group' | 'delete') => {
    if (bulkSelectedIds.length === 0) return showToast('Select at least one profile first', 'error')
    if (action === 'delete' && !window.confirm(`Permanently delete ${bulkSelectedIds.length} selected profiles?`)) return
    setBulkBusy(true)
    try {
      let res: any
      if (action === 'start') res = await api.ultraPro.bulkStartProfiles(bulkSelectedIds, 3)
      else if (action === 'stop') res = await api.ultraPro.bulkStopProfiles(bulkSelectedIds)
      else if (action === 'proxy') res = await api.ultraPro.bulkAssignProxy(bulkSelectedIds, bulkProxyAssignId || null)
      else if (action === 'group') res = await api.ultraPro.bulkMoveGroup(bulkSelectedIds, bulkGroupAssignId || null)
      else if (action === 'delete') res = await api.ultraPro.bulkDeleteProfiles(bulkSelectedIds)

      if (res?.success) {
        showToast(`Bulk ${action}: ${res.succeeded}/${res.total} succeeded${res.failed ? ` (${res.failed} failed)` : ''}`, res.failed ? 'info' : 'success')
        if (action === 'delete') setBulkSelectedIds([])
        await refreshProfilesList()
      } else {
        showToast(res?.error || `Bulk ${action} failed`, 'error')
      }
    } finally {
      setBulkBusy(false)
    }
  }

  const handleImportCsvBatch = async () => {
    if (!csvBatchText.trim()) return showToast('Paste CSV rows first', 'error')
    setImportingCsv(true)
    try {
      const res = await api.ultraPro.importBatchCsv(csvBatchText)
      if (res?.success) {
        showToast(`Batch CSV created ${res.created}/${res.total} profiles${res.failed ? ` (${res.failed} failed)` : ''}!`, 'success')
        await refreshProfilesList()
      } else {
        showToast(res?.error || 'CSV import failed', 'error')
      }
    } finally {
      setImportingCsv(false)
    }
  }

  const handleSaveAutoSync = async () => {
    setSavingAutoSync(true)
    try {
      const res = await api.ultraPro.setAutoSyncConfig({
        enabled: autoSyncCfg.enabled,
        autoPullOnStart: autoSyncCfg.autoPullOnStart,
        autoPushOnStop: autoSyncCfg.autoPushOnStop,
        passphrase: autoSyncPassphrase.trim() || undefined
      })
      if (res?.success && res.config) {
        setAutoSyncCfg(res.config)
        setAutoSyncPassphrase('')
        showToast('Auto Cloud Session Sync settings saved!', 'success')
      } else {
        showToast(res?.error || 'Failed to save auto-sync settings', 'error')
      }
    } finally {
      setSavingAutoSync(false)
    }
  }

  const handleRunRpaTemplateNow = async (tplId: string) => {
    if (!selectedProfileId) return showToast('Select a target profile in the top-right dropdown first', 'error')
    setRunningTplId(tplId)
    try {
      const res = await api.ultraPro.runRpaTemplate(tplId, selectedProfileId, { autoLaunch: true, autoStopAfter: false })
      if (res?.success) {
        showToast('Warmup template completed successfully!', 'success')
      } else {
        showToast(res?.error || `Template ended with status: ${res?.status || 'failed'}`, 'error')
      }
    } finally {
      setRunningTplId('')
    }
  }

  const handleCreateSchedule = async () => {
    const targetIds = bulkSelectedIds.length > 0 ? bulkSelectedIds : selectedProfileId ? [selectedProfileId] : []
    if (targetIds.length === 0) return showToast('Select at least one profile (top selector or Bulk tab checkboxes)', 'error')
    setSavingSchedule(true)
    try {
      const res = await api.ultraPro.createRpaSchedule({
        name: schedName.trim() || 'Scheduled Warmup',
        templateId: schedTemplateId,
        profileIds: targetIds,
        cronExpression: schedCron.trim(),
        autoLaunch: schedAutoLaunch,
        autoStopAfter: schedAutoStop
      })
      if (res?.success) {
        setSchedName('')
        showToast(`Scheduled cron task for ${targetIds.length} profile(s)!`, 'success')
        const listRes = await api.ultraPro.listRpaSchedules()
        if (listRes?.tasks) setRpaSchedules(listRes.tasks)
      } else {
        showToast(res?.error || 'Could not create scheduled task', 'error')
      }
    } finally {
      setSavingSchedule(false)
    }
  }

  const handleToggleSchedule = async (taskId: string, active: boolean) => {
    await api.ultraPro.toggleRpaSchedule(taskId, active)
    const listRes = await api.ultraPro.listRpaSchedules()
    if (listRes?.tasks) setRpaSchedules(listRes.tasks)
  }

  const handleDeleteSchedule = async (taskId: string) => {
    await api.ultraPro.deleteRpaSchedule(taskId)
    const listRes = await api.ultraPro.listRpaSchedules()
    if (listRes?.tasks) setRpaSchedules(listRes.tasks)
    showToast('Scheduled task deleted', 'info')
  }

  const handleRunScheduleNow = async (taskId: string) => {
    showToast('Running scheduled warmup task...', 'info')
    const res = await api.ultraPro.runRpaScheduleNow(taskId)
    const listRes = await api.ultraPro.listRpaSchedules()
    if (listRes?.tasks) setRpaSchedules(listRes.tasks)
    if (res?.success) {
      showToast(`Scheduled run finished: ${res.succeeded}/${res.total} succeeded`, 'success')
    } else {
      showToast(res?.error || 'Scheduled run failed', 'error')
    }
  }

  const refreshProxyStore = async () => {
    try {
      const [pkgRes, ordRes] = await Promise.all([
        api?.ultraPro?.getProxyStorePackages?.(),
        api?.ultraPro?.getProxyStoreOrders?.()
      ])
      if (pkgRes?.success && Array.isArray(pkgRes.packages)) setStorePackages(pkgRes.packages)
      if (ordRes?.success && Array.isArray(ordRes.orders)) setStoreOrders(ordRes.orders)
      if (typeof ordRes?.walletBalanceUsd === 'number') setStoreWalletUsd(ordRes.walletBalanceUsd)
      else if (typeof pkgRes?.walletBalanceUsd === 'number') setStoreWalletUsd(pkgRes.walletBalanceUsd)
    } catch {}
  }

  const handleBuyProxyPackage = async (pkgId: string) => {
    setBuyingPkgId(pkgId)
    try {
      const res = await api.ultraPro.purchaseProxyStorePackage(pkgId, storeCountry, storeProtocol)
      if (res?.success && res.order) {
        showToast(res.message || 'Proxy provisioned! Importing into Proxy Manager...', 'success')
        const imp = await api.ultraPro.importProxyStoreOrder(res.order, selectedProfileId || undefined)
        if (imp?.success) {
          showToast(
            imp.assigned
              ? `Imported & assigned "${imp.proxy?.name}" to selected profile!`
              : `Imported "${imp.proxy?.name}" into Proxy Manager!`,
            'success'
          )
        }
        await refreshProxyStore()
      } else {
        showToast(res?.error || 'Proxy purchase failed', 'error')
      }
    } finally {
      setBuyingPkgId('')
    }
  }

  const handleImportStoreOrder = async (order: any, assignToProfile: boolean) => {
    const res = await api.ultraPro.importProxyStoreOrder(order, assignToProfile ? selectedProfileId || undefined : undefined)
    if (res?.success) {
      showToast(
        res.assigned
          ? `Imported & assigned "${res.proxy?.name}" to selected profile!`
          : `Imported "${res.proxy?.name}" into Proxy Manager!`,
        'success'
      )
    } else {
      showToast(res?.error || 'Import failed', 'error')
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 1120, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>⚡ Ultra-Pro Anti-Detect Suite</h2>
          <p style={{ margin: '4px 0 0', opacity: 0.7, fontSize: 13 }}>
            Cookie Warm-Up Robot • Per-Profile 2FA (TOTP) Account Vault • One-Click Stealth Trust Score
          </p>
        </div>
        <select
          value={selectedProfileId}
          onChange={(e) => setSelectedProfileId(e.target.value)}
          className="form-control"
          style={{ minWidth: 260, padding: '8px 12px', borderRadius: 8 }}
        >
          <option value="">-- Select Profile --</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.osType || 'win'})
            </option>
          ))}
        </select>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
        <button
          className={`btn ${activeTab === 'cookie-robot' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('cookie-robot')}
        >
          🍪 Cookie Robot
        </button>
        <button
          className={`btn ${activeTab === 'vault' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('vault')}
        >
          🔐 2FA (TOTP) Vault
        </button>
        <button
          className={`btn ${activeTab === 'stealth' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('stealth')}
        >
          🛡️ Stealth Score Checker
        </button>
        <button
          className={`btn ${activeTab === 'bulk-proxy' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('bulk-proxy')}
        >
          🌐 Bulk Proxy & Mobile Rotate
        </button>
        <button
          className={`btn ${activeTab === 'power-tools' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('power-tools')}
        >
          ⚡ Smart Paste • Transfer • SDK
        </button>
        <button
          className={`btn ${activeTab === 'bulk-sync' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('bulk-sync')}
        >
          📦 Agency Bulk & Auto-Sync
        </button>
        <button
          className={`btn ${activeTab === 'rpa-cron' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setActiveTab('rpa-cron')}
        >
          🤖 RPA Templates & Cron
        </button>
        <button
          className={`btn ${activeTab === 'proxy-store' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => { setActiveTab('proxy-store'); refreshProxyStore() }}
        >
          🛒 Proxy Store
        </button>
      </div>

      {/* TAB 1: COOKIE ROBOT */}
      {activeTab === 'cookie-robot' && (
        <div className="card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>🍪 Automated Cookie Warm-Up Robot</h3>
          <p style={{ fontSize: 13, opacity: 0.75 }}>
            Automatically browses high-trust sites with human-like scrolling and random dwell times to build authentic cookies & history.
          </p>

          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            {presets.map((pr) => (
              <button
                key={pr.id}
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: 12 }}
                onClick={() => setCustomUrls(pr.urls.join('\n'))}
              >
                📋 {pr.name}
              </button>
            ))}
          </div>

          <textarea
            rows={5}
            value={customUrls}
            onChange={(e) => setCustomUrls(e.target.value)}
            placeholder="One URL per line (https://...)"
            style={{ width: '100%', padding: 10, borderRadius: 8, fontFamily: 'monospace', fontSize: 12, marginBottom: 12 }}
          />

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" disabled={runningRobot} onClick={handleRunCookieRobot}>
              {runningRobot ? '⏳ Warming up profile...' : '🚀 Start Cookie Robot Warm-Up'}
            </button>
            <button className="btn btn-secondary" disabled={runningRobot || profiles.length === 0} onClick={handleRunBatchCookieRobot}>
              {runningRobot ? '⏳ Running Batch Queue...' : `⚡ Batch Warm-Up All Profiles (${Math.min(profiles.length, 15)})`}
            </button>
          </div>

          <h4 style={{ marginTop: 22, marginBottom: 8 }}>Recent Warm-Up Runs</h4>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left', opacity: 0.7 }}>
                <th style={{ padding: 8 }}>Status</th>
                <th style={{ padding: 8 }}>Sites Visited</th>
                <th style={{ padding: 8 }}>Cookies Gained</th>
                <th style={{ padding: 8 }}>Started</th>
              </tr>
            </thead>
            <tbody>
              {robotRuns.length === 0 ? (
                <tr><td colSpan={4} style={{ padding: 12, opacity: 0.6 }}>No Cookie Robot runs yet.</td></tr>
              ) : (
                robotRuns.map((r) => (
                  <tr key={r.id} style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <td style={{ padding: 8, fontWeight: 700 }}>{r.status.toUpperCase()}</td>
                    <td style={{ padding: 8 }}>{r.urlsVisited} / {r.urlsTotal}</td>
                    <td style={{ padding: 8, color: '#2DD4BF' }}>+{r.cookiesGained}</td>
                    <td style={{ padding: 8 }}>{new Date(r.startedAt).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: 2FA TOTP ACCOUNT VAULT */}
      {activeTab === 'vault' && (
        <div className="card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>🔐 Per-Profile 2FA (TOTP) Authenticator & Account Vault</h3>
          <form onSubmit={handleSaveVault} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 18 }}>
            <input placeholder="Platform (e.g. Facebook, Google)" value={platform} onChange={(e) => setPlatform(e.target.value)} style={{ padding: 8, borderRadius: 6 }} />
            <input placeholder="Username / Email" value={username} onChange={(e) => setUsername(e.target.value)} style={{ padding: 8, borderRadius: 6 }} />
            <input type="password" placeholder="Password (Encrypted)" value={password} onChange={(e) => setPassword(e.target.value)} style={{ padding: 8, borderRadius: 6 }} />
            <input placeholder="2FA TOTP Secret (Base32 or otpauth://)" value={totpSecret} onChange={(e) => setTotpSecret(e.target.value)} style={{ padding: 8, borderRadius: 6, fontFamily: 'monospace' }} />
            <input placeholder="Login URL (optional)" value={loginUrl} onChange={(e) => setLoginUrl(e.target.value)} style={{ padding: 8, borderRadius: 6 }} />
            <button type="submit" className="btn btn-primary">💾 Save to Vault</button>
          </form>

          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left', opacity: 0.7 }}>
                <th style={{ padding: 8 }}>Platform</th>
                <th style={{ padding: 8 }}>Username</th>
                <th style={{ padding: 8 }}>Live 2FA Code</th>
                <th style={{ padding: 8 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {vaultAccounts.length === 0 ? (
                <tr><td colSpan={4} style={{ padding: 14, opacity: 0.6 }}>No accounts saved for this profile yet.</td></tr>
              ) : (
                vaultAccounts.map((acc) => (
                  <tr key={acc.id} style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <td style={{ padding: 8, fontWeight: 700 }}>{acc.platform}</td>
                    <td style={{ padding: 8, fontFamily: 'monospace' }}>{acc.username}</td>
                    <td style={{ padding: 8 }}>
                      {acc.totpCode ? (
                        <button
                          className="btn btn-secondary"
                          style={{ fontFamily: 'monospace', fontWeight: 800, color: '#2DD4BF', padding: '4px 10px' }}
                          onClick={() => handleCopyTotp(acc.totpCode)}
                          title="Click to copy 2FA code"
                        >
                          {acc.totpCode} ({acc.totpRemainingSeconds}s)
                        </button>
                      ) : (
                        <span style={{ opacity: 0.5 }}>—</span>
                      )}
                    </td>
                    <td style={{ padding: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-primary" style={{ fontSize: 11 }} onClick={() => handleAutoFillVault(acc.id)} title="Launch/attach browser and auto-fill Username + Password + Live 2FA">
                        ⚡ Auto-Fill Login
                      </button>
                      {acc.hasPassword && (
                        <button className="btn btn-secondary" style={{ fontSize: 11 }} onClick={() => handleRevealPassword(acc.id)}>🔑 Copy Pass</button>
                      )}
                      <button className="btn btn-secondary" style={{ fontSize: 11, color: '#F87171' }} onClick={() => handleDeleteVault(acc.id)}>🗑️</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: STEALTH SCORE CHECKER */}
      {activeTab === 'stealth' && (
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: 0 }}>🛡️ Built-in Fingerprint Stealth Trust Score</h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, opacity: 0.75 }}>
                10-point inspection covering OS/UA coherence, Proxy DNS/QUIC Kill-Switch, WebRTC, Canvas, WebGL/WebGPU, Audio, and Timezone sync.
              </p>
            </div>
            <button className="btn btn-primary" disabled={auditing} onClick={handleRunStealthAudit}>
              {auditing ? '⏳ Auditing...' : '🔍 Audit Profile Now'}
            </button>
          </div>

          {auditReport && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: 16, borderRadius: 12, background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.3)', marginBottom: 16 }}>
                <div style={{ fontSize: 36, fontWeight: 900, color: auditReport.score >= 88 ? '#10B981' : auditReport.score >= 70 ? '#F59E0B' : '#F87171' }}>
                  {auditReport.score}/100
                </div>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>Grade {auditReport.grade} — {auditReport.profileName}</div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>Audited {new Date(auditReport.createdAt).toLocaleString()}</div>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 8 }}>
                {auditReport.checks.map((c: any) => (
                  <div key={c.id} style={{ padding: 12, borderRadius: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>
                        {c.status === 'pass' ? '✅' : c.status === 'warn' ? '⚠️' : '❌'} {c.category}
                      </div>
                      <div style={{ fontSize: 12, opacity: 0.75 }}>{c.detail}</div>
                      {c.recommendation && <div style={{ fontSize: 11, color: '#F59E0B', marginTop: 3 }}>Fix: {c.recommendation}</div>}
                    </div>
                    <div style={{ fontWeight: 800, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                      {c.points}/{c.maxPoints}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Phase 9: Live In-Browser Anti-Bot Stealth Verifier & QA Benchmark Launcher */}
          <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div>
                <h4 style={{ margin: 0, fontSize: 15 }}>🧪 Live Runtime Anti-Bot Verifier (Running Profile QA)</h4>
                <p style={{ margin: '4px 0 0', fontSize: 12, opacity: 0.75 }}>
                  Evaluates real in-page JS telemetry (<code>navigator.webdriver</code>, zero window globals, Canvas determinism, WebGL GPU, native toString cloaking) and optionally opens Pixelscan, BrowserLeaks &amp; CreepJS tabs.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-primary"
                  disabled={verifyingLive || !selectedProfileId}
                  onClick={async () => {
                    if (!selectedProfileId) return
                    setVerifyingLive(true)
                    try {
                      const res = await api?.ultraPro?.verifyLiveStealth?.(selectedProfileId, { openBenchmarkSites: false })
                      if (res?.success && res.result) {
                        setLiveStealthResult(res.result)
                        showToast(`Live Stealth Score: ${res.result.score}% (${res.result.passed} passed, ${res.result.failed} failed)`, res.result.failed ? 'error' : 'success')
                      } else {
                        showToast(res?.error || 'Start the profile first to run Live Verification', 'error')
                      }
                    } finally {
                      setVerifyingLive(false)
                    }
                  }}
                >
                  {verifyingLive ? '⏳ Testing Live...' : '🧪 Run Live JS Leak Test'}
                </button>
                <button
                  className="btn btn-secondary"
                  disabled={verifyingLive || !selectedProfileId}
                  onClick={async () => {
                    if (!selectedProfileId) return
                    setVerifyingLive(true)
                    try {
                      const res = await api?.ultraPro?.verifyLiveStealth?.(selectedProfileId, { openBenchmarkSites: true })
                      if (res?.success && res.result) {
                        setLiveStealthResult(res.result)
                        showToast('Opened Pixelscan, BrowserLeaks & CreepJS benchmark tabs in running profile!', 'success')
                      } else {
                        showToast(res?.error || 'Start the profile first to launch benchmarks', 'error')
                      }
                    } finally {
                      setVerifyingLive(false)
                    }
                  }}
                >
                  🌐 Launch Pixelscan + CreepJS + BrowserLeaks
                </button>
              </div>
            </div>

            {liveStealthResult && (
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ padding: 12, borderRadius: 10, background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.35)', fontSize: 13, fontWeight: 700 }}>
                  Live Runtime Score: {liveStealthResult.score}% — {liveStealthResult.passed} Pass • {liveStealthResult.warnings} Warn • {liveStealthResult.failed} Fail
                </div>
                {liveStealthResult.checks?.map((c: any) => (
                  <div key={c.id} style={{ padding: 10, borderRadius: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                        {c.status === 'pass' ? '✅' : c.status === 'warn' ? '⚠️' : '❌'} {c.label}
                      </div>
                      <div style={{ fontSize: 11.5, opacity: 0.75 }}>{c.detail}</div>
                    </div>
                    <code style={{ fontSize: 11, color: '#2DD4BF' }}>{c.value}</code>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: BULK PROXY IMPORTER & LIVE IP FRAUD SCORE */}
      {activeTab === 'bulk-proxy' && (
        <div style={{ display: 'grid', gap: 18 }}>
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>🌐 One-Click Bulk Proxy Importer (BrightData / IPRoyal / Smartproxy / Webshare)</h3>
            <p style={{ fontSize: 13, opacity: 0.75 }}>
              Paste 100+ proxies in any format: <code>socks5://user:pass@host:port</code>, <code>host:port:user:pass</code>, <code>user:pass@host:port</code>, or <code>host:port</code>.
            </p>
            <div style={{ display: 'flex', gap: 10, marginBottom: 10, alignItems: 'center' }}>
              <label style={{ fontSize: 12 }}>Default Protocol:</label>
              <select value={bulkProxyProtocol} onChange={(e) => setBulkProxyProtocol(e.target.value)} style={{ padding: '6px 10px', borderRadius: 6 }}>
                <option value="socks5">SOCKS5</option>
                <option value="http">HTTP</option>
                <option value="https">HTTPS</option>
                <option value="socks4">SOCKS4</option>
              </select>
            </div>
            <textarea
              rows={6}
              value={bulkProxyText}
              onChange={(e) => setBulkProxyText(e.target.value)}
              placeholder={'socks5://user:pass@1.2.3.4:1080\n5.6.7.8:8080:user2:pass2\n9.10.11.12:3128'}
              style={{ width: '100%', padding: 10, borderRadius: 8, fontFamily: 'monospace', fontSize: 12, marginBottom: 12 }}
            />
            <button className="btn btn-primary" disabled={importingProxies} onClick={handleImportBulkProxies}>
              {importingProxies ? '⏳ Importing...' : '📥 Import Bulk Proxies'}
            </button>
          </div>

          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>🔍 Live IP Fraud / Risk Score Checker</h3>
            <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
              <input
                value={fraudIpInput}
                onChange={(e) => setFraudIpInput(e.target.value)}
                placeholder="Enter proxy IP or hostname (e.g. 1.1.1.1)"
                style={{ flex: 1, padding: 10, borderRadius: 8, fontFamily: 'monospace' }}
              />
              <button className="btn btn-primary" disabled={checkingFraud} onClick={handleCheckFraudScore}>
                {checkingFraud ? '⏳ Checking...' : '🩺 Check Fraud Score'}
              </button>
            </div>
            {fraudReport && (
              <div style={{ padding: 14, borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 16 }}>
                    {fraudReport.ip} — {fraudReport.category}
                  </strong>
                  <span style={{ fontWeight: 900, fontSize: 18, color: fraudReport.fraudScore <= 20 ? '#10B981' : fraudReport.fraudScore <= 55 ? '#F59E0B' : '#F87171' }}>
                    Risk: {fraudReport.fraudScore}/100 ({fraudReport.riskLevel.toUpperCase()})
                  </span>
                </div>
                <div style={{ fontSize: 12, opacity: 0.85, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 6 }}>
                  <div>📍 Location: {fraudReport.city}, {fraudReport.region}, {fraudReport.country} ({fraudReport.countryCode})</div>
                  <div>🏢 ISP: {fraudReport.isp}</div>
                  <div>🌐 ASN: {fraudReport.asn}</div>
                  <div>🕒 Timezone: {fraudReport.timezone}</div>
                  <div>⚡ Latency: {fraudReport.latencyMs}ms</div>
                  <div>🛡️ Flags: {fraudReport.isMobile ? 'Mobile' : 'Fixed'} | {fraudReport.isHosting ? 'Datacenter' : 'Non-DC'} | {fraudReport.isProxy ? 'Proxy/VPN' : 'Clean'}</div>
                </div>
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>📱 Mobile / 4G Proxy 1-Click IP Rotation & Pre-Launch Auto-Rotate</h3>
            <p style={{ fontSize: 13, opacity: 0.75 }}>
              Bind your mobile proxy provider&apos;s IP-change URL to rotate IP in 1 click or automatically before launching any profile using this proxy.
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              <select
                value={selectedProxyId}
                onChange={(e) => {
                  const id = e.target.value
                  setSelectedProxyId(id)
                  const found = proxiesList.find((p) => p.id === id)
                  setMobileRotationUrl(found?.rotationUrl || found?.rotation_url || '')
                  setAutoRotateOnLaunch(Boolean(found?.autoRotateOnLaunch || found?.auto_rotate_on_launch))
                }}
                style={{ padding: 10, borderRadius: 8 }}
              >
                <option value="">-- Select Proxy --</option>
                {proxiesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name || p.host} ({p.type}://{p.host}:{p.port})
                  </option>
                ))}
              </select>
              <input
                value={mobileRotationUrl}
                onChange={(e) => setMobileRotationUrl(e.target.value)}
                placeholder="https://provider.com/api/rotate?token=..."
                style={{ padding: 10, borderRadius: 8, fontFamily: 'monospace', fontSize: 12 }}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={autoRotateOnLaunch}
                  onChange={(e) => setAutoRotateOnLaunch(e.target.checked)}
                />
                Auto-rotate IP right before launching browser profile
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={handleSaveMobileRotation}>
                  💾 Save Rotation Config
                </button>
                <button className="btn btn-primary" disabled={rotatingProxy} onClick={handleRotateMobileProxyNow}>
                  {rotatingProxy ? '⏳ Rotating IP...' : '🔄 Rotate IP Now'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: POWER TOOLS (HUMANIZED SMART PASTE, PROFILE TRANSFER BUNDLE, AUTOMATION SDK) */}
      {activeTab === 'power-tools' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* 1. Humanized Smart Paste */}
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>⌨️ Humanized Smart Paste (&ldquo;Paste as Human Typing&rdquo;)</h3>
            <p style={{ fontSize: 13, opacity: 0.75 }}>
              Types text into the selected running profile&apos;s focused field with realistic human WPM cadence &amp; optional natural typo self-correction — defeating Ctrl+V paste-event bot detection on Meta, Google, TikTok &amp; LinkedIn.
            </p>
            <textarea
              rows={4}
              value={humanText}
              onChange={(e) => setHumanText(e.target.value)}
              placeholder="Paste password, ad copy, bio, or email here — click inside the browser input field, then click Type Like Human..."
              style={{ width: '100%', padding: 10, borderRadius: 8, fontSize: 13, marginBottom: 10 }}
            />
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                Speed:
                <select value={humanSpeed} onChange={(e) => setHumanSpeed(e.target.value as any)} style={{ padding: '5px 10px', borderRadius: 6 }}>
                  <option value="fast">Fast (~95 WPM)</option>
                  <option value="natural">Natural (~60 WPM)</option>
                  <option value="careful">Careful (~38 WPM)</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={humanTypos} onChange={(e) => setHumanTypos(e.target.checked)} />
                Simulate realistic typos + Backspace
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={humanEnter} onChange={(e) => setHumanEnter(e.target.checked)} />
                Press Enter after typing
              </label>
            </div>
            <button className="btn btn-primary" disabled={typingNow} onClick={handleHumanType}>
              {typingNow ? '⏳ Typing like a human...' : '⌨️ Type Into Running Profile'}
            </button>
          </div>

          {/* 2. 1-Click Encrypted Profile Transfer Bundle */}
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>📦 1-Click Encrypted Profile Transfer (.apbundle)</h3>
            <p style={{ fontSize: 13, opacity: 0.75 }}>
              Export or import a full warmed-up profile (Fingerprint + Cookies + LocalStorage + IndexedDB + SessionStorage + Optional Proxy &amp; 2FA Vault) encrypted with AES-256-GCM + SHA-256 verification for safe team/client handover.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginBottom: 12 }}>
              <input
                type="password"
                value={transferPassphrase}
                onChange={(e) => setTransferPassphrase(e.target.value)}
                placeholder="Bundle encryption passphrase (min 6 chars)"
                style={{ padding: 10, borderRadius: 8 }}
              />
              <input
                value={importNewName}
                onChange={(e) => setImportNewName(e.target.value)}
                placeholder="Optional: New name when importing"
                style={{ padding: 10, borderRadius: 8 }}
              />
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={transferIncludeProxy} onChange={(e) => setTransferIncludeProxy(e.target.checked)} />
                Include Proxy credentials in bundle
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={transferIncludeVault} onChange={(e) => setTransferIncludeVault(e.target.checked)} />
                Include 2FA (TOTP) Vault accounts
              </label>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" disabled={transferBusy} onClick={handleExportBundle}>
                {transferBusy ? '⏳ Processing...' : '📤 Export Selected Profile (.apbundle)'}
              </button>
              <button className="btn btn-secondary" disabled={transferBusy} onClick={handleImportBundle}>
                📥 Import Profile Bundle (.apbundle)
              </button>
            </div>
          </div>

          {/* 3. 1-Click Automation SDK Code Generator */}
          <div className="card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>💻 1-Click Automation SDK Code Generator</h3>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['playwright', 'puppeteer', 'selenium'] as const).map((lang) => (
                  <button
                    key={lang}
                    className={`btn ${sdkLang === lang ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '5px 12px', fontSize: 12 }}
                    onClick={() => setSdkLang(lang)}
                  >
                    {lang === 'playwright' ? 'Playwright (Node)' : lang === 'puppeteer' ? 'Puppeteer (Node)' : 'Selenium (Python)'}
                  </button>
                ))}
              </div>
            </div>
            <pre style={{ padding: 14, borderRadius: 8, background: 'rgba(0,0,0,0.45)', border: '1px solid rgba(255,255,255,0.1)', overflowX: 'auto', fontSize: 12, lineHeight: 1.5, margin: '0 0 10px' }}>
              {sdkSnippets[sdkLang] || 'Select a profile above to generate your ready-to-run automation code.'}
            </pre>
            <button
              className="btn btn-secondary"
              onClick={() => {
                const code = sdkSnippets[sdkLang] || ''
                if (!code) return
                navigator.clipboard.writeText(code).then(() => showToast(`Copied ${sdkLang} snippet!`, 'success'))
              }}
            >
              📋 Copy {sdkLang.toUpperCase()} Code
            </button>
          </div>
        </div>
      )}

      {/* TAB 6: AGENCY BULK ACTIONS, BATCH CSV IMPORTER & AUTO CLOUD SESSION SYNC */}
      {activeTab === 'bulk-sync' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* 1. Multi-Select Bulk Action Center */}
          <div className="card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>📦 Agency Multi-Select Bulk Action Center ({bulkSelectedIds.length} selected)</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, opacity: 0.75 }}>
                  Batch start/stop with staggered concurrency, assign proxies, move groups, or bulk clean profiles like AdsPower &amp; ixBrowser.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={() => setBulkSelectedIds(profiles.map((p) => p.id))}>
                  Select All ({profiles.length})
                </button>
                <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={() => setBulkSelectedIds([])}>
                  Clear
                </button>
              </div>
            </div>

            <div style={{ maxHeight: 200, overflowY: 'auto', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: 8, marginBottom: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 6 }}>
              {profiles.map((p) => {
                const checked = bulkSelectedIds.includes(p.id)
                return (
                  <label
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 10px',
                      borderRadius: 6,
                      background: checked ? 'rgba(99,102,241,0.18)' : 'rgba(255,255,255,0.03)',
                      border: checked ? '1px solid rgba(99,102,241,0.5)' : '1px solid transparent',
                      cursor: 'pointer',
                      fontSize: 12.5
                    }}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggleBulkSelect(p.id)} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                  </label>
                )
              })}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-primary" disabled={bulkBusy} onClick={() => handleBulkAction('start')}>
                ▶ Bulk Start
              </button>
              <button className="btn btn-secondary" disabled={bulkBusy} onClick={() => handleBulkAction('stop')}>
                ⏹ Bulk Stop
              </button>
              <select value={bulkProxyAssignId} onChange={(e) => setBulkProxyAssignId(e.target.value)} style={{ padding: '7px 10px', borderRadius: 6, fontSize: 12 }}>
                <option value="">Direct (Clear Proxy)</option>
                {proxiesList.map((px) => (
                  <option key={px.id} value={px.id}>{px.name || px.host}:{px.port}</option>
                ))}
              </select>
              <button className="btn btn-secondary" disabled={bulkBusy} onClick={() => handleBulkAction('proxy')}>
                🌐 Assign Proxy
              </button>
              <select value={bulkGroupAssignId} onChange={(e) => setBulkGroupAssignId(e.target.value)} style={{ padding: '7px 10px', borderRadius: 6, fontSize: 12 }}>
                <option value="">Ungrouped</option>
                {groupsList.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
              <button className="btn btn-secondary" disabled={bulkBusy} onClick={() => handleBulkAction('group')}>
                📁 Move Group
              </button>
              <button className="btn btn-secondary" style={{ color: '#F87171', borderColor: 'rgba(239,68,68,0.4)' }} disabled={bulkBusy} onClick={() => handleBulkAction('delete')}>
                🗑️ Bulk Delete
              </button>
            </div>
          </div>

          {/* 2. Batch CSV / Excel Profile Importer */}
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>📄 Batch CSV / TSV Profile Importer (Up to 500 Profiles)</h3>
            <p style={{ fontSize: 12.5, opacity: 0.75 }}>
              Columns: <code>name,os,browser,group,proxy,start_url,tags,notes</code> — automatically creates groups, parses <code>http://user:pass@host:port</code> or <code>socks5://...</code> proxies, and generates unique consistent fingerprints.
            </p>
            <textarea
              rows={5}
              value={csvBatchText}
              onChange={(e) => setCsvBatchText(e.target.value)}
              style={{ width: '100%', padding: 10, borderRadius: 8, fontFamily: 'monospace', fontSize: 12, marginBottom: 10 }}
            />
            <button className="btn btn-primary" disabled={importingCsv} onClick={handleImportCsvBatch}>
              {importingCsv ? '⏳ Importing Profiles...' : '📥 Import Batch CSV Profiles'}
            </button>
          </div>

          {/* 3. Automatic Multi-PC Cloud Session Sync */}
          <div className="card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>☁️ Automatic Multi-PC Cloud Session Sync (GoLogin / AdsPower Mode)</h3>
              <span style={{ fontSize: 11.5, padding: '4px 10px', borderRadius: 999, background: autoSyncCfg.s3Configured ? 'rgba(16,185,129,0.2)' : 'rgba(99,102,241,0.2)', color: autoSyncCfg.s3Configured ? '#34D399' : '#A5B4FC' }}>
                Provider: {autoSyncCfg.provider} {autoSyncCfg.s3Configured ? '(S3/R2 Cloud Active)' : '(Local Encrypted Vault)'}
              </span>
            </div>
            <p style={{ fontSize: 12.5, opacity: 0.75 }}>
              Automatically pulls the latest AES-256-GCM encrypted session snapshot before launching a profile, and pushes updated cookies/IndexedDB/LocalStorage right after closing it.
            </p>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={autoSyncCfg.enabled}
                  onChange={(e) => setAutoSyncCfg({ ...autoSyncCfg, enabled: e.target.checked })}
                />
                Enable Auto Cloud Sync
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={autoSyncCfg.autoPullOnStart}
                  onChange={(e) => setAutoSyncCfg({ ...autoSyncCfg, autoPullOnStart: e.target.checked })}
                />
                Auto-Pull on Profile Start
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={autoSyncCfg.autoPushOnStop}
                  onChange={(e) => setAutoSyncCfg({ ...autoSyncCfg, autoPushOnStop: e.target.checked })}
                />
                Auto-Push on Profile Stop / Close
              </label>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="password"
                value={autoSyncPassphrase}
                onChange={(e) => setAutoSyncPassphrase(e.target.value)}
                placeholder={autoSyncCfg.hasPassphrase ? 'Passphrase saved (enter new to rotate)' : 'Set E2E encryption passphrase (min 8 chars)'}
                style={{ flex: 1, minWidth: 260, padding: 10, borderRadius: 8 }}
              />
              <button className="btn btn-primary" disabled={savingAutoSync} onClick={handleSaveAutoSync}>
                {savingAutoSync ? 'Saving...' : '💾 Save Auto-Sync Policy'}
              </button>
              <button
                className="btn btn-secondary"
                onClick={async () => {
                  const res = await api?.ultraPro?.syncRemoteKernelCatalog?.()
                  if (res?.success) showToast(`Synced ${res.total || 0} browser kernels from antiprofiles.com!`, 'success')
                  else showToast(res?.error || 'Could not sync kernel catalog', 'error')
                }}
              >
                🔄 Sync Latest Kernels
              </button>
            </div>
            {selectedProfileId && (
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ fontSize: 12.5 }}>
                  <strong>🛡️ Zero-CDP Ultra-Stealth Mode (Selected Profile):</strong>{' '}
                  <span style={{ opacity: 0.75 }}>
                    Launches Chromium with MV3 stealth extension only — NO remote debugging port, ZERO <code>Runtime.enable</code> footprint for Cloudflare Turnstile / DataDome / TikTok.
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    style={{ fontSize: 12 }}
                    onClick={async () => {
                      const res = await api?.ultraPro?.setZeroCdpStealth?.(selectedProfileId, true)
                      if (res?.success) showToast('Zero-CDP Ultra-Stealth Mode ENABLED for selected profile!', 'success')
                      else showToast(res?.error || 'Failed to update mode', 'error')
                    }}
                  >
                    Enable Zero-CDP
                  </button>
                  <button
                    className="btn btn-secondary"
                    style={{ fontSize: 12 }}
                    onClick={async () => {
                      const res = await api?.ultraPro?.setZeroCdpStealth?.(selectedProfileId, false)
                      if (res?.success) showToast('Standard CDP + Automation Mode restored for selected profile.', 'info')
                      else showToast(res?.error || 'Failed to update mode', 'error')
                    }}
                  >
                    Standard CDP
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: PREBUILT RPA WARMUP TEMPLATES & RECURRING CRON SCHEDULER */}
      {activeTab === 'rpa-cron' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* 1. Prebuilt Warmup Template Marketplace */}
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>🤖 Prebuilt Account Warmup Templates (AdsPower-Style)</h3>
            <p style={{ fontSize: 12.5, opacity: 0.75 }}>
              One-click human warmup workflows for Google, Facebook, TikTok, E-Commerce, and Web3/Crypto accounts.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
              {rpaTemplates.map((tpl) => (
                <div key={tpl.id} style={{ padding: 14, borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <strong style={{ fontSize: 14 }}>{tpl.name}</strong>
                      <span style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 999, background: 'rgba(45,212,191,0.15)', color: '#2DD4BF', textTransform: 'uppercase' }}>
                        {tpl.category}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: 12, opacity: 0.75, lineHeight: 1.45 }}>{tpl.description}</p>
                    <div style={{ marginTop: 6, fontSize: 11, opacity: 0.6 }}>~{tpl.estimatedSeconds}s • {tpl.steps?.length || 0} steps</div>
                  </div>
                  <button
                    className="btn btn-primary"
                    style={{ fontSize: 12 }}
                    disabled={runningTplId === tpl.id}
                    onClick={() => handleRunRpaTemplateNow(tpl.id)}
                  >
                    {runningTplId === tpl.id ? '⏳ Running Warmup...' : '▶ Run Now on Selected Profile'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Recurring Cron Task Scheduler */}
          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>⏰ Recurring Cron Task Scheduler</h3>
            <p style={{ fontSize: 12.5, opacity: 0.75 }}>
              Schedule automatic recurring warmups across {bulkSelectedIds.length > 0 ? `${bulkSelectedIds.length} bulk-selected profiles` : 'the currently selected profile'} using standard 5-field cron schedules.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
              <input
                value={schedName}
                onChange={(e) => setSchedName(e.target.value)}
                placeholder="Schedule name (e.g. Morning Warmup)"
                style={{ padding: 9, borderRadius: 8 }}
              />
              <select value={schedTemplateId} onChange={(e) => setSchedTemplateId(e.target.value)} style={{ padding: 9, borderRadius: 8 }}>
                {rpaTemplates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <input
                value={schedCron}
                onChange={(e) => setSchedCron(e.target.value)}
                placeholder="Cron: 0 9 * * *"
                style={{ padding: 9, borderRadius: 8, fontFamily: 'monospace' }}
              />
              <select
                value=""
                onChange={(e) => { if (e.target.value) setSchedCron(e.target.value) }}
                style={{ padding: 9, borderRadius: 8 }}
              >
                <option value="">-- Quick Cron Preset --</option>
                <option value="*/30 * * * *">Every 30 Minutes</option>
                <option value="0 */6 * * *">Every 6 Hours</option>
                <option value="0 9 * * *">Daily at 09:00</option>
                <option value="0 2 * * *">Daily at 02:00</option>
              </select>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={schedAutoLaunch} onChange={(e) => setSchedAutoLaunch(e.target.checked)} />
                Auto-Launch stopped profiles
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={schedAutoStop} onChange={(e) => setSchedAutoStop(e.target.checked)} />
                Auto-Stop profiles after warmup
              </label>
              <button className="btn btn-primary" disabled={savingSchedule} onClick={handleCreateSchedule}>
                {savingSchedule ? 'Creating...' : '+ Create Cron Schedule'}
              </button>
            </div>

            {rpaSchedules.length === 0 ? (
              <div style={{ fontSize: 12.5, opacity: 0.65 }}>No scheduled tasks yet. Create one above to run unattended daily warmups.</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {rpaSchedules.map((t) => (
                  <div key={t.id} style={{ padding: 12, borderRadius: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                        {t.name} <code style={{ marginLeft: 8, fontSize: 11.5, color: '#2DD4BF' }}>{t.cronExpression}</code>
                      </div>
                      <div style={{ fontSize: 11.5, opacity: 0.7, marginTop: 3 }}>
                        Profiles: {t.profileIds?.length || 0} • Runs: {t.runCount} • Status: {t.lastStatus} {t.lastRunAt ? `• Last: ${new Date(t.lastRunAt).toLocaleString()}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary" style={{ fontSize: 11.5 }} onClick={() => handleRunScheduleNow(t.id)}>
                        ▶ Run Now
                      </button>
                      <button className="btn btn-secondary" style={{ fontSize: 11.5 }} onClick={() => handleToggleSchedule(t.id, !t.active)}>
                        {t.active ? '⏸ Pause' : '▶ Resume'}
                      </button>
                      <button className="btn btn-secondary" style={{ fontSize: 11.5, color: '#F87171' }} onClick={() => handleDeleteSchedule(t.id)}>
                        🗑️
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 8: BUILT-IN PROXY MARKETPLACE (GOLOGIN / ADSPOWER STYLE RESELLER STORE) */}
      {activeTab === 'proxy-store' && (
        <div style={{ display: 'grid', gap: 18 }}>
          <div className="card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0 }}>🛒 Built-in Residential, ISP &amp; 4G/5G Mobile Proxy Store</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, opacity: 0.75 }}>
                  1-click geo-matched proxies provisioned directly into your AntiProfiles Proxy Manager and selected browser profile.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ padding: '6px 12px', borderRadius: 999, background: 'rgba(16,185,129,0.16)', color: '#34D399', fontWeight: 700, fontSize: 12.5 }}>
                  Proxy Wallet: ${storeWalletUsd.toFixed(2)}
                </span>
                <select value={storeCountry} onChange={(e) => setStoreCountry(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, fontSize: 12.5 }}>
                  {storeCountries.map((c) => (
                    <option key={c} value={c}>Country: {c}</option>
                  ))}
                </select>
                <select value={storeProtocol} onChange={(e) => setStoreProtocol(e.target.value as any)} style={{ padding: '7px 10px', borderRadius: 8, fontSize: 12.5 }}>
                  <option value="socks5">SOCKS5</option>
                  <option value="http">HTTP/HTTPS</option>
                </select>
                <button className="btn btn-secondary" style={{ fontSize: 12 }} onClick={refreshProxyStore}>🔄 Refresh</button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              {storePackages.map((pkg) => {
                const priceNum = Number(pkg.price_usd || 0)
                return (
                  <div key={pkg.id} style={{ padding: 16, borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                        <strong style={{ fontSize: 14 }}>{pkg.name}</strong>
                        {pkg.badge && (
                          <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 999, background: 'rgba(99,102,241,0.22)', color: '#A5B4FC', fontWeight: 700 }}>
                            {pkg.badge}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: '#2DD4BF', marginBottom: 6 }}>
                        {priceNum <= 0 ? 'FREE' : `$${priceNum.toFixed(2)}`}
                        <span style={{ fontSize: 11.5, fontWeight: 500, color: '#94A3B8', marginLeft: 6 }}>
                          / {pkg.duration_days}d • {Number(pkg.traffic_gb) >= 999 ? 'Unlimited' : `${pkg.traffic_gb} GB`}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: 12, opacity: 0.75, lineHeight: 1.45 }}>{pkg.description}</p>
                    </div>
                    <button
                      className="btn btn-primary"
                      disabled={buyingPkgId === pkg.id}
                      onClick={() => handleBuyProxyPackage(pkg.id)}
                    >
                      {buyingPkgId === pkg.id
                        ? '⏳ Provisioning...'
                        : priceNum <= 0
                          ? `🎁 Claim Free (${storeCountry}) & Auto-Import`
                          : `⚡ Buy (${storeCountry}) & Auto-Import`}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="card" style={{ padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>🔑 My Purchased Store Proxies ({storeOrders.length})</h3>
            {storeOrders.length === 0 ? (
              <div style={{ fontSize: 12.5, opacity: 0.65 }}>No store proxies yet. Claim your Free 200 MB Residential Trial or buy a package above.</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {storeOrders.map((ord) => (
                  <div key={ord.id} style={{ padding: 12, borderRadius: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>
                        {ord.package_name} <span style={{ color: '#2DD4BF', marginLeft: 6 }}>[{ord.country}]</span>
                      </div>
                      <div style={{ fontSize: 11.5, fontFamily: 'monospace', opacity: 0.8, marginTop: 3 }}>
                        {ord.protocol}://{ord.username}:••••@{ord.host}:{ord.port}
                      </div>
                      <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>
                        Expires: {ord.expires_at} • Status: {ord.status}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-secondary" style={{ fontSize: 11.5 }} onClick={() => handleImportStoreOrder(ord, false)}>
                        📥 Import to Proxy Manager
                      </button>
                      {selectedProfileId && (
                        <button className="btn btn-primary" style={{ fontSize: 11.5 }} onClick={() => handleImportStoreOrder(ord, true)}>
                          ⚡ Import &amp; Assign to Profile
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
