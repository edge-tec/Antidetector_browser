// ──────────────────────────────────────────────
// AntiProfiles — Payment & Billing IPC Handlers
// ──────────────────────────────────────────────

import { ipcMain } from 'electron'
import { paymentService } from '../services/payment.service'
import { authorizeUser } from '../security/session'
import { centralApi } from '../services/api-client.service'

export function registerPaymentIpcHandlers(): void {
  // 1. Admin: Get Overview (All user purchases, transactions, metrics, gateways)
  ipcMain.handle('admin:get-payments-overview', async (_event, sessionToken: string, options: { search?: string; status?: string; gateway?: string } = {}) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = paymentService.getAdminPaymentsOverview(options.search, options.status, options.gateway)
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to fetch payments.' }
    }
  })

  // 2. Admin: Get Gateways
  ipcMain.handle('admin:get-payment-gateways', async (_event, sessionToken: string) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const gateways = paymentService.getAllGateways()
      return { success: true, data: gateways }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 3. Admin: Save / Toggle Gateway Configuration
  ipcMain.handle('admin:save-payment-gateway', async (_event, sessionToken: string, gatewayData: any) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const saved = paymentService.saveGateway(gatewayData)
      return { success: true, data: saved }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to save gateway.' }
    }
  })

  // 4. Admin: Set Trial Period for Any User / Subscription
  ipcMain.handle('admin:set-user-trial', async (_event, sessionToken: string, input: { userId: string; trialDays: number; planId?: string }) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      if (!input?.userId) {
        return { success: false, error: 'User ID is required.' }
      }
      const res = paymentService.setUserTrial(input.userId, input.trialDays || 7, input.planId || 'plan_starter')
      return { success: true, data: res }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to set trial period.' }
    }
  })

  // 5. Admin: Record Manual Payment
  ipcMain.handle('admin:record-manual-payment', async (_event, sessionToken: string, paymentData: any) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const record = paymentService.recordManualPayment(paymentData)
      return { success: true, data: record }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to record manual payment.' }
    }
  })

  // 6. Admin: Refund Payment
  ipcMain.handle('admin:refund-payment', async (_event, sessionToken: string, input: { paymentId: string; reason?: string }) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const res = paymentService.refundPayment(input.paymentId, input.reason)
      return { success: true, data: res }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to refund payment.' }
    }
  })

  // 7. Admin: Get Global Free Trial Policy
  ipcMain.handle('admin:get-global-trial-config', async (_event, sessionToken: string) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = paymentService.getGlobalTrialConfig()
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 8. Admin: Save Global Free Trial Policy
  ipcMain.handle('admin:save-global-trial-config', async (_event, sessionToken: string, config: any) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = paymentService.saveGlobalTrialConfig(config)
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 9. Client / Public: Get Enabled Gateways for Checkout
  ipcMain.handle('payment:get-available-gateways', async () => {
    try {
      const gateways = paymentService.getPublicGateways()
      return { success: true, data: gateways }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 10. Client: Create Stripe Checkout Session (Routes to Central Cloud Server first when signed in)
  ipcMain.handle('payment:create-stripe-checkout', async (_event, input: any) => {
    try {
      const token = input?.sessionToken || centralApi.getSessionToken()
      if (token && !String(token).startsWith('mock-')) {
        centralApi.setSessionToken(token)
        const planId = input?.purpose === 'subscription' ? (input?.planId || 'plan_pro') : 'wallet_deposit'
        const cloudRes = await centralApi.createCloudCheckout({
          plan_id: planId,
          gateway: input?.gateway === 'bachs' ? 'bachs' : 'stripe',
          amount: Number(input?.amountUsd || 0) || undefined,
          billing_cycle: input?.billingCycle === 'yearly' ? 'yearly' : 'monthly'
        })
        if (cloudRes?.success) {
          return {
            success: true,
            data: {
              ...cloudRes,
              amountUsd: Number(cloudRes.amount ?? input?.amountUsd ?? 0),
              checkoutUrl: cloudRes.checkoutUrl || cloudRes.checkout_url || '',
              isTestSimulation: Boolean(cloudRes.sandbox)
            }
          }
        }
        return { success: false, error: cloudRes?.error || 'Failed to create card checkout session on server.' }
      }
      const res = await paymentService.createStripeCheckoutSession(input || {})
      return { success: true, data: res }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to create Stripe Checkout session.' }
    }
  })

  // 11. Client: Auto-Verify Stripe Session / Invoice Status
  ipcMain.handle('payment:verify-stripe-session', async (_event, invoiceOrSessionId: string, options?: any) => {
    try {
      const token = options?.sessionToken || centralApi.getSessionToken()
      if (token && !String(token).startsWith('mock-')) {
        centralApi.setSessionToken(token)
        const gw: 'stripe' | 'bachs' = options?.gateway === 'bachs' ? 'bachs' : 'stripe'
        const cloudRes = await centralApi.verifyCloudCardSession(gw, invoiceOrSessionId, options?.sessionId)
        if (cloudRes?.paid) {
          try { await centralApi.validateLicense() } catch {}
        }
        return { success: Boolean(cloudRes?.success), data: cloudRes, error: cloudRes?.success ? undefined : (cloudRes?.error || cloudRes?.message) }
      }
      const res = await paymentService.verifyStripeInvoiceOrSession(invoiceOrSessionId, options)
      return { success: res.success, data: res, error: res.success ? undefined : res.message }
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to verify Stripe session.' }
    }
  })

  // 12. Webhook Receiver IPC: Process signed Stripe Webhook payload
  ipcMain.handle('payment:stripe-webhook', async (_event, rawPayload: string, sigHeader: string) => {
    try {
      const out = paymentService.handleStripeWebhook(rawPayload, sigHeader)
      return { success: out.body.success, statusCode: out.statusCode, data: out.body, error: out.body.error }
    } catch (err: any) {
      return { success: false, statusCode: 400, error: err.message }
    }
  })

  // 13. Admin: Test Live/Test Stripe Connection
  ipcMain.handle('admin:test-stripe-connection', async (_event, sessionToken: string) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = await paymentService.testStripeConnection()
      return { success: data.success, data, error: data.success ? undefined : data.message }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 13B. Admin: Test Live/Sandbox Bachs.io Connection (app.bachs.io)
  ipcMain.handle('admin:test-bachs-connection', async (_event, sessionToken: string) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = await paymentService.testBachsConnection()
      return { success: data.success, data, error: data.success ? undefined : data.message }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 14. Admin: Trigger Stripe Auto-Verify Sweep on Pending Invoices
  ipcMain.handle('admin:run-stripe-autoverify-sweep', async (_event, sessionToken: string) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = await paymentService.runPendingStripeAutoVerifySweep()
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // 15. Admin: List Stripe Webhook Events Audit Log
  ipcMain.handle('admin:list-stripe-webhook-events', async (_event, sessionToken: string, limit?: number) => {
    const auth = authorizeUser(sessionToken, { requireAdmin: true })
    if (auth.error || !auth.user) {
      return { success: false, error: auth.error || 'Admin access required.' }
    }
    try {
      const data = paymentService.listWebhookEvents(limit || 50)
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  })

  // ── 16–21. Live Cloud Billing, Crypto Deposit, Stripe/Bachs Checkout & Subscription Upgrade/Renew ──
  ipcMain.handle('billing:get-summary', async (_event, sessionToken?: string) => {
    try {
      if (sessionToken && !String(sessionToken).startsWith('mock-')) {
        centralApi.setSessionToken(sessionToken)
      }
      return await centralApi.getCloudBillingSummary()
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to load billing summary.' }
    }
  })

  ipcMain.handle('billing:crypto-rate', async (_event, symbol: string) => {
    try {
      return await centralApi.getCloudCryptoRate(symbol || 'USDT')
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to load crypto exchange rate.' }
    }
  })

  ipcMain.handle('billing:create-checkout', async (_event, sessionToken: string | undefined, payload: any) => {
    try {
      if (sessionToken && !String(sessionToken).startsWith('mock-')) {
        centralApi.setSessionToken(sessionToken)
      }
      const res = await centralApi.createCloudCheckout(payload || {})
      if (res?.success && res?.sandbox) {
        try { await centralApi.validateLicense() } catch {}
      }
      return res
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to create checkout session.' }
    }
  })

  ipcMain.handle('billing:verify-crypto', async (_event, sessionToken: string | undefined, invoiceNumber: string, txHash?: string) => {
    try {
      if (sessionToken && !String(sessionToken).startsWith('mock-')) {
        centralApi.setSessionToken(sessionToken)
      }
      const res = await centralApi.verifyCloudCryptoInvoice(invoiceNumber, txHash)
      if (res?.confirmed || res?.packageActivated || res?.status === 'paid') {
        try { await centralApi.validateLicense() } catch {}
      }
      return res
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to verify crypto invoice.' }
    }
  })

  ipcMain.handle('billing:verify-card', async (_event, sessionToken: string | undefined, gateway: 'stripe' | 'bachs', invoiceNumber: string, sessionId?: string) => {
    try {
      if (sessionToken && !String(sessionToken).startsWith('mock-')) {
        centralApi.setSessionToken(sessionToken)
      }
      const res = await centralApi.verifyCloudCardSession(gateway || 'stripe', invoiceNumber, sessionId)
      if (res?.paid || res?.status === 'paid') {
        try { await centralApi.validateLicense() } catch {}
      }
      return res
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to verify card payment.' }
    }
  })

  ipcMain.handle('billing:pay-with-wallet', async (_event, sessionToken: string | undefined, planId: string, billingCycle?: 'monthly' | 'yearly') => {
    try {
      if (sessionToken && !String(sessionToken).startsWith('mock-')) {
        centralApi.setSessionToken(sessionToken)
      }
      const res = await centralApi.paySubscriptionWithWallet(planId, billingCycle || 'monthly')
      if (res?.success) {
        try { await centralApi.validateLicense() } catch {}
      }
      return res
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to activate subscription from wallet.' }
    }
  })
}
