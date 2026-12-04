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
  ),
  x: (
    <UpdIcon
      size={18}
      d={
        <>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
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

  const [downloadState, setDownloadState] = useState<
    'idle' | 'downloading' | 'paused' | 'verifying' | 'ready_to_install' | 'installing' | 'error'
  >('idle')
  const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null)
  const [runningProfilesCount, setRunningProfilesCount] = useState<number>(0)
  const [installMessage, setInstallMessage] = useState<string | null>(null)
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

    const cleanup = (window as any).api?.onDownloadProgress?.((_event: any, data: any) => {
      if (!data) return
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
    })

    return () => {
      clearInterval(runTimer)
      if (typeof cleanup === 'function') cleanup()
    }
  }, [isOpen, updateInfo.version])

  if (!isOpen) return null

  const formatSpeed = (bytesPerSec: number): string => {
    if (bytesPerSec <= 0) return '0 KB/s'
    if (bytesPerSec > 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`
    return `${(bytesPerSec / 1024).toFixed(0)} KB/s`
  }

  const formatSize = (bytes: number): string => {
    if (!bytes || bytes <= 0) return 'Auto'
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const formatTime = (seconds: number): string => {
    if (seconds <= 0) return 'calculating...'
    if (seconds < 60) return `${seconds}s remaining`
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins}m ${secs}s remaining`
  }

  const handleSkipUpdate = () => {
    try {
      sessionStorage.setItem('ap_skipped_update_version', displayLatestVersion)
    } catch {}
    onClose()
  }

  const handleInstall = async (explicitPath?: string) => {
    const targetPath = explicitPath || downloadedFilePath || ''
    setDownloadState('installing')
    setInstallMessage('Applying update for your OS & restarting AntiProfiles...')
    try {
      const res = await (window as any).api?.updaterInstallUpdate?.(targetPath)
      if (res && res.success === false) {
        setInstallMessage(null)
        setDownloadState('error')
        setProgress((prev) => ({ ...prev, error: res.error || 'Installer failed to launch.' }))
      } else if (res?.message) {
        setInstallMessage(res.message)
      }
    } catch (err: any) {
      setInstallMessage(null)
      setDownloadState('error')
      setProgress((prev) => ({ ...prev, error: `Installation failed: ${err.message}` }))
    }
  }

  const handleStartDownload = async () => {
    const pkg = updateInfo.packageInfo
    if (!pkg?.downloadUrl) {
      setDownloadState('error')
      setProgress((prev) => ({ ...prev, error: 'No valid download URL available for this platform.' }))
      return
    }

    setDownloadState('downloading')
    setInstallMessage(null)
    setProgress((prev) => ({ ...prev, percent: 0, error: undefined }))
    try {
      const res = await (window as any).api?.updaterDownloadUpdate?.(pkg.downloadUrl, pkg.sha256)
      if (res?.success && res?.filePath) {
        setDownloadedFilePath(res.filePath)
        setDownloadState('ready_to_install')
        // Real-time OS-native install immediately after download & SHA-256 verification
        setTimeout(() => {
          handleInstall(res.filePath)
        }, 500)
      } else {
        setDownloadState('error')
        setProgress((prev) => ({ ...prev, error: res?.error || 'Download failed.' }))
      }
    } catch (err: any) {
      setDownloadState('error')
      setProgress((prev) => ({ ...prev, error: err.message }))
    }
  }

  const handlePause = async () => {
    await (window as any).api?.updaterPauseDownload?.()
    setDownloadState('paused')
  }

  const handleResume = async () => {
    setDownloadState('downloading')
    const res = await (window as any).api?.updaterResumeDownload?.()
    if (res?.success && res?.filePath) {
      setDownloadedFilePath(res.filePath)
      setDownloadState('ready_to_install')
      setTimeout(() => {
        handleInstall(res.filePath)
      }, 500)
    }
  }

  const handleCancel = async () => {
    await (window as any).api?.updaterCancelDownload?.()
    setDownloadState('idle')
    setInstallMessage(null)
    setProgress({
      percent: 0,
      transferred: 0,
      total: updateInfo.packageInfo?.fileSize || 0,
      speed: 0,
      remainingSeconds: 0
    })
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New Version Available"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(4, 6, 12, 0.84)',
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
          border: '1px solid rgba(45, 212, 191, 0.35)',
          borderRadius: '18px',
          boxShadow: '0 28px 70px rgba(0, 0, 0, 0.78), 0 0 40px rgba(45, 212, 191, 0.14)',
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
            background: 'linear-gradient(135deg, rgba(45, 212, 191, 0.14) 0%, rgba(99, 102, 241, 0.12) 100%)',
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
                background: 'linear-gradient(135deg, rgba(45, 212, 191, 0.22), rgba(99, 102, 241, 0.22))',
                border: '1px solid rgba(45, 212, 191, 0.45)',
                color: '#2DD4BF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {UIcons.rocket}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#F8FAFC' }}>
                  New Version Available
                </h3>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(45, 212, 191, 0.18)',
                    color: '#2DD4BF',
                    border: '1px solid rgba(45, 212, 191, 0.35)'
                  }}
                >
                  OPTIONAL
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#94A3B8' }}>
                AntiProfiles v{displayLatestVersion}
                {updateInfo.packageInfo?.platformLabel ? ` • ${updateInfo.packageInfo.platformLabel}` : ''}
              </p>
            </div>
          </div>

          {downloadState !== 'installing' && (
            <button
              type="button"
              onClick={handleSkipUpdate}
              title="Skip update for now"
              style={{
                background: 'rgba(148, 163, 184, 0.1)',
                border: '1px solid rgba(148, 163, 184, 0.18)',
                borderRadius: '8px',
                color: '#94A3B8',
                cursor: 'pointer',
                width: '32px',
                height: '32px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {UIcons.x}
            </button>
          )}
        </div>

        {/* Content Body */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Version Comparison Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              backgroundColor: '#090D16',
              borderRadius: '12px',
              border: '1px solid rgba(148, 163, 184, 0.14)'
            }}
          >
            <div>
              <div style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700, letterSpacing: '0.04em' }}>
                CURRENT VERSION
              </div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#94A3B8' }}>v{displayCurrentVersion}</div>
            </div>
            <div style={{ fontSize: '18px', color: '#2DD4BF' }}>➔</div>
            <div>
              <div style={{ fontSize: '10.5px', color: '#2DD4BF', fontWeight: 700, letterSpacing: '0.04em' }}>
                LATEST VERSION
              </div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: '#F8FAFC' }}>v{displayLatestVersion}</div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', color: '#64748B', fontWeight: 700, letterSpacing: '0.04em' }}>
                PACKAGE SIZE
              </div>
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#E2E8F0' }}>
                {formatSize(progress.total || updateInfo.packageInfo?.fileSize || 0)}
              </div>
            </div>
          </div>

          {/* Release Notes */}
          <div>
            <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#CBD5E1', marginBottom: '6px', letterSpacing: '0.04em' }}>
              WHAT&apos;S NEW IN THIS RELEASE:
            </div>
            <div
              style={{
                maxHeight: '120px',
                overflowY: 'auto',
                padding: '12px 14px',
                backgroundColor: '#090D16',
                borderRadius: '10px',
                border: '1px solid rgba(148, 163, 184, 0.14)',
                color: '#CBD5E1',
                fontSize: '12.5px',
                lineHeight: 1.6,
                whiteSpace: 'pre-wrap'
              }}
            >
              {updateInfo.releaseNotes ||
                '• Performance enhancements, UI upgrades, and bug fixes.\n• Fingerprint stealth & proxy stability improvements.'}
            </div>
          </div>

          {/* Download & Real-Time Install Progress */}
          {downloadState !== 'idle' && (
            <div
              style={{
                padding: '16px',
                backgroundColor: '#090D16',
                borderRadius: '12px',
                border: '1px solid rgba(148, 163, 184, 0.16)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                <span style={{ fontWeight: 600, color: '#F8FAFC', display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                  {downloadState === 'downloading' && <>{UIcons.download} Downloading Update Package...</>}
                  {downloadState === 'paused' && <>{UIcons.pause} Download Paused</>}
                  {downloadState === 'verifying' && <>{UIcons.shieldCheck} Finalizing Package...</>}
                  {downloadState === 'ready_to_install' && <>{UIcons.checkCircle} Verified! Starting Installer...</>}
                  {downloadState === 'installing' && (
                    <>{UIcons.refresh} {installMessage || 'Installing & Relaunching AntiProfiles...'}</>
                  )}
                  {downloadState === 'error' && <>{UIcons.alert} Update Failed</>}
                </span>
                <span style={{ color: '#2DD4BF', fontWeight: 800 }}>{progress.percent}%</span>
              </div>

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
                    background:
                      downloadState === 'error'
                        ? '#EF4444'
                        : 'linear-gradient(90deg, #2DD4BF 0%, #06B6D4 55%, #6366F1 100%)',
                    borderRadius: '999px',
                    transition: 'width 0.2s ease-out'
                  }}
                />
              </div>

              {downloadState === 'downloading' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: '#94A3B8' }}>
                  <span>
                    {formatSize(progress.transferred)} / {formatSize(progress.total)}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {UIcons.bolt} {formatSpeed(progress.speed)}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {UIcons.clock} {formatTime(progress.remainingSeconds)}
                  </span>
                </div>
              )}

              {downloadState === 'error' && progress.error && (
                <div style={{ fontSize: '12px', color: '#FCA5A5', marginTop: '2px' }}>{progress.error}</div>
              )}
            </div>
          )}

          {/* Running Profiles Safe-Save Notice */}
          {runningProfilesCount > 0 && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                backgroundColor: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#FCD34D',
                fontSize: '12px',
                fontWeight: 600
              }}
            >
              {runningProfilesCount} active browser profile{runningProfilesCount > 1 ? 's are' : ' is'} running. Installing
              will safely save all cookies &amp; sessions before restarting.
            </div>
          )}

          <div style={{ fontSize: '11.5px', color: '#94A3B8', display: 'flex', alignItems: 'center', gap: '7px' }}>
            {UIcons.shieldCheck}
            <span>Your profiles, cookies, proxies, and database remain 100% safe and intact.</span>
          </div>
        </div>

        {/* Footer Actions */}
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

          <div style={{ display: 'flex', gap: '10px', marginLeft: 'auto', alignItems: 'center' }}>
            {downloadState !== 'downloading' && downloadState !== 'installing' && (
              <button
                type="button"
                onClick={handleSkipUpdate}
                style={{
                  padding: '9px 16px',
                  borderRadius: '9px',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  backgroundColor: 'rgba(15, 23, 42, 0.65)',
                  color: '#CBD5E1',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer'
                }}
              >
                Skip for Now
              </button>
            )}

            {downloadState === 'downloading' && (
              <>
                <button
                  type="button"
                  onClick={handlePause}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '9px',
                    border: '1px solid rgba(245, 158, 11, 0.5)',
                    backgroundColor: 'rgba(245, 158, 11, 0.14)',
                    color: '#FBBF24',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  {UIcons.pause}
                  <span>Pause</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '9px',
                    border: '1px solid rgba(239, 68, 68, 0.5)',
                    backgroundColor: 'rgba(239, 68, 68, 0.14)',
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
                  <span>Retry Update</span>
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
                  background: 'linear-gradient(135deg, #2DD4BF, #06B6D4)',
                  color: '#04131A',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 16px rgba(45,212,191,0.32)'
                }}
              >
                {UIcons.download}
                <span>Update &amp; Install Now</span>
              </button>
            )}

            {downloadState === 'ready_to_install' && (
              <button
                type="button"
                onClick={() => handleInstall()}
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
                <span>Install &amp; Restart Now</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
