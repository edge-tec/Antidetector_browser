import React, { useState, useEffect } from 'react'

const UpdIcon = ({
  d,
  size = 16,
  color = 'currentColor'
}: {
  d: string | React.ReactNode
  size?: number
  color?: string
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ flexShrink: 0, display: 'inline-block' }}
  >
    {typeof d === 'string' ? <path d={d} /> : d}
  </svg>
)

const UIcons = {
  rocket: (
    <UpdIcon
      size={20}
      d={
        <>
          <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
          <path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
        </>
      }
    />
  ),
  shieldAlert: (
    <UpdIcon
      size={20}
      d={
        <>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </>
      }
    />
  ),
  shieldCheck: (
    <UpdIcon
      size={15}
      color="#2DD4BF"
      d={
        <>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </>
      }
    />
  ),
  lock: (
    <UpdIcon
      size={15}
      color="#FCA5A5"
      d={
        <>
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </>
      }
    />
  ),
  download: (
    <UpdIcon
      size={15}
      d={
        <>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </>
      }
    />
  ),
  checkCircle: (
    <UpdIcon
      size={15}
      color="#22C55E"
      d={
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </>
      }
    />
  ),
  refresh: (
    <UpdIcon
      size={15}
      d={
        <>
          <polyline points="23 4 23 10 17 10" />
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </>
      }
    />
  ),
  pause: (
    <UpdIcon
      size={14}
      d={
        <>
          <rect x="6" y="4" width="4" height="16" />
          <rect x="14" y="4" width="4" height="16" />
        </>
      }
    />
  ),
  play: <UpdIcon size={14} d={<polygon points="6 4 20 12 6 20 6 4" />} />,
  globe: (
    <UpdIcon
      size={14}
      d={
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="2" y1="12" x2="22" y2="12" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </>
      }
    />
  ),
  history: (
    <UpdIcon
      size={14}
      d={
        <>
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l4 2" />
        </>
      }
    />
  ),
  bolt: <UpdIcon size={13} color="#2DD4BF" d={<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />} />,
  clock: (
    <UpdIcon
      size={13}
      color="#94A3B8"
      d={
        <>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 15" />
        </>
      }
    />
  ),
  alert: (
    <UpdIcon
      size={15}
      color="#F87171"
      d={
        <>
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </>
      }
    />
  )
}

export interface UpdatePackageInfo {
  platformKey: string
  platformLabel: string
  downloadUrl: string
  fileSize: number
  sha256: string
  filename: string
}

export interface UpdateAvailablePayload {
  version: string
  build?: string
  channel?: string
  releaseTitle?: string
  releaseNotes?: string
  publishedAt?: string
  forceUpdate?: boolean
  mandatory?: boolean
  minSupportedVersion?: string
  packageInfo?: UpdatePackageInfo
}

interface UpdateNotificationModalProps {
  updateInfo: UpdateAvailablePayload
  currentVersion: string
  isOpen: boolean
  onClose: () => void
  onOpenChangelog?: () => void
}

