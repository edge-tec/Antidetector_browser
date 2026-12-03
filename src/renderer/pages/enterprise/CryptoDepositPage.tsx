import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import type { ShowToastFn } from '../../types/enterprise'

const STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  pending: { bg: 'rgba(148,163,184,0.18)', fg: '#94A3B8' },
  detected: { bg: 'rgba(59,130,246,0.18)', fg: '#60A5FA' },
  confirming: { bg: 'rgba(245,158,11,0.18)', fg: '#F59E0B' },
  confirmed: { bg: 'rgba(16,185,129,0.18)', fg: '#34D399' },
  paid: { bg: 'rgba(34,197,94,0.22)', fg: '#22C55E' },
  credited: { bg: 'rgba(34,197,94,0.22)', fg: '#22C55E' },
  active: { bg: 'rgba(34,197,94,0.22)', fg: '#22C55E' },
  expired: { bg: 'rgba(239,68,68,0.18)', fg: '#F87171' },
  failed: { bg: 'rgba(239,68,68,0.22)', fg: '#EF4444' },
  refunded: { bg: 'rgba(168,85,247,0.2)', fg: '#C084FC' }
}

function AddressQrPreview({ value, qrUrl }: { value: string; qrUrl?: string }) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [qrUrl, value])

  const effectiveQrUrl =
    qrUrl || (value ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(value)}` : '')

  if (effectiveQrUrl && !imgFailed) {
    return (
      <img
        src={effectiveQrUrl}
        alt="Crypto Deposit QR"
        width={152}
        height={152}
        onError={() => setImgFailed(true)}
        style={{
          background: '#FFFFFF',
          padding: 8,
          borderRadius: 10,
          border: '1px solid var(--color-border)',
          objectFit: 'contain'
        }}
      />
    )
  }

  // Offline deterministic SVG fallback
  const size = 21
  let seed = 2166136261
  for (let i = 0; i < value.length; i++) {
    seed ^= value.charCodeAt(i)
    seed = Math.imul(seed, 16777619)
  }
  const cells: React.ReactElement[] = []
  const isFinder = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7)

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false
      if (isFinder(r, c)) {
        const lr = r < 7 ? r : r - (size - 7)
        const lc = c < 7 ? c : c - (size - 7)
        dark = lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4)
      } else {
        const h = Math.imul(seed ^ (r * 31 + c * 17), 2654435761) >>> 0
        dark = (h & 1) === 1
      }
      if (dark) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#111827" />)
    }
  }
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={152}
      height={152}
      style={{ background: '#FFFFFF', padding: 10, borderRadius: 10, border: '1px solid var(--color-border)' }}
    >
      {cells}
    </svg>
  )
}

interface CryptoDepositPageProps {
  showToast: ShowToastFn
  onLicenseUpdated?: () => void
}

export function CryptoDepositPage({ showToast, onLicenseUpdated }: CryptoDepositPageProps) {
  const { sessionToken } = useAuth()
  const billingApi = (window as any)?.api?.billing
  const rootApi = (window as any)?.api

  const [loading, setLoading] = useState(true)
  const [serverError, setServerError] = useState<string | null>(null)
  const [walletBalanceUsd, setWalletBalanceUsd] = useState(0)
  const [proxyWalletBalanceUsd, setProxyWalletBalanceUsd] = useState(0)
  const [subscription, setSubscription] = useState<any | null>(null)
  const [plans, setPlans] = useState<any[]>([])
  const [gateways, setGateways] = useState<any[]>([])
  const [networks, setNetworks] = useState<any[]>([])
  const [invoices, setInvoices] = useState<any[]>([])

  // Plan Upgrade / Renew UI state
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly')
  const [planBusyId, setPlanBusyId] = useState<string | null>(null)

  // Crypto Deposit UI state
  const [selectedNetId, setSelectedNetId] = useState('')
  const [usdAmount, setUsdAmount] = useState('50')
  const [liveRate, setLiveRate] = useState<{ rateUsd: number; source: string } | null>(null)
  const [activeCryptoInvoice, setActiveCryptoInvoice] = useState<any | null>(null)
  const [txHashInput, setTxHashInput] = useState('')
  const [cryptoBusy, setCryptoBusy] = useState(false)

  // Stripe / Card Deposit UI state
  const [cardAmountUsd, setCardAmountUsd] = useState('50')
  const [activeCardSession, setActiveCardSession] = useState<any | null>(null)
  const [cardBusy, setCardBusy] = useState(false)

  const cryptoSectionRef = useRef<HTMLDivElement | null>(null)
  const plansSectionRef = useRef<HTMLDivElement | null>(null)

  const selectedNet = networks.find((n) => n.id === selectedNetId) || null
  const stripeGateway = gateways.find((g) => g.gateway_key === 'stripe')
  const bachsGateway = gateways.find((g) => g.gateway_key === 'bachs')
  const cryptoGateway = gateways.find((g) => g.gateway_key === 'crypto')

  const stripeEnabled = Boolean(stripeGateway?.is_enabled)
  const bachsEnabled = Boolean(bachsGateway?.is_enabled)
  const preferredCardGateway: 'stripe' | 'bachs' = stripeEnabled ? 'stripe' : bachsEnabled ? 'bachs' : 'stripe'

  const loadSummary = useCallback(async (silent = false) => {
    if (!billingApi?.getSummary) {
      setServerError('Cloud Billing IPC bridge is unavailable.')
      setLoading(false)
      return
    }
    try {
      const res = await billingApi.getSummary(sessionToken || undefined)
      if (!res?.success) {
        setServerError(res?.error || 'Could not load cloud billing data. Please check your connection or sign in again.')
        if (!silent && res?.error) showToast('error', res.error)
        return
      }
      setServerError(null)
      setWalletBalanceUsd(Number(res.walletBalanceUsd || 0))
      setProxyWalletBalanceUsd(Number(res.proxyWalletBalanceUsd || 0))
      setSubscription(res.subscription || null)
      setPlans(Array.isArray(res.plans) ? res.plans : [])
      setGateways(Array.isArray(res.gateways) ? res.gateways : [])
      const nets = Array.isArray(res.cryptoNetworks) ? res.cryptoNetworks : []
      setNetworks(nets)
      setSelectedNetId((prev) => {
        if (prev && nets.some((n: any) => n.id === prev)) return prev
        const firstConfigured = nets.find((n: any) => n.configured)
        return firstConfigured?.id || nets[0]?.id || ''
      })
      setInvoices(Array.isArray(res.invoices) ? res.invoices : [])
    } catch (err: any) {
      setServerError(err.message || 'Failed to connect to billing server.')
      if (!silent) showToast('error', err.message || 'Failed to load billing summary.')
    } finally {
      setLoading(false)
    }
  }, [billingApi, sessionToken, showToast])

  useEffect(() => {
    loadSummary(true)
  }, [loadSummary])

  // Fetch live crypto exchange rate whenever selected network changes
  useEffect(() => {
    if (!billingApi?.getCryptoRate || !selectedNet?.symbol) return
    let cancelled = false
    billingApi
      .getCryptoRate(selectedNet.symbol)
      .then((r: any) => {
        if (!cancelled && r?.success && r.rateUsd) {
          setLiveRate({ rateUsd: Number(r.rateUsd), source: r.source || 'live' })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [billingApi, selectedNet?.symbol])

  const openCheckoutUrl = (url: string) => {
    if (!url) return
    if (rootApi?.openExternal) {
      rootApi.openExternal(url)
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  // ── 1. Create Crypto Invoice (Wallet Deposit OR Direct Plan Purchase/Renewal) ──
  const createCryptoCheckout = async (opts: {
    planId: string
    planLabel: string
    amountUsd?: number
    cycle?: 'monthly' | 'yearly'
  }) => {
    if (!billingApi?.createCheckout) {
      return showToast('error', 'Billing API is unavailable.')
    }
    const targetNetwork = selectedNetId || networks.find((n) => n.configured)?.id || 'usdt-tron'
    if (opts.planId === 'wallet_deposit') {
      const amt = Number(opts.amountUsd)
      if (!Number.isFinite(amt) || amt < 1) {
        return showToast('warning', 'Enter a valid USD deposit amount ($1.00 minimum).')
      }
    }

    setCryptoBusy(true)
    if (opts.planId !== 'wallet_deposit') setPlanBusyId(opts.planId)
    try {
      const res = await billingApi.createCheckout(
        {
          plan_id: opts.planId,
          gateway: 'crypto',
          amount: opts.planId === 'wallet_deposit' ? Number(opts.amountUsd) : undefined,
          network: targetNetwork,
          billing_cycle: opts.cycle || billingCycle
        },
        sessionToken || undefined
      )

      if (!res?.success) {
        throw new Error(res?.error || 'Failed to generate crypto deposit invoice.')
      }

      const inv = {
        invoiceNumber: res.invoiceNumber,
        planId: opts.planId,
        planLabel: opts.planLabel,
        status: 'pending',
        payAddress: res.payAddress,
        payAmount: res.payAmount,
        payCoin: res.payCoin,
        networkId: res.networkId || targetNetwork,
        network: res.network || '',
        networkLabel: res.networkLabel || targetNetwork,
        standard: res.standard || '',
        rateUsd: Number(res.rateUsd || 1),
        amountUsd: Number(res.amountUsd || opts.amountUsd || 0),
        requiredConfirmations: Number(res.requiredConfirmations || 12),
        confirmations: 0,
        mode: res.mode || 'direct',
        qrUrl: res.qrUrl,
        expiresAt: res.expiresAt,
        instructions: res.instructions || ''
      }
      setActiveCryptoInvoice(inv)
      setTxHashInput('')
      showToast('success', `Crypto invoice ${inv.invoiceNumber} created! Send ${inv.payAmount} ${inv.payCoin}.`)
      await loadSummary(true)
      cryptoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } catch (err: any) {
      showToast('error', err.message || 'Crypto invoice creation failed.')
    } finally {
      setCryptoBusy(false)
      setPlanBusyId(null)
    }
  }

  // ── 2. Verify Crypto Invoice (Auto-Poll + Manual Button + TxHash) ──
  const handleVerifyCrypto = useCallback(
    async (silent = false, manualTxHash?: string) => {
      if (!billingApi?.verifyCrypto || !activeCryptoInvoice?.invoiceNumber) return
      if (activeCryptoInvoice.status === 'paid' || activeCryptoInvoice.status === 'confirmed') return
      if (!silent) setCryptoBusy(true)
      try {
        const res = await billingApi.verifyCrypto(
          activeCryptoInvoice.invoiceNumber,
          manualTxHash !== undefined ? manualTxHash : txHashInput.trim(),
          sessionToken || undefined
        )
        if (res?.confirmed || res?.packageActivated || res?.status === 'paid') {
          setActiveCryptoInvoice((prev: any) =>
            prev
              ? {
                  ...prev,
                  status: 'paid',
                  txHash: res.txHash || prev.txHash,
                  confirmations: res.confirmations ?? prev.requiredConfirmations,
                  sweepStatus: res.sweep?.swept ? 'swept' : prev.sweepStatus
                }
              : null
          )
          showToast(
            'success',
            res.message ||
              (activeCryptoInvoice.planId === 'wallet_deposit'
                ? 'Crypto deposit confirmed & credited to your USD wallet!'
                : 'Crypto payment confirmed & subscription activated!')
          )
          await loadSummary(true)
          onLicenseUpdated?.()
        } else if (res?.success) {
          setActiveCryptoInvoice((prev: any) =>
            prev
              ? {
                  ...prev,
                  status: res.status || prev.status,
                  confirmations: res.confirmations ?? prev.confirmations,
                  txHash: res.txHash || prev.txHash
                }
              : null
          )
          if (!silent) {
            showToast('info', res.reason || res.message || 'Scanning blockchain for incoming payment...')
          }
        } else if (!silent && res?.error) {
          showToast('warning', res.error)
        }
      } catch (err: any) {
        if (!silent) showToast('error', err.message || 'Blockchain verification failed.')
      } finally {
        if (!silent) setCryptoBusy(false)
      }
    },
    [billingApi, activeCryptoInvoice, txHashInput, sessionToken, showToast, loadSummary, onLicenseUpdated]
  )

  // Auto-poll active pending crypto invoice every 10 seconds
  useEffect(() => {
    if (!activeCryptoInvoice || activeCryptoInvoice.status === 'paid' || activeCryptoInvoice.status === 'expired') return
    const timer = setInterval(() => {
      handleVerifyCrypto(true, '')
    }, 10_000)
    return () => clearInterval(timer)
  }, [activeCryptoInvoice, handleVerifyCrypto])

  // ── 3. Create Card Checkout (Stripe or Bachs.io — Wallet Deposit OR Subscription) ──
  const createCardCheckout = async (opts: {
    gateway: 'stripe' | 'bachs'
    planId: string
    planLabel: string
    amountUsd?: number
    cycle?: 'monthly' | 'yearly'
  }) => {
    if (!billingApi?.createCheckout) {
      return showToast('error', 'Billing API is unavailable.')
    }
    if (opts.planId === 'wallet_deposit') {
      const amt = Number(opts.amountUsd)
      if (!Number.isFinite(amt) || amt < 1) {
        return showToast('warning', 'Enter a valid USD amount ($1.00 minimum).')
      }
    }

    setCardBusy(true)
    if (opts.planId !== 'wallet_deposit') setPlanBusyId(opts.planId)
    try {
      const res = await billingApi.createCheckout(
        {
          plan_id: opts.planId,
          gateway: opts.gateway,
          amount: opts.planId === 'wallet_deposit' ? Number(opts.amountUsd) : undefined,
          billing_cycle: opts.cycle || billingCycle
        },
        sessionToken || undefined
      )

      if (!res?.success) {
        throw new Error(res?.error || `Failed to create ${opts.gateway.toUpperCase()} checkout session.`)
      }

      const checkoutUrl = res.checkoutUrl || res.checkout_url || ''
      const sess = {
        gateway: opts.gateway,
        invoiceNumber: res.invoiceNumber,
        sessionId: res.sessionId || '',
        checkoutUrl,
        amountUsd: Number(res.amount ?? opts.amountUsd ?? 0),
        planId: opts.planId,
        planLabel: opts.planLabel,
        sandbox: Boolean(res.sandbox),
        status: res.sandbox ? 'paid' : 'pending'
      }
      setActiveCardSession(sess)

      if (res.sandbox) {
        showToast('success', res.message || `Test ${opts.gateway.toUpperCase()} payment completed!`)
        await loadSummary(true)
        onLicenseUpdated?.()
      } else if (checkoutUrl) {
        openCheckoutUrl(checkoutUrl)
        showToast(
          'info',
          `${opts.gateway === 'stripe' ? 'Stripe' : 'Card'} Checkout opened in your browser. Waiting for automatic payment confirmation...`
        )
        await loadSummary(true)
      } else {
        throw new Error('Payment gateway did not return a checkout URL.')
      }
    } catch (err: any) {
      showToast('error', err.message || 'Card checkout failed.')
    } finally {
      setCardBusy(false)
      setPlanBusyId(null)
    }
  }

  // ── 4. Verify Card Checkout Session (Stripe / Bachs) ──
  const handleVerifyCard = useCallback(
    async (sessionObj: any, silent = false) => {
      if (!billingApi?.verifyCard || !sessionObj?.invoiceNumber) return
      try {
        const res = await billingApi.verifyCard(
          sessionObj.gateway || 'stripe',
          sessionObj.invoiceNumber,
          sessionObj.sessionId || '',
          sessionToken || undefined
        )
        if (res?.paid || res?.status === 'paid') {
          setActiveCardSession((prev: any) =>
            prev && prev.invoiceNumber === sessionObj.invoiceNumber ? { ...prev, status: 'paid' } : prev
          )
          showToast(
            'success',
            res.message ||
              (sessionObj.planId === 'wallet_deposit'
                ? 'Card payment verified! USD wallet balance credited.'
                : 'Card payment verified! Your subscription is now active.')
          )
          await loadSummary(true)
          onLicenseUpdated?.()
        } else if (!silent) {
          showToast('info', res?.message || 'Awaiting payment confirmation...')
        }
      } catch (err: any) {
        if (!silent) showToast('error', err.message || 'Card verification failed.')
      }
    },
    [billingApi, sessionToken, showToast, loadSummary, onLicenseUpdated]
  )

  // Auto-poll pending Stripe / Bachs checkout session every 4 seconds
  useEffect(() => {
    if (!activeCardSession || activeCardSession.status === 'paid') return
    const timer = setInterval(() => {
      handleVerifyCard(activeCardSession, true)
    }, 4_000)
    return () => clearInterval(timer)
  }, [activeCardSession, handleVerifyCard])

  // ── 5. Pay for Subscription Upgrade / Renew Instantly from Cloud USD Wallet ──
  const handlePayWithWallet = async (plan: any) => {
    if (!billingApi?.payWithWallet) {
      return showToast('error', 'Wallet billing API unavailable.')
    }
    const price = billingCycle === 'yearly' ? Number(plan.yearly_total_price || 0) : Number(plan.monthly_price || 0)
    if (walletBalanceUsd < price) {
      const shortfall = Math.max(0.01, price - walletBalanceUsd).toFixed(2)
      showToast(
        'warning',
        `Insufficient USD balance ($${walletBalanceUsd.toFixed(2)}). Please deposit at least $${shortfall} more via Crypto or Stripe below.`
      )
      cryptoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }

    setPlanBusyId(plan.id)
    try {
      const res = await billingApi.payWithWallet(plan.id, billingCycle, sessionToken || undefined)
      if (!res?.success) {
        throw new Error(res?.error || 'Failed to activate plan using wallet balance.')
      }
      showToast('success', res.message || `Activated ${plan.name} (${billingCycle})!`)
      await loadSummary(true)
      onLicenseUpdated?.()
    } catch (err: any) {
      showToast('error', err.message || 'Wallet payment failed.')
    } finally {
      setPlanBusyId(null)
    }
  }

  // Inspect an existing invoice from history
  const handleInspectInvoice = (inv: any) => {
    if (inv.gateway === 'crypto' && inv.crypto?.payAddress) {
      setActiveCryptoInvoice({
        invoiceNumber: inv.invoiceNumber,
        planId: inv.planId,
        planLabel: inv.planName,
        status: inv.status,
        payAddress: inv.crypto.payAddress,
        payAmount: inv.crypto.payAmount,
        payCoin: inv.crypto.symbol,
        networkId: inv.crypto.networkId,
        network: inv.crypto.network,
        networkLabel: inv.crypto.networkLabel,
        standard: inv.crypto.standard,
        rateUsd: inv.crypto.rateUsd,
        amountUsd: inv.amountUsd,
        requiredConfirmations: inv.crypto.requiredConfirmations || 12,
        confirmations: inv.status === 'paid' ? inv.crypto.requiredConfirmations || 12 : 0,
        mode: inv.crypto.mode || 'direct',
        txHash: inv.crypto.txHash || '',
        sweepStatus: inv.crypto.sweepStatus || '',
        expiresAt: inv.expiresAt
      })
      setTxHashInput(inv.crypto.txHash || '')
      cryptoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (inv.gateway === 'stripe' || inv.gateway === 'bachs') {
      const sess = {
        gateway: inv.gateway,
        invoiceNumber: inv.invoiceNumber,
        sessionId: inv.transactionId || '',
        amountUsd: inv.amountUsd,
        planId: inv.planId,
        planLabel: inv.planName,
        status: inv.status
      }
      setActiveCardSession(sess)
      if (inv.status !== 'paid') {
        handleVerifyCard(sess, false)
      }
    }
  }

  if (loading) {
    return (
      <div className="loading-state">
        <div className="loading-spinner" />
        <span>Loading Live Cloud Billing, Packages & Deposit Gateway...</span>
      </div>
    )
  }

  const currentPlanId = subscription?.plan_id || 'plan_free'
  const currentPlanObj = plans.find((p) => p.id === currentPlanId)
  const canRenewCurrent = Boolean(currentPlanObj && Number(currentPlanObj.monthly_price || 0) > 0)

  return (
    <div>
      {/* Page Header */}
      <div className="page-header" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 className="page-title">Billing, Subscription & Instant Deposit</h1>
          <p className="page-subtitle">
            Manage Current Package, Upgrade or Renew Plans, and Deposit Funds via Stripe, Card, or In-House Crypto
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="card" style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="text-secondary" style={{ fontSize: 12 }}>Account Wallet:</span>
            <strong style={{ fontSize: 18, color: '#22C55E' }}>${walletBalanceUsd.toFixed(2)}</strong>
          </div>
          {proxyWalletBalanceUsd > 0 && (
            <div className="card" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="text-secondary" style={{ fontSize: 11 }}>Proxy Wallet:</span>
              <strong style={{ fontSize: 14, color: '#38BDF8' }}>${proxyWalletBalanceUsd.toFixed(2)}</strong>
            </div>
          )}
          <button
            className="btn btn-secondary"
            onClick={() => {
              loadSummary(false)
              onLicenseUpdated?.()
            }}
          >
            ↻ Refresh
          </button>
        </div>
      </div>

      {serverError && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            marginBottom: 16,
            border: '1px solid rgba(239,68,68,0.4)',
            background: 'rgba(239,68,68,0.1)',
            color: '#FCA5A5',
            fontSize: 13
          }}
        >
          ⚠️ {serverError}
        </div>
      )}

      {/* ── SECTION A: CURRENT PACKAGE & SUBSCRIPTION STATUS ── */}
      <div
        className="card"
        style={{
          padding: 20,
          marginBottom: 20,
          border: subscription?.is_expired
            ? '1px solid rgba(239,68,68,0.45)'
            : '1px solid rgba(45,212,191,0.35)',
          background: 'linear-gradient(135deg, rgba(15,23,42,0.92), rgba(17,24,39,0.85))'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: '#94A3B8', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                Current Package
              </span>
              <span
                style={{
                  padding: '3px 9px',
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 800,
                  background: (STATUS_COLORS[subscription?.status || 'active'] || STATUS_COLORS.active).bg,
                  color: (STATUS_COLORS[subscription?.status || 'active'] || STATUS_COLORS.active).fg
                }}
              >
                {String(subscription?.status || 'FREE').toUpperCase()}
              </span>
            </div>
            <h2 style={{ margin: '0 0 6px', fontSize: 22, color: '#F8FAFC' }}>
              {subscription?.plan_name || 'Free Plan'}
            </h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12.5, color: '#CBD5E1' }}>
              <span>
                Profiles Limit: <strong style={{ color: '#2DD4BF' }}>{subscription?.profile_limit ?? 3}</strong>
              </span>
              <span>
                Devices / Team: <strong style={{ color: '#2DD4BF' }}>{subscription?.device_limit ?? subscription?.team_limit ?? 1}</strong>
              </span>
              <span>
                API: <strong style={{ color: '#2DD4BF' }}>{subscription?.api_limit || 'Basic'}</strong>
              </span>
              {subscription?.expires_at && (
                <span>
                  {subscription.is_expired ? 'Expired On:' : 'Valid Until:'}{' '}
                  <strong style={{ color: subscription.is_expired ? '#F87171' : '#34D399' }}>
                    {new Date(subscription.expires_at).toLocaleDateString()}
                    {!subscription.is_expired && ` (${subscription.days_remaining} days left)`}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {canRenewCurrent && currentPlanObj && (
              <>
                <button
                  className="btn btn-primary"
                  disabled={planBusyId === currentPlanObj.id || cardBusy || cryptoBusy}
                  onClick={() =>
                    walletBalanceUsd >=
                    (billingCycle === 'yearly' ? currentPlanObj.yearly_total_price : currentPlanObj.monthly_price)
                      ? handlePayWithWallet(currentPlanObj)
                      : createCardCheckout({
                          gateway: preferredCardGateway,
                          planId: currentPlanObj.id,
                          planLabel: `${currentPlanObj.name} Renewal`
                        })
                  }
                >
                  🔄 Renew {currentPlanObj.name} Now
                </button>
                <button
                  className="btn btn-secondary"
                  disabled={planBusyId === currentPlanObj.id || cryptoBusy}
                  onClick={() =>
                    createCryptoCheckout({
                      planId: currentPlanObj.id,
                      planLabel: `${currentPlanObj.name} Renewal (${billingCycle})`
                    })
                  }
                >
                  ₿ Renew with Crypto
                </button>
              </>
            )}
            <button
              className="btn btn-secondary"
              onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              ⬆️ Upgrade Package
            </button>
          </div>
        </div>
      </div>

      {/* ── SECTION B: PACKAGE UPGRADE & SUBSCRIPTION RENEWAL PLANS ── */}
      <div ref={plansSectionRef} className="card" style={{ padding: 20, marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>Upgrade Package or Renew Subscription</h3>
            <p className="text-secondary" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Pay instantly from your USD Wallet Balance, by Stripe / Card, or directly with Crypto (auto-activates immediately).
            </p>
          </div>
          <div style={{ display: 'inline-flex', background: 'rgba(15,23,42,0.8)', border: '1px solid var(--color-border)', borderRadius: 10, padding: 3 }}>
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                background: billingCycle === 'monthly' ? '#2DD4BF' : 'transparent',
                color: billingCycle === 'monthly' ? '#04131A' : '#94A3B8'
              }}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                background: billingCycle === 'yearly' ? '#2DD4BF' : 'transparent',
                color: billingCycle === 'yearly' ? '#04131A' : '#94A3B8'
              }}
            >
              Yearly (Save 20%)
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(245px, 1fr))', gap: 14 }}>
          {plans
            .filter((p) => Number(p.monthly_price || 0) > 0 || p.id === currentPlanId)
            .map((plan) => {
              const isCurrent = plan.id === currentPlanId
              const isFree = Number(plan.monthly_price || 0) <= 0
              const chargeUsd =
                billingCycle === 'yearly' ? Number(plan.yearly_total_price || 0) : Number(plan.monthly_price || 0)
              const monthlyEquiv =
                billingCycle === 'yearly'
                  ? Number(plan.yearly_monthly_equivalent || chargeUsd / 12)
                  : Number(plan.monthly_price || 0)
              const isBusy = planBusyId === plan.id
              const hasEnoughWallet = walletBalanceUsd >= chargeUsd && chargeUsd > 0

              return (
                <div
                  key={plan.id}
                  style={{
                    padding: 16,
                    borderRadius: 12,
                    border: isCurrent
                      ? '1.5px solid #2DD4BF'
                      : plan.is_popular
                        ? '1px solid rgba(99,102,241,0.55)'
                        : '1px solid var(--color-border)',
                    background: isCurrent ? 'rgba(45,212,191,0.06)' : 'var(--color-bg-tertiary)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 12
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <strong style={{ fontSize: 16, color: '#F8FAFC' }}>{plan.name}</strong>
                      {isCurrent ? (
                        <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(45,212,191,0.2)', color: '#2DD4BF' }}>
                          CURRENT PLAN
                        </span>
                      ) : plan.badge ? (
                        <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'rgba(99,102,241,0.22)', color: '#A5B4FC' }}>
                          {plan.badge}
                        </span>
                      ) : null}
                    </div>
                    <div style={{ marginBottom: 8 }}>
                      <span style={{ fontSize: 24, fontWeight: 800, color: '#FFF' }}>
                        ${monthlyEquiv.toFixed(0)}
                      </span>
                      <span style={{ fontSize: 12, color: '#94A3B8' }}>/mo</span>
                      {billingCycle === 'yearly' && chargeUsd > 0 && (
                        <div style={{ fontSize: 11, color: '#2DD4BF' }}>Billed ${chargeUsd.toFixed(2)} / year</div>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: '#CBD5E1', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div>✓ <strong>{plan.profile_limit}</strong> Browser Profiles</div>
                      <div>✓ <strong>{plan.team_limit}</strong> Devices / Team Seats</div>
                      <div>✓ API: <strong>{plan.api_limit || 'Standard'}</strong></div>
                      {plan.description && <div style={{ color: '#94A3B8', marginTop: 2 }}>{plan.description}</div>}
                    </div>
                  </div>

                  {isFree ? (
                    <button className="btn btn-secondary btn-sm" disabled style={{ width: '100%' }}>
                      {isCurrent ? 'Active Free Tier' : 'Free Tier'}
                    </button>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={isBusy}
                        onClick={() => handlePayWithWallet(plan)}
                        style={{
                          width: '100%',
                          background: hasEnoughWallet ? '#22C55E' : undefined,
                          color: hasEnoughWallet ? '#04131A' : undefined,
                          fontWeight: 700
                        }}
                      >
                        {isBusy
                          ? 'Processing...'
                          : isCurrent
                            ? `💰 Renew with Wallet ($${chargeUsd.toFixed(2)})`
                            : `💰 Upgrade with Wallet ($${chargeUsd.toFixed(2)})`}
                      </button>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy || cardBusy}
                          onClick={() =>
                            createCardCheckout({
                              gateway: preferredCardGateway,
                              planId: plan.id,
                              planLabel: `${plan.name} (${billingCycle})`
                            })
                          }
                        >
                          💳 {stripeEnabled ? 'Stripe' : 'Card'}
                        </button>
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={isBusy || cryptoBusy}
                          onClick={() =>
                            createCryptoCheckout({
                              planId: plan.id,
                              planLabel: `${plan.name} (${billingCycle})`
                            })
                          }
                        >
                          ₿ Crypto
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
        </div>
      </div>

      {/* ── SECTION C1: INSTANT STRIPE / CARD WALLET DEPOSIT ── */}
      <div
        className="card"
        style={{
          padding: 18,
          marginBottom: 20,
          border: '1px solid rgba(99,102,241,0.38)',
          background: 'linear-gradient(135deg, rgba(30,27,75,0.45), rgba(15,23,42,0.88))'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
              💳 Instant Stripe / Card Wallet Deposit (Auto-Verify)
            </h3>
            <p className="text-secondary" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Deposit USD into your account wallet via official hosted checkout. Balance credits automatically upon completion.
            </p>
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {['10', '25', '50', '100', '250'].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCardAmountUsd(amt)}
                  style={{
                    padding: '3px 9px',
                    fontSize: 11,
                    borderColor: cardAmountUsd === amt ? '#2DD4BF' : undefined,
                    color: cardAmountUsd === amt ? '#2DD4BF' : undefined
                  }}
                >
                  ${amt}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>USD:</span>
              <input
                type="number"
                min="1"
                step="1"
                className="form-input"
                value={cardAmountUsd}
                onChange={(e) => setCardAmountUsd(e.target.value)}
                style={{ width: 96 }}
              />
            </div>

            {(stripeEnabled || !bachsEnabled) && (
              <button
                className="btn btn-primary"
                disabled={cardBusy}
                onClick={() =>
                  createCardCheckout({
                    gateway: 'stripe',
                    planId: 'wallet_deposit',
                    planLabel: `Wallet Deposit ($${cardAmountUsd})`,
                    amountUsd: Number(cardAmountUsd)
                  })
                }
              >
                {cardBusy ? 'Opening Stripe...' : '💳 Pay with Stripe'}
              </button>
            )}

            {bachsEnabled && (
              <button
                className="btn btn-primary"
                disabled={cardBusy}
                onClick={() =>
                  createCardCheckout({
                    gateway: 'bachs',
                    planId: 'wallet_deposit',
                    planLabel: `Wallet Deposit ($${cardAmountUsd})`,
                    amountUsd: Number(cardAmountUsd)
                  })
                }
                style={{ background: 'linear-gradient(135deg, #2DD4BF, #06B6D4)', color: '#04131A', fontWeight: 800 }}
              >
                {cardBusy ? 'Opening Card Checkout...' : '💳 Pay with Card (Visa/MC)'}
              </button>
            )}
          </div>
        </div>

        {activeCardSession && (
          <div
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 8,
              background: 'rgba(15,23,42,0.72)',
              border: '1px solid rgba(99,102,241,0.28)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              fontSize: 12
            }}
          >
            <div>
              <strong>{activeCardSession.planLabel}</strong> • Invoice: <code>{activeCardSession.invoiceNumber}</code> • Amount:{' '}
              <strong>${Number(activeCardSession.amountUsd || 0).toFixed(2)} USD</strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {activeCardSession.status === 'paid' ? (
                <span style={{ color: '#22C55E', fontWeight: 700 }}>✅ Verified & Credited!</span>
              ) : (
                <>
                  <span style={{ color: '#60A5FA' }}>🔄 Waiting for payment confirmation...</span>
                  {activeCardSession.checkoutUrl && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => openCheckoutUrl(activeCardSession.checkoutUrl)}
                    >
                      ↗ Open Checkout
                    </button>
                  )}
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => handleVerifyCard(activeCardSession, false)}
                  >
                    ⚡ Verify Now
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── SECTION C2: IN-HOUSE CRYPTO DEPOSIT GATEWAY ── */}
      <div
        ref={cryptoSectionRef}
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20, marginBottom: 20 }}
      >
        {/* 1. Create Crypto Deposit Invoice */}
        <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>1. Create Crypto Deposit Invoice</h3>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: cryptoGateway?.is_enabled ? '#22C55E' : '#F59E0B'
              }}
            >
              {cryptoGateway?.is_enabled ? '● Live Gateway Active' : '● Configure in Admin'}
            </span>
          </div>

          <div>
            <label className="form-label">Cryptocurrency & Blockchain Network</label>
            <select
              className="form-select"
              value={selectedNetId}
              onChange={(e) => setSelectedNetId(e.target.value)}
              style={{ width: '100%' }}
            >
              {networks.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.configured ? '✅ ' : '⚠️ '}
                  {n.label} ({n.confirmations} confs{n.hdMode ? ' • HD Auto-Sweep' : ''})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="form-label">Deposit Amount (USD)</label>
            <input
              type="number"
              min="1"
              step="1"
              className="form-input"
              value={usdAmount}
              onChange={(e) => setUsdAmount(e.target.value)}
              style={{ width: '100%' }}
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {['10', '25', '50', '100', '250', '500'].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setUsdAmount(amt)}
                  style={{
                    padding: '3px 9px',
                    fontSize: 11,
                    borderColor: usdAmount === amt ? '#2DD4BF' : undefined,
                    color: usdAmount === amt ? '#2DD4BF' : undefined
                  }}
                >
                  ${amt}
                </button>
              ))}
            </div>
          </div>

          {selectedNet && liveRate && (
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--color-bg-tertiary)', fontSize: 12 }}>
              <div>
                Live Rate: <strong>1 {selectedNet.symbol} = ${liveRate.rateUsd.toFixed(4)} USD</strong> ({liveRate.source})
              </div>
              <div>
                Estimated Send:{' '}
                <strong>
                  {(Number(usdAmount || 0) / (liveRate.rateUsd || 1)).toFixed(6)} {selectedNet.symbol}
                </strong>
              </div>
              <div>
                Confirmations Required: <strong>{selectedNet.confirmations}</strong>
                {selectedNet.hdMode ? ' • Dedicated HD Address' : ''}
              </div>
            </div>
          )}

          <button
            className="btn btn-primary"
            disabled={cryptoBusy || !selectedNetId}
            onClick={() =>
              createCryptoCheckout({
                planId: 'wallet_deposit',
                planLabel: `Wallet Deposit ($${usdAmount})`,
                amountUsd: Number(usdAmount)
              })
            }
          >
            {cryptoBusy ? 'Generating Deposit Invoice...' : '₿ Generate Deposit Invoice'}
          </button>
        </div>

        {/* 2. Active Crypto Invoice & On-Chain Verification */}
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>2. Active Crypto Invoice & On-Chain Verification</h3>
          {!activeCryptoInvoice ? (
            <div className="text-secondary" style={{ fontSize: 13, lineHeight: 1.6 }}>
              Generate a wallet deposit invoice on the left, click <strong>₿ Crypto</strong> on any plan above, or click{' '}
              <strong>Inspect</strong> on a pending invoice in your history below.
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <AddressQrPreview value={activeCryptoInvoice.payAddress} qrUrl={activeCryptoInvoice.qrUrl} />
              <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <strong>{activeCryptoInvoice.invoiceNumber}</strong>
                    <div style={{ fontSize: 11, color: '#94A3B8' }}>{activeCryptoInvoice.planLabel}</div>
                  </div>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 700,
                      background: (STATUS_COLORS[activeCryptoInvoice.status] || STATUS_COLORS.pending).bg,
                      color: (STATUS_COLORS[activeCryptoInvoice.status] || STATUS_COLORS.pending).fg
                    }}
                  >
                    {String(activeCryptoInvoice.status).toUpperCase()}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                  <span>
                    Send exact:{' '}
                    <strong style={{ color: '#2DD4BF' }}>
                      {activeCryptoInvoice.payAmount} {activeCryptoInvoice.payCoin}
                    </strong>{' '}
                    ({activeCryptoInvoice.networkLabel})
                  </span>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      navigator.clipboard.writeText(String(activeCryptoInvoice.payAmount))
                      showToast('success', 'Exact crypto amount copied')
                    }}
                  >
                    Copy Amt
                  </button>
                </div>

                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                  USD Value: <strong>${Number(activeCryptoInvoice.amountUsd || 0).toFixed(2)}</strong> • Confirmations:{' '}
                  <strong>
                    {activeCryptoInvoice.confirmations || 0}/{activeCryptoInvoice.requiredConfirmations}
                  </strong>
                </div>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    className="form-input"
                    readOnly
                    value={activeCryptoInvoice.payAddress || ''}
                    style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }}
                  />
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      navigator.clipboard.writeText(activeCryptoInvoice.payAddress || '')
                      showToast('success', 'Wallet address copied')
                    }}
                  >
                    Copy
                  </button>
                </div>

                <div style={{ fontSize: 11, color: '#60A5FA', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    {activeCryptoInvoice.mode === 'hd_sweep'
                      ? '🔐 Dedicated HD Wallet Address (Auto-Verify & Auto-Sweep)'
                      : '🔐 Direct Trust Wallet Address (Auto-Verify On-Chain)'}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--color-text-tertiary)' }}>
                  <span>
                    {activeCryptoInvoice.expiresAt
                      ? `Expires: ${new Date(activeCryptoInvoice.expiresAt).toLocaleString()}`
                      : 'Auto-checking blockchain every 10s'}
                  </span>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={cryptoBusy || activeCryptoInvoice.status === 'paid'}
                    onClick={() => handleVerifyCrypto(false, '')}
                  >
                    🔍 Auto-Check Now
                  </button>
                </div>

                {activeCryptoInvoice.status !== 'paid' && (
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    <input
                      className="form-input"
                      placeholder="Optional: Paste TxHash for instant verification..."
                      value={txHashInput}
                      onChange={(e) => setTxHashInput(e.target.value)}
                      style={{ flex: 1, fontFamily: 'monospace', fontSize: 11 }}
                    />
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={cryptoBusy || !txHashInput.trim()}
                      onClick={() => handleVerifyCrypto(false, txHashInput.trim())}
                    >
                      Verify Tx
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── SECTION D: CLOUD INVOICE & BILLING HISTORY ── */}
      <div className="card" style={{ padding: 18 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Billing & Deposit History</h3>
        {invoices.length === 0 ? (
          <div className="text-secondary">No deposit or subscription invoices yet.</div>
        ) : (
          <table className="data-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Item / Package</th>
                <th>Gateway</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{inv.invoiceNumber}</td>
                  <td>{inv.planName}</td>
                  <td style={{ textTransform: 'uppercase', fontSize: 11, fontWeight: 700 }}>{inv.gateway}</td>
                  <td>
                    <strong>${Number(inv.amountUsd || 0).toFixed(2)}</strong> {inv.currency}
                    {inv.crypto?.payAmount && (
                      <div style={{ fontSize: 11, color: '#94A3B8', fontFamily: 'monospace' }}>
                        {inv.crypto.payAmount} {inv.crypto.symbol}
                      </div>
                    )}
                  </td>
                  <td>
                    <span
                      style={{
                        padding: '2px 7px',
                        borderRadius: 6,
                        fontSize: 11,
                        fontWeight: 700,
                        background: (STATUS_COLORS[inv.status] || STATUS_COLORS.pending).bg,
                        color: (STATUS_COLORS[inv.status] || STATUS_COLORS.pending).fg
                      }}
                    >
                      {String(inv.status).toUpperCase()}
                    </span>
                  </td>
                  <td style={{ fontSize: 12, color: '#94A3B8' }}>
                    {inv.createdAt ? new Date(inv.createdAt).toLocaleString() : '—'}
                  </td>
                  <td>
                    {inv.status === 'paid' ? (
                      <span style={{ color: '#22C55E', fontSize: 12, fontWeight: 700 }}>✅ Paid</span>
                    ) : inv.gateway === 'crypto' && inv.crypto?.payAddress ? (
                      <button className="btn btn-secondary btn-sm" onClick={() => handleInspectInvoice(inv)}>
                        Inspect / Pay
                      </button>
                    ) : inv.gateway === 'stripe' || inv.gateway === 'bachs' ? (
                      <button className="btn btn-secondary btn-sm" onClick={() => handleInspectInvoice(inv)}>
                        ⚡ Verify
                      </button>
                    ) : (
                      <span className="text-secondary" style={{ fontSize: 12 }}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