export const UpdateNotificationModal: React.FC<UpdateNotificationModalProps> = ({
  updateInfo,
  currentVersion,
  isOpen,
  onClose,
  onOpenChangelog
}) => {
  const cleanVersion = (raw?: string): string => {
    const s = (raw || '0.0.0').trim()
    const m = s.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/)
    if (m) return m[1]
    return s.replace(/^v+/i, '').trim() || '0.0.0'
  }
  const displayCurrentVersion = cleanVersion(currentVersion)
  const displayLatestVersion = cleanVersion(updateInfo?.version)

  const isStrictlyNewer = (() => {
    if (!updateInfo?.version) return false
    const cleanA = displayLatestVersion
    const cleanB = displayCurrentVersion
    const partsA = cleanA.split(/[-+.]/).map(p => isNaN(Number(p)) ? p : Number(p))
    const partsB = cleanB.split(/[-+.]/).map(p => isNaN(Number(p)) ? p : Number(p))
    const maxLen = Math.max(partsA.length, partsB.length)
    for (let i = 0; i < maxLen; i++) {
      const a = partsA[i] !== undefined ? partsA[i] : 0
      const b = partsB[i] !== undefined ? partsB[i] : 0
      if (typeof a === 'number' && typeof b === 'number') {
        if (a > b) return true
        if (a < b) return false
      } else {
        if (String(a) > String(b)) return true
        if (String(a) < String(b)) return false
      }
    }
    return false
  })()

  // Every newer version is strictly mandatory: user must update before using the old app
  const isMandatory = isStrictlyNewer || Boolean(updateInfo.mandatory || updateInfo.forceUpdate)
  const [downloadState, setDownloadState] = useState<'idle' | 'downloading' | 'paused' | 'verifying' | 'ready_to_install' | 'installing' | 'error'>('idle')
  const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null)
  const [runningProfilesCount, setRunningProfilesCount] = useState<number>(0)
  const [autoInstallCountdown, setAutoInstallCountdown] = useState<number | null>(null)
  const [progress, setProgress] = useState<{
    percent: number
    transferred: number
    total: number
    speed: number
    remainingSeconds: number
    error?: string
  }>({
    percent: 0,
    transferred: 0,
    total: updateInfo.packageInfo?.fileSize || 0,
    speed: 0,
    remainingSeconds: 0
  })

  useEffect(() => {
    if (!isOpen) return

    // Poll active running browser profiles count so user knows sessions will be safely saved
    const fetchRunning = async () => {
      try {
        const r = await (window as any).api?.getRunningCount?.()
        if (r?.success && typeof r.data === 'number') {
          setRunningProfilesCount(r.data)
        }
      } catch {}
    }
    fetchRunning()
    const runTimer = setInterval(fetchRunning, 2500)

    // Listen to real-time download progress from main process
    const cleanup = (window as any).api?.onDownloadProgress?.((_event: any, data: any) => {
      if (data) {
        setProgress({
          percent: data.percent || 0,
          transferred: data.transferred || 0,
          total: data.total || 0,
          speed: data.speed || 0,
          remainingSeconds: data.remainingSeconds || 0,
          error: data.error
        })

        if (data.filePath) setDownloadedFilePath(data.filePath)
        if (data.status === 'downloading') setDownloadState('downloading')
        else if (data.status === 'paused') setDownloadState('paused')
        else if (data.status === 'verifying') setDownloadState('verifying')
        else if (data.status === 'completed') setDownloadState('ready_to_install')
        else if (data.status === 'error') setDownloadState('error')
      }
    })

    // Auto-start package download immediately when mandatory update modal opens (like AdsPower/Multilogin)
    if (isMandatory && downloadState === 'idle' && updateInfo.packageInfo?.downloadUrl?.startsWith('http')) {
      const autoTimer = setTimeout(() => {
        handleStartDownload()
      }, 400)
      return () => {
        clearTimeout(autoTimer)
        clearInterval(runTimer)
        if (typeof cleanup === 'function') cleanup()
      }
    }

    return () => {
      clearInterval(runTimer)
      if (typeof cleanup === 'function') cleanup()
    }
  }, [isOpen, updateInfo.version])

  // 10-second Auto-Install & Restart countdown once package is downloaded & verified
  useEffect(() => {
    if (downloadState !== 'ready_to_install' || !downloadedFilePath) {
      setAutoInstallCountdown(null)
      return
    }
    setAutoInstallCountdown(10)
    const timer = setInterval(() => {
      setAutoInstallCountdown((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          clearInterval(timer)
          handleInstall()
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [downloadState, downloadedFilePath])

  if (!isOpen) return null

  const formatSpeed = (bytesPerSec: number): string => {
    if (bytesPerSec <= 0) return '0 KB/s'
    if (bytesPerSec > 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
    return `${(bytesPerSec / 1024).toFixed(0)} KB/s`
  }

  const formatSize = (bytes: number): string => {
    if (!bytes || bytes <= 0) return 'Unknown size'
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const formatTime = (seconds: number): string => {
    if (seconds <= 0) return 'calculating...'
    if (seconds < 60) return `${seconds}s remaining`
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins}m ${secs}s remaining`
  }

  const handleStartDownload = async () => {
    const pkg = updateInfo.packageInfo
    if (!pkg?.downloadUrl) {
      setDownloadState('error')
      setProgress(prev => ({ ...prev, error: 'No valid download URL available for this platform.' }))
      return
    }

    setDownloadState('downloading')
    try {
      const res = await (window as any).api?.updaterDownloadUpdate?.(pkg.downloadUrl, pkg.sha256)
      if (res?.success && res?.filePath) {
        setDownloadedFilePath(res.filePath)
        setDownloadState('ready_to_install')
      } else {
        setDownloadState('error')
        setProgress(prev => ({ ...prev, error: res?.error || 'Download failed.' }))
      }
    } catch (err: any) {
      setDownloadState('error')
      setProgress(prev => ({ ...prev, error: err.message }))
    }
  }

  const handlePause = async () => {
    await (window as any).api?.updaterPauseDownload?.()
    setDownloadState('paused')
  }

  const handleResume = async () => {
    setDownloadState('downloading')
    await (window as any).api?.updaterResumeDownload?.()
  }

  const handleCancel = async () => {
    await (window as any).api?.updaterCancelDownload?.()
    setDownloadState('idle')
    setProgress({
      percent: 0,
      transferred: 0,
      total: updateInfo.packageInfo?.fileSize || 0,
      speed: 0,
      remainingSeconds: 0
    })
  }

  const handleInstall = async () => {
    setAutoInstallCountdown(null)
    setDownloadState('installing')
    try {
      const res = await (window as any).api?.updaterInstallUpdate?.(downloadedFilePath || '')
      if (res && res.success === false) {
        setDownloadState('error')
        setProgress(prev => ({ ...prev, error: res.error || 'Installer failed to launch.' }))
      }
    } catch (err: any) {
      setDownloadState('error')
      setProgress(prev => ({ ...prev, error: `Installation failed: ${err.message}` }))
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isMandatory ? 'Mandatory Update Required' : 'New Version Available'}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(4, 6, 12, 0.86)',
        backdropFilter: 'blur(14px)',
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '580px',
          backgroundColor: '#0C101B',
          border: isMandatory ? '1.5px solid rgba(239, 68, 68, 0.65)' : '1px solid rgba(45, 212, 191, 0.35)',
          borderRadius: '18px',
          boxShadow: isMandatory
            ? '0 28px 70px rgba(0, 0, 0, 0.78), 0 0 40px rgba(239, 68, 68, 0.22)'
            : '0 28px 70px rgba(0, 0, 0, 0.75), 0 0 40px rgba(45, 212, 191, 0.16)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          animation: 'fadeIn 0.22s ease-out'
        }}
      >
        {/* Header Banner */}
        <div
          style={{
            padding: '22px 24px',
            background: isMandatory
              ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.18) 0%, rgba(12, 16, 27, 0.95) 100%)'
              : 'linear-gradient(135deg, rgba(45, 212, 191, 0.14) 0%, rgba(99, 102, 241, 0.12) 100%)',
            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: isMandatory
                  ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.24), rgba(185, 28, 28, 0.14))'
                  : 'linear-gradient(135deg, rgba(45, 212, 191, 0.22), rgba(99, 102, 241, 0.22))',
                border: `1px solid ${isMandatory ? 'rgba(239, 68, 68, 0.45)' : 'rgba(45, 212, 191, 0.45)'}`,
                color: isMandatory ? '#FCA5A5' : '#2DD4BF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {isMandatory ? UIcons.shieldAlert : UIcons.rocket}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#FFF' }}>
                  {isMandatory ? 'Mandatory Update Required' : 'New Version Available'}
                </h3>
                {isMandatory && (
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 800,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      backgroundColor: '#EF4444',
                      color: '#FFF'
                    }}
                  >
                    REQUIRED
                  </span>
                )}
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#94A3B8' }}>
                {updateInfo.releaseTitle || `AntiProfiles v${displayLatestVersion}`}
              </p>
            </div>
          </div>

          {!isMandatory && downloadState !== 'installing' && (
            <button
              onClick={onClose}
              title="Close update dialog"
              style={{
                background: 'none',
                border: 'none',
                color: '#94A3B8',
                fontSize: '20px',
                cursor: 'pointer',
                padding: '4px 8px'
              }}
            >
              ✕
            </button>
          )}
        </div>

        {/* Content Body */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Version Comparison Box */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              backgroundColor: '#101018',
              borderRadius: '10px',
              border: '1px solid #232336'
            }}
          >
            <div>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>CURRENT VERSION</div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#94A3B8' }}>v{displayCurrentVersion}</div>
            </div>
            <div style={{ fontSize: '18px', color: '#2DD4BF' }}>➔</div>
            <div>
              <div style={{ fontSize: '11px', color: '#2DD4BF', fontWeight: 600 }}>LATEST VERSION</div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#FFF' }}>v{displayLatestVersion}</div>
            </div>
            <div>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>PACKAGE SIZE</div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#E2E8F0' }}>
                {formatSize(progress.total || updateInfo.packageInfo?.fileSize || 0)}
              </div>
            </div>
          </div>

          {/* Release Notes */}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#CBD5E1', marginBottom: '6px' }}>
              WHAT'S NEW IN THIS RELEASE:
            </div>
            <div
              style={{
                maxHeight: '130px',
                overflowY: 'auto',
                padding: '12px 14px',
                backgroundColor: '#101018',
                borderRadius: '8px',
                border: '1px solid #232336',
                color: '#CBD5E1',
                fontSize: '12px',
                lineHeight: 1.6,
                whiteSpace: 'pre-wrap',
                fontFamily: 'inherit'
              }}
            >
              {updateInfo.releaseNotes || '• Performance enhancements and bug fixes.\n• Fingerprint spoofing accuracy updates.\n• Proxy stability and security improvements.'}
            </div>
          </div>

          {/* Download & Progress Section */}
          {downloadState !== 'idle' && (
            <div
              style={{
                padding: '16px',
                backgroundColor: '#101018',
                borderRadius: '10px',
                border: '1px solid #232336',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                <span style={{ fontWeight: 600, color: '#F8FAFC', display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                  {downloadState === 'downloading' && <>{UIcons.download} Downloading Update Package...</>}
                  {downloadState === 'paused' && <>{UIcons.pause} Download Paused</>}
                  {downloadState === 'verifying' && <>{UIcons.shieldCheck} Verifying SHA-256 Checksum...</>}
                  {downloadState === 'ready_to_install' && <>{UIcons.checkCircle} Download &amp; Checksum Verified! Ready to Install.</>}
                  {downloadState === 'installing' && <>{UIcons.refresh} Installing &amp; Relaunching AntiProfiles...</>}
                  {downloadState === 'error' && <>{UIcons.alert} Update Failed</>}
                </span>
                <span style={{ color: '#2DD4BF', fontWeight: 800 }}>{progress.percent}%</span>
              </div>

              {/* Progress Bar */}
              <div
                style={{
                  width: '100%',
                  height: '8px',
                  backgroundColor: '#1E293B',
                  borderRadius: '999px',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    width: `${progress.percent}%`,
                    height: '100%',
                    background: downloadState === 'error'
                      ? '#EF4444'
                      : 'linear-gradient(90deg, #2DD4BF 0%, #06B6D4 55%, #6366F1 100%)',
                    borderRadius: '999px',
                    transition: 'width 0.2s ease-out'
                  }}
                />
              </div>

              {/* Download Stats */}
              {downloadState === 'downloading' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: '#94A3B8' }}>
                  <span>{formatSize(progress.transferred)} / {formatSize(progress.total)}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>{UIcons.bolt} {formatSpeed(progress.speed)}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>{UIcons.clock} {formatTime(progress.remainingSeconds)}</span>
                </div>
              )}

              {/* Error Display */}
              {downloadState === 'error' && progress.error && (
                <div style={{ fontSize: '12px', color: '#EF4444', marginTop: '4px' }}>
                  Error: {progress.error}
                </div>
              )}
            </div>
          )}

          {/* Active Running Profiles Safe-Flush Banner */}
          {runningProfilesCount > 0 && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.4)',
              color: '#FCD34D',
              fontSize: '12px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <span>🟢</span>
              <span>
                {runningProfilesCount} active browser profile{runningProfilesCount > 1 ? 's are' : ' is'} running. Installing the update will automatically save all live cookies & sessions before restarting.
              </span>
            </div>
          )}

          {/* Mandatory Lock Notice & Zero Data Loss Assurance */}
          {isMandatory && (
            <div style={{
              padding: '10px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.32)',
              color: '#FCA5A5',
              fontSize: '12px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '9px'
            }}>
              {UIcons.lock}
              <span>This update is mandatory. Older application versions are locked until the update is installed.</span>
            </div>
          )}
          <div style={{ fontSize: '11.5px', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '7px' }}>
            {UIcons.shieldCheck}
            <span>Your profiles, cookies, proxies, and database remain 100% safe and intact.</span>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div
          style={{
            padding: '16px 24px',
            backgroundColor: '#090D16',
            borderTop: '1px solid rgba(148, 163, 184, 0.12)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px'
          }}
        >
          {onOpenChangelog && (
            <button
              type="button"
              onClick={onOpenChangelog}
              style={{
                background: 'none',
                border: 'none',
                color: '#2DD4BF',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              {UIcons.history}
              <span>View Full Changelog</span>
            </button>
          )}

          <div style={{ display: 'flex', gap: '10px', marginLeft: 'auto' }}>
            {!isMandatory && downloadState !== 'downloading' && downloadState !== 'installing' && downloadState !== 'ready_to_install' && (
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: '1px solid #334155',
                  backgroundColor: '#1E293B',
                  color: '#CBD5E1',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                Later
              </button>
            )}

            {downloadState === 'downloading' && (
              <>
                <button
                  type="button"
                  onClick={handlePause}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid #F59E0B',
                    backgroundColor: '#F59E0B20',
                    color: '#FBBF24',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer'
                  }}
                >
                  ⏸ Pause
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid #EF4444',
                    backgroundColor: '#EF444420',
                    color: '#F87171',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
              </>
            )}

            {downloadState === 'paused' && (
              <button
                type="button"
                onClick={handleResume}
                style={{
                  padding: '9px 18px',
                  borderRadius: '9px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #2DD4BF, #06B6D4)',
                  color: '#04131A',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px'
                }}
              >
                {UIcons.play}
                <span>Resume Download</span>
              </button>
            )}

            {downloadState === 'error' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {updateInfo.packageInfo?.downloadUrl && (
                  <button
                    type="button"
                    onClick={() => (window as any).api?.openExternal?.(updateInfo.packageInfo?.downloadUrl)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '9px',
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                      backgroundColor: 'rgba(15, 23, 42, 0.65)',
                      color: '#CBD5E1',
                      fontWeight: 600,
                      fontSize: '12px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    {UIcons.globe}
                    <span>Download in Browser</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStartDownload}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '9px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #2DD4BF, #06B6D4)',
                    color: '#04131A',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  {UIcons.refresh}
                  <span>Retry Download</span>
                </button>
              </div>
            )}

            {downloadState === 'idle' && (
              <button
                type="button"
                onClick={handleStartDownload}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '9px 20px',
                  borderRadius: '9px',
                  border: 'none',
                  background: isMandatory ? 'linear-gradient(135deg, #EF4444, #DC2626)' : 'linear-gradient(135deg, #2DD4BF, #06B6D4)',
                  color: isMandatory ? '#FFF' : '#04131A',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  boxShadow: isMandatory ? '0 4px 16px rgba(239,68,68,0.38)' : '0 4px 16px rgba(45,212,191,0.32)'
                }}
              >
                {UIcons.download}
                <span>Update Now</span>
              </button>
            )}

            {downloadState === 'ready_to_install' && (
              <button
                type="button"
                onClick={handleInstall}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '10px 22px',
                  borderRadius: '9px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #10B981, #059669)',
                  color: '#FFF',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  boxShadow: '0 6px 20px rgba(16,185,129,0.42)'
                }}
              >
                {UIcons.rocket}
                <span>
                  {runningProfilesCount > 0
                    ? `Save ${runningProfilesCount} Profile(s), Install & Restart`
                    : 'Install & Restart Now'}
                  {autoInstallCountdown !== null && autoInstallCountdown > 0 ? ` (${autoInstallCountdown}s)` : ''}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
