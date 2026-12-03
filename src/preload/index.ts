// ──────────────────────────────────────────────
// AntiProfiles — Preload Script (contextBridge)
// ──────────────────────────────────────────────

import { contextBridge, ipcRenderer } from 'electron'

export type IpcApi = typeof api

function getSavedToken(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('pv_session_token') || ''
    }
  } catch {}
  return ''
}

const api = {
  // ── Authentication ──
  registerUser: (input: any) => ipcRenderer.invoke('auth:register', input),
  loginUser: (input: any) => ipcRenderer.invoke('auth:login', input),
  googleLogin: (payload: any) => ipcRenderer.invoke('auth:google-login', payload),
  verifyEmail: (token: string) => ipcRenderer.invoke('auth:verify-email', token),
  resendVerification: (email: string) => ipcRenderer.invoke('auth:resend-verification', email),
  forgotPassword: (email: string) => ipcRenderer.invoke('auth:forgot-password', email),
  resetPassword: (token: string, newPassword: string) => ipcRenderer.invoke('auth:reset-password', { token, newPassword }),
  getCurrentUser: (token: string) => ipcRenderer.invoke('auth:get-current-user', token),
  updateUserProfile: (token: string, data: any) => ipcRenderer.invoke('auth:update-profile', { token, ...data }),
  changePassword: (token: string, data: any) => ipcRenderer.invoke('auth:change-password', { token, ...data }),
  logoutUser: (token: string) => ipcRenderer.invoke('auth:logout', token),

  // ── Admin Management ──
  adminGetUsers: (token: string, filter?: any) => ipcRenderer.invoke('admin:get-users', token, filter),
  adminCreateUser: (token: string, input: any) => ipcRenderer.invoke('admin:create-user', token, input),
  adminUpdateUserStatus: (token: string, userId: string, data: any) => ipcRenderer.invoke('admin:update-user-status', token, userId, data),
  adminDeleteUser: (token: string, userId: string) => ipcRenderer.invoke('admin:delete-user', token, userId),
  adminResendVerification: (token: string, userId: string) => ipcRenderer.invoke('admin:resend-verification', token, userId),
  adminGetUserProfiles: (token: string, userId: string) => ipcRenderer.invoke('admin:get-user-profiles', token, userId),
  adminGetAuditLogs: (token: string, limit?: number) => ipcRenderer.invoke('admin:get-audit-logs', token, limit),
  adminImpersonateUser: (token: string, targetUserId: string) => ipcRenderer.invoke('admin:impersonate-user', token, targetUserId),
  adminGetSmtpConfig: (token: string) => ipcRenderer.invoke('admin:get-smtp-config', token),
  adminSaveSmtpConfig: (token: string, config: any) => ipcRenderer.invoke('admin:save-smtp-config', token, config),
  adminTestSmtpConfig: (token: string, config: any) => ipcRenderer.invoke('admin:test-smtp-config', token, config),
  adminSendEmailBroadcast: (token: string, payload: any) => ipcRenderer.invoke('admin:send-email-broadcast', token, payload),

  // ── Landing CMS ──
  getPublicLandingData: () => ipcRenderer.invoke('landing:get-public-data'),
  adminUpdateBranding: (token: string, entries: Record<string, string>) => ipcRenderer.invoke('landing:admin-update-branding', token, entries),
  adminUpdateHero: (token: string, heroData: any) => ipcRenderer.invoke('landing:admin-update-hero', token, heroData),
  adminSavePlan: (token: string, planData: any) => ipcRenderer.invoke('landing:admin-save-plan', token, planData),
  adminDeletePlan: (token: string, planId: string) => ipcRenderer.invoke('landing:admin-delete-plan', token, planId),
  adminSaveFaq: (token: string, faqData: any) => ipcRenderer.invoke('landing:admin-save-faq', token, faqData),
  adminDeleteFaq: (token: string, faqId: string) => ipcRenderer.invoke('landing:admin-delete-faq', token, faqId),
  adminSaveTestimonial: (token: string, data: any) => ipcRenderer.invoke('landing:admin-save-testimonial', token, data),
  adminDeleteTestimonial: (token: string, id: string) => ipcRenderer.invoke('landing:admin-delete-testimonial', token, id),
  adminUpdateSeo: (token: string, entries: Record<string, string>) => ipcRenderer.invoke('landing:admin-update-seo', token, entries),

  // ── Subscriptions & Licensing ──
  getLicenseStatus: (token: string, installationId?: string, platform?: string, appVersion?: string) =>
    ipcRenderer.invoke('subscription:get-license-status', token, installationId, platform, appVersion),
  getUserDevices: (token: string) => ipcRenderer.invoke('subscription:get-user-devices', token),
  revokeDevice: (token: string, installationId: string) => ipcRenderer.invoke('subscription:revoke-device', token, installationId),
  getAppReleases: () => ipcRenderer.invoke('subscription:get-app-releases'),
  adminGetSubscriptions: (token: string, filter?: any) => ipcRenderer.invoke('admin:get-subscriptions', token, filter),
  adminUpdateUserSubscription: (token: string, targetUserId: string, data: any) =>
    ipcRenderer.invoke('admin:update-user-subscription', token, targetUserId, data),
  adminGetDesktopAppConfig: (token: string) => ipcRenderer.invoke('admin:get-desktop-app-config', token),
  adminSaveDesktopAppConfig: (token: string, config: Record<string, string>) =>
    ipcRenderer.invoke('admin:save-desktop-app-config', token, config),
  adminGetLaunchUrlConfig: (token: string) => ipcRenderer.invoke('admin:get-launch-url-config', token),
  adminSaveLaunchUrlConfig: (token: string, config: any) =>
    ipcRenderer.invoke('admin:save-launch-url-config', token, config),
  adminEnrollAllLaunchUrl: (token: string, launchUrl: string) =>
    ipcRenderer.invoke('admin:enroll-all-launch-url', token, launchUrl),
  getLaunchUrlConfig: () => ipcRenderer.invoke('launch-url:get-config'),

  // ── Payments, Billing & Gateways ──
  adminGetPaymentsOverview: (token: string, options?: any) => ipcRenderer.invoke('admin:get-payments-overview', token, options),
  adminGetPaymentGateways: (token: string) => ipcRenderer.invoke('admin:get-payment-gateways', token),
  adminSavePaymentGateway: (token: string, gatewayData: any) => ipcRenderer.invoke('admin:save-payment-gateway', token, gatewayData),
  adminSetUserTrial: (token: string, input: { userId: string; trialDays: number; planId?: string }) =>
    ipcRenderer.invoke('admin:set-user-trial', token, input),
  adminGetGlobalTrialConfig: (token: string) => ipcRenderer.invoke('admin:get-global-trial-config', token),
  adminSaveGlobalTrialConfig: (token: string, config: any) => ipcRenderer.invoke('admin:save-global-trial-config', token, config),
  adminRefundPayment: (token: string, input: { paymentId: string; reason?: string }) => ipcRenderer.invoke('admin:refund-payment', token, input),
  adminRecordManualPayment: (token: string, paymentData: any) => ipcRenderer.invoke('admin:record-manual-payment', token, paymentData),
  getAvailablePaymentGateways: () => ipcRenderer.invoke('payment:get-available-gateways'),
  createStripeCheckout: (input: any) => ipcRenderer.invoke('payment:create-stripe-checkout', input),
  verifyStripeSession: (invoiceOrSessionId: string, options?: any) =>
    ipcRenderer.invoke('payment:verify-stripe-session', invoiceOrSessionId, options),
  dispatchStripeWebhook: (rawPayload: string, sigHeader: string) =>
    ipcRenderer.invoke('payment:stripe-webhook', rawPayload, sigHeader),
  adminTestStripeConnection: (token: string) => ipcRenderer.invoke('admin:test-stripe-connection', token),
  adminTestBachsConnection: (token: string) => ipcRenderer.invoke('admin:test-bachs-connection', token),
  adminRunStripeAutoVerifySweep: (token: string) => ipcRenderer.invoke('admin:run-stripe-autoverify-sweep', token),
  adminListStripeWebhookEvents: (token: string, limit?: number) =>
    ipcRenderer.invoke('admin:list-stripe-webhook-events', token, limit),

  // ── Live Cloud Billing, Deposit, Stripe/Bachs/Crypto & Subscription Upgrade/Renew ──
  billing: {
    getSummary: (token?: string) => ipcRenderer.invoke('billing:get-summary', token || getSavedToken()),
    getCryptoRate: (symbol: string) => ipcRenderer.invoke('billing:crypto-rate', symbol),
    createCheckout: (payload: {
      plan_id: string
      gateway: 'crypto' | 'stripe' | 'bachs'
      amount?: number
      network?: string
      billing_cycle?: 'monthly' | 'yearly'
    }, token?: string) => ipcRenderer.invoke('billing:create-checkout', token || getSavedToken(), payload),
    verifyCrypto: (invoiceNumber: string, txHash?: string, token?: string) =>
      ipcRenderer.invoke('billing:verify-crypto', token || getSavedToken(), invoiceNumber, txHash),
    verifyCard: (gateway: 'stripe' | 'bachs', invoiceNumber: string, sessionId?: string, token?: string) =>
      ipcRenderer.invoke('billing:verify-card', token || getSavedToken(), gateway, invoiceNumber, sessionId),
    payWithWallet: (planId: string, billingCycle?: 'monthly' | 'yearly', token?: string) =>
      ipcRenderer.invoke('billing:pay-with-wallet', token || getSavedToken(), planId, billingCycle || 'monthly')
  },

  // ── Profiles ──
  getProfiles: (sessionTokenOrSearch?: string, maybeSearch?: string, groupId?: string, status?: string) => {
    let token = getSavedToken()
    let search = maybeSearch
    const gid = groupId
    const stat = status

    if (sessionTokenOrSearch !== undefined && maybeSearch !== undefined) {
      token = sessionTokenOrSearch || getSavedToken()
      search = maybeSearch
    } else if (sessionTokenOrSearch !== undefined) {
      const saved = getSavedToken()
      if (
        sessionTokenOrSearch === saved ||
        sessionTokenOrSearch.includes('.') ||
        sessionTokenOrSearch.length >= 30 ||
        sessionTokenOrSearch.startsWith('mock-') ||
        sessionTokenOrSearch.startsWith('impersonate_') ||
        sessionTokenOrSearch.startsWith('usr_') ||
        sessionTokenOrSearch === 'admin-default'
      ) {
        token = sessionTokenOrSearch
        search = undefined
      } else {
        search = sessionTokenOrSearch
        token = saved
      }
    }
    return ipcRenderer.invoke('profiles:getAll', token, search, gid, stat)
  },
  getProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:getById', token, id)
  },
  createProfile: (sessionTokenOrInput: any, maybeInput?: any) => {
    const input = maybeInput !== undefined ? maybeInput : sessionTokenOrInput
    const token = typeof sessionTokenOrInput === 'string' && maybeInput !== undefined ? sessionTokenOrInput : getSavedToken()
    return ipcRenderer.invoke('profiles:create', token, input)
  },
  updateProfile: (sessionTokenOrId: string, idOrInput: any, maybeInput?: any) => {
    let token = getSavedToken()
    let id = sessionTokenOrId
    let input = idOrInput
    if (maybeInput !== undefined) {
      token = sessionTokenOrId
      id = idOrInput
      input = maybeInput
    }
    return ipcRenderer.invoke('profiles:update', token, id, input)
  },
  deleteProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:delete', token, id)
  },
  clearProfileCookies: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:clearCookies', token, id)
  },
  duplicateProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:duplicate', token, id)
  },
  exportProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:export', token, id)
  },
  importProfile: (sessionTokenOrData: any, maybeData?: any) => {
    const data = maybeData !== undefined ? maybeData : sessionTokenOrData
    const token = typeof sessionTokenOrData === 'string' && maybeData !== undefined ? sessionTokenOrData : getSavedToken()
    return ipcRenderer.invoke('profiles:import', token, data)
  },
  // ── Profiles ──
  reloadProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:reload', token, id)
  },
  refreshProfileProxy: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:refreshProxy', token, id)
  },
  getProfileSize: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:getSize', token, id)
  },
  connectProfileGoogle: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:connect-google', token, id)
  },
  getProfileGoogleAccount: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:get-google-account', token, id)
  },
  disconnectProfileGoogle: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:disconnect-google', token, id)
  },
  openProfileGmail: (sessionTokenOrId: string, maybeId?: string, openInSystemBrowser?: boolean) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:open-gmail', token, id, openInSystemBrowser)
  },
  testProfileGmailApi: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:test-gmail-api', token, id)
  },
  getGoogleProfileRuntimeStatus: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:get-google-status', token, id)
  },
  startIosGoogleAuth: (sessionTokenOrId: string, maybeId?: string, preferredCallback?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:start-ios-google-auth', token, id, preferredCallback)
  },
  getGmailAutomationConfig: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:get-gmail-automation-config', token, id)
  },
  saveGmailAutomationConfig: (sessionTokenOrConfig: any, maybeConfig?: any) => {
    const config = maybeConfig || sessionTokenOrConfig
    const token = maybeConfig ? sessionTokenOrConfig : getSavedToken()
    return ipcRenderer.invoke('profiles:save-gmail-automation-config', token, config)
  },
  getGmailJobs: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('profiles:get-gmail-jobs', token, id)
  },
  cancelGmailFollowUps: (sessionTokenOrId: string, maybeIdOrThreadId: string, maybeThreadId?: string, reason?: string) => {
    const token = maybeThreadId ? sessionTokenOrId : getSavedToken()
    const profileId = maybeThreadId ? maybeIdOrThreadId : sessionTokenOrId
    const threadId = maybeThreadId || maybeIdOrThreadId
    return ipcRenderer.invoke('profiles:cancel-gmail-followups', token, profileId, threadId, reason)
  },
  processDueGmailJobs: (sessionToken?: string) => {
    const token = sessionToken || getSavedToken()
    return ipcRenderer.invoke('profiles:process-due-gmail-jobs', token)
  },

  // ── Browser Control ──
  startProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('browser:start', token, id)
  },
  stopProfile: (sessionTokenOrId: string, maybeId?: string) => {
    const id = maybeId || sessionTokenOrId
    const token = maybeId ? sessionTokenOrId : getSavedToken()
    return ipcRenderer.invoke('browser:stop', token, id)
  },
  getProfileStatus: (id: string) => ipcRenderer.invoke('browser:status', id),
  getRunningCount: () => ipcRenderer.invoke('browser:runningCount'),

  // ── Dashboard ──
  getDashboardStats: () => ipcRenderer.invoke('dashboard:stats'),

  // ── Proxies ──
  getProxies: () => ipcRenderer.invoke('proxies:getAll'),
  getProxy: (id: string) => ipcRenderer.invoke('proxies:getById', id),
  createProxy: (input: any) => ipcRenderer.invoke('proxies:create', input),
  updateProxy: (id: string, input: any) => ipcRenderer.invoke('proxies:update', id, input),
  deleteProxy: (id: string) => ipcRenderer.invoke('proxies:delete', id),
  refreshProxy: (id: string) => ipcRenderer.invoke('proxies:refresh', id),
  syncProfileProxy: (profileId: string) => ipcRenderer.invoke('proxies:syncProfileProxy', profileId),
  testProxy: (id: string) => ipcRenderer.invoke('proxies:test', id),
  testCustomProxy: (input: any) => ipcRenderer.invoke('proxies:testCustom', input),
  verifyProxyBeforeLaunch: (proxyId: string) => ipcRenderer.invoke('proxies:verifyBeforeLaunch', proxyId),

  // ── Groups ──
  getGroups: () => ipcRenderer.invoke('groups:getAll'),
  createGroup: (input: any) => ipcRenderer.invoke('groups:create', input),
  updateGroup: (id: string, input: any) => ipcRenderer.invoke('groups:update', id, input),
  deleteGroup: (id: string) => ipcRenderer.invoke('groups:delete', id),

  // ── Settings ──
  getSettings: () => ipcRenderer.invoke('settings:getAll'),
  updateSetting: (key: string, value: string) => ipcRenderer.invoke('settings:update', key, value),
  getChromiumPath: () => ipcRenderer.invoke('settings:chromiumPath'),
  setChromiumPath: (path: string) => ipcRenderer.invoke('settings:setChromiumPath', path),
  getFirefoxPath: () => ipcRenderer.invoke('settings:firefoxPath'),
  setFirefoxPath: (path: string) => ipcRenderer.invoke('settings:setFirefoxPath', path),
  autoDetectBrowser: () => ipcRenderer.invoke('settings:autoDetectBrowser'),
  testBrowser: (executablePath: string) => ipcRenderer.invoke('settings:testBrowser', executablePath),
  getBrowserDiagnostics: () => ipcRenderer.invoke('settings:browserDiagnostics'),

  // ── Browser Runtime Manager ──
  getRuntimeStatus: () => ipcRenderer.invoke('runtime:getStatus'),
  installRuntime: (engine: 'chromium' | 'firefox') => ipcRenderer.invoke('runtime:install', engine),
  verifyRuntime: (engine: 'chromium' | 'firefox') => ipcRenderer.invoke('runtime:verify', engine),
  repairRuntime: (engine: 'chromium' | 'firefox') => ipcRenderer.invoke('runtime:repair', engine),

  // ── Automation API ──
  getApiToken: () => ipcRenderer.invoke('api:getToken'),
  rotateApiToken: () => ipcRenderer.invoke('api:rotateToken'),
  startApi: () => ipcRenderer.invoke('api:start'),
  stopApi: () => ipcRenderer.invoke('api:stop'),
  isApiRunning: () => ipcRenderer.invoke('api:isRunning'),

  // ── Fingerprint ──
  generateFingerprint: (options: any) => ipcRenderer.invoke('fingerprint:generate', options),
  recalculateFingerprint: (currentFp: any, options: any) => ipcRenderer.invoke('fingerprint:recalculate', currentFp, options),
  regenerateFingerprint: (osType: string, country?: string) => ipcRenderer.invoke('fingerprint:regenerate', osType, country),
  validateFingerprint: (fingerprint: any, osType: string, browserType?: string, browserVersion?: string) =>
    ipcRenderer.invoke('fingerprint:validate', fingerprint, osType, browserType, browserVersion),
  detectContradictions: (fingerprint: any, osType: string, browserType?: string, browserVersion?: string) =>
    ipcRenderer.invoke('fingerprint:detectContradictions', fingerprint, osType, browserType, browserVersion),
  getProfileTemplates: () => ipcRenderer.invoke('fingerprint:getTemplates'),
  getDiagnosticReport: (profileId: string) => ipcRenderer.invoke('fingerprint:getDiagnosticReport', profileId),
  validateFirefoxProfile: (profileOrId: any) => ipcRenderer.invoke('fingerprint:validateFirefoxProfile', profileOrId),
  getStabilityWarnings: (oldFp: any, newFp: any, hasBeenUsed: boolean) =>
    ipcRenderer.invoke('fingerprint:stability-warnings', oldFp, newFp, hasBeenUsed),

  // ── Fingerprint v3: Device Templates & Real-Time Audit ──
  getDeviceTemplates: () => ipcRenderer.invoke('fingerprint:getDeviceTemplates'),
  getDeviceTemplatesByOs: (osType: string) => ipcRenderer.invoke('fingerprint:getDeviceTemplatesByOs', osType),
  getDeviceTemplatesGrouped: () => ipcRenderer.invoke('fingerprint:getDeviceTemplatesGrouped'),
  getDeviceTemplate: (templateId: string) => ipcRenderer.invoke('fingerprint:getDeviceTemplate', templateId),
  generateFromTemplate: (selection: any) => ipcRenderer.invoke('fingerprint:generateFromTemplate', selection),
  resolveLegacyProfile: (existingFp: any, osType: string, browserType: string, browserVersion: string) =>
    ipcRenderer.invoke('fingerprint:resolveLegacyProfile', existingFp, osType, browserType, browserVersion),
  runRealTimeAudit: (profileInput: any, runtimeProbe?: any) =>
    ipcRenderer.invoke('fingerprint:runRealTimeAudit', profileInput, runtimeProbe),
  autoRepairProfile: (profileInput: any, currentFingerprint?: any) =>
    ipcRenderer.invoke('fingerprint:autoRepairProfile', profileInput, currentFingerprint),
  getAuditLogs: (filter?: any) =>
    ipcRenderer.invoke('fingerprint:getAuditLogs', filter),

  // ── Custom Browser Branding ──
  getBrandingConfig: () => ipcRenderer.invoke('branding:getConfig'),
  selectAndUploadBrandingIcon: (target: string) => ipcRenderer.invoke('branding:selectAndUploadIcon', target),
  uploadBrandingIcon: (target: string, base64Data: string, filename: string) =>
    ipcRenderer.invoke('branding:uploadIcon', target, base64Data, filename),
  resetBrandingIcon: (target: string) => ipcRenderer.invoke('branding:resetIcon', target),
  resolveBrowserIcon: (engine: string, profileId?: string) =>
    ipcRenderer.invoke('branding:resolveIcon', engine, profileId),
  selectProfileIcon: (profileId: string) => ipcRenderer.invoke('branding:selectProfileIcon', profileId),
  resetProfileIcon: (profileId: string) => ipcRenderer.invoke('branding:resetProfileIcon', profileId),
  onBrandingUpdated: (callback: (e: any, config: any) => void) => {
    ipcRenderer.on('branding:updated', callback)
    return () => ipcRenderer.removeListener('branding:updated', callback)
  },

  // ── Logs ──
  getLogs: (limit?: number, level?: string, category?: string) =>
    ipcRenderer.invoke('logs:getAll', limit, level, category),
  clearLogs: () => ipcRenderer.invoke('logs:clear'),

  // ── System ──
  getAppVersion: () => ipcRenderer.invoke('system:version'),
  openExternal: (url: string) => ipcRenderer.invoke('system:openExternal', url),
  selectFile: (filters?: any[]) => ipcRenderer.invoke('system:selectFile', filters),
  selectDirectory: () => ipcRenderer.invoke('system:selectDirectory'),

  // ── Live Support System ──
  getSupportConversations: (token: string) => ipcRenderer.invoke('support:get-user-conversations', token),
  getSupportConversation: (token: string, conversationId: string) => ipcRenderer.invoke('support:get-conversation', token, conversationId),
  createSupportConversation: (token: string, input: any) => ipcRenderer.invoke('support:create-conversation', token, input),
  sendSupportMessage: (token: string, conversationId: string, message: string, attachment?: any) =>
    ipcRenderer.invoke('support:send-message', token, conversationId, message, attachment),
  markSupportRead: (token: string, conversationId: string) => ipcRenderer.invoke('support:mark-read', token, conversationId),
  sendSupportTyping: (token: string, conversationId: string, isTyping: boolean) =>
    ipcRenderer.invoke('support:typing', token, conversationId, isTyping),
  adminGetSupportConversations: (token: string, options?: any) => ipcRenderer.invoke('support:admin-get-conversations', token, options),
  adminUpdateSupportStatus: (token: string, conversationId: string, status: string) =>
    ipcRenderer.invoke('support:admin-update-status', token, conversationId, status),
  adminAssignSupportAgent: (token: string, conversationId: string, agentId: string | null) =>
    ipcRenderer.invoke('support:admin-assign-agent', token, conversationId, agentId),
  adminAddSupportInternalNote: (token: string, conversationId: string, note: string) =>
    ipcRenderer.invoke('support:admin-add-internal-note', token, conversationId, note),
  adminGetSupportSettings: (token: string) => ipcRenderer.invoke('support:admin-get-settings', token),
  adminSaveSupportSettings: (token: string, settings: Record<string, string>) =>
    ipcRenderer.invoke('support:admin-save-settings', token, settings),

  // ── Events (Main → Renderer) ──
  onProvisioningProgress: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('runtime:provisioning-progress', callback)
    return () => ipcRenderer.removeListener('runtime:provisioning-progress', callback)
  },
  onProfileStatusChanged: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('profile:statusChanged', callback)
    return () => ipcRenderer.removeListener('profile:statusChanged', callback)
  },
  onToast: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:toast', callback)
    return () => ipcRenderer.removeListener('ui:toast', callback)
  },
  onSupportNewMessage: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('support:new-message', callback)
    return () => ipcRenderer.removeListener('support:new-message', callback)
  },
  onSupportTypingIndicator: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('support:typing-indicator', callback)
    return () => ipcRenderer.removeListener('support:typing-indicator', callback)
  },
  onSupportStatusUpdated: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('support:status-updated', callback)
    return () => ipcRenderer.removeListener('support:status-updated', callback)
  },

  // ── Real-Time Synchronization & RBAC ──
  getSyncStatus: () => ipcRenderer.invoke('sync:get-status'),
  resyncAuthoritativeState: () => ipcRenderer.invoke('sync:resync'),
  reconnectSync: () => ipcRenderer.invoke('sync:reconnect'),
  checkPermission: (permission: string) => ipcRenderer.invoke('auth:check-permission', permission),
  getAuthoritativeState: () => ipcRenderer.invoke('auth:get-authoritative-state'),
  onSyncStatusChanged: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('sync:status-changed', callback)
    return () => ipcRenderer.removeListener('sync:status-changed', callback)
  },
  onAuthStateUpdated: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('auth:state-updated', callback)
    return () => ipcRenderer.removeListener('auth:state-updated', callback)
  },
  onSessionRevoked: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('auth:session-revoked', callback)
    return () => ipcRenderer.removeListener('auth:session-revoked', callback)
  },
  onRealtimeSyncEvent: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('sync:realtime-event', callback)
    return () => ipcRenderer.removeListener('sync:realtime-event', callback)
  },
  onPaymentCompleted: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('payment:completed', callback)
    return () => ipcRenderer.removeListener('payment:completed', callback)
  },

  // ── SEO & AEO Management APIs ──
  seoGetSettings: (token?: string) => ipcRenderer.invoke('seo:get-settings', token),
  seoSaveSettings: (token: string, settings: any) => ipcRenderer.invoke('seo:save-settings', token, settings),
  seoGetPages: (token?: string) => ipcRenderer.invoke('seo:get-pages', token),
  seoSavePage: (token: string, page: any) => ipcRenderer.invoke('seo:save-page', token, page),
  seoDeletePage: (token: string, id: string) => ipcRenderer.invoke('seo:delete-page', token, id),
  seoGetKeywords: (token?: string) => ipcRenderer.invoke('seo:get-keywords', token),
  seoSaveKeyword: (token: string, kw: any) => ipcRenderer.invoke('seo:save-keyword', token, kw),
  seoSeedDefaultKeywords: (token: string) => ipcRenderer.invoke('seo:seed-default-keywords', token),
  seoDeleteKeyword: (token: string, id: string) => ipcRenderer.invoke('seo:delete-keyword', token, id),
  seoGetRedirects: (token?: string) => ipcRenderer.invoke('seo:get-redirects', token),
  seoSaveRedirect: (token: string, r: any) => ipcRenderer.invoke('seo:save-redirect', token, r),
  seoDeleteRedirect: (token: string, id: string) => ipcRenderer.invoke('seo:delete-redirect', token, id),
  seoGet404Logs: (token?: string) => ipcRenderer.invoke('seo:get-404-logs', token),
  seoRunAudit: (token: string) => ipcRenderer.invoke('seo:run-audit', token),
  seoGetLatestAudit: (token?: string) => ipcRenderer.invoke('seo:get-latest-audit', token),
  seoGetSitemapXml: (baseUrl?: string) => ipcRenderer.invoke('seo:get-sitemap-xml', baseUrl),
  seoGenerateRobotsTxt: (baseUrl?: string) => ipcRenderer.invoke('seo:generate-robots-txt', baseUrl),
  seoPingSearchEngines: (token: string, sitemapUrl?: string) => ipcRenderer.invoke('seo:ping-search-engines', token, sitemapUrl),
  seoGenerateAndSyncAll: (token: string, baseUrl?: string) => ipcRenderer.invoke('seo:generate-and-sync-all', token, baseUrl),
  seoGetLlmsTxt: () => ipcRenderer.invoke('seo:get-llms-txt'),

  // ── Software Release Management & Auto-Updates ──
  updaterCheckLatest: (currentVer?: string) => ipcRenderer.invoke('updater:checkLatest', currentVer),
  updaterGetSettings: () => ipcRenderer.invoke('updater:getSettings'),
  updaterSaveSettings: (settings: any) => ipcRenderer.invoke('updater:saveSettings', settings),
  updaterGetAllVersions: (token?: string) => ipcRenderer.invoke('updater:getAllVersions', token),
  updaterSaveVersion: (token: string, versionData: any) => ipcRenderer.invoke('updater:saveVersion', token, versionData),
  updaterPublishVersion: (token: string, versionId: string) => ipcRenderer.invoke('updater:publishVersion', token, versionId),
  updaterRollbackVersion: (token: string, versionId: string) => ipcRenderer.invoke('updater:rollbackVersion', token, versionId),
  updaterDisableVersion: (token: string, versionId: string) => ipcRenderer.invoke('updater:disableVersion', token, versionId),
  updaterDeleteVersion: (token: string, versionId: string) => ipcRenderer.invoke('updater:deleteVersion', token, versionId),
  updaterDownloadUpdate: (url: string, expectedSha256?: string) => ipcRenderer.invoke('updater:downloadUpdate', url, expectedSha256),
  updaterPauseDownload: () => ipcRenderer.invoke('updater:pauseDownload'),
  updaterResumeDownload: () => ipcRenderer.invoke('updater:resumeDownload'),
  updaterCancelDownload: () => ipcRenderer.invoke('updater:cancelDownload'),
  updaterInstallUpdate: (filePath: string) => ipcRenderer.invoke('updater:installUpdate', filePath),
  updaterDetectPlatform: () => ipcRenderer.invoke('updater:detectPlatform'),
  onSoftwareUpdateAvailable: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:software-update-available', callback)
    return () => ipcRenderer.removeListener('ui:software-update-available', callback)
  },
  onDownloadProgress: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('updater:download-progress', callback)
    return () => ipcRenderer.removeListener('updater:download-progress', callback)
  },

  // ── Referral & CPA Affiliate Commission System ──
  affiliateGetUserSummary: (userId: string) => ipcRenderer.invoke('affiliate:getUserSummary', userId),
  affiliateRequestWithdrawal: (userId: string, amount: number, method: string, payoutDetails: any) =>
    ipcRenderer.invoke('affiliate:requestWithdrawal', userId, amount, method, payoutDetails),
  affiliateRecordAttribution: (userId: string, refCode: string) =>
    ipcRenderer.invoke('affiliate:recordAttribution', userId, refCode),
  affiliateGetOffers: (onlyActive?: boolean) =>
    ipcRenderer.invoke('affiliate:getOffers', onlyActive),
  affiliateGenerateTrackingLink: (userId: string, offerId: string, customParams?: any) =>
    ipcRenderer.invoke('affiliate:generateTrackingLink', userId, offerId, customParams),
  affiliateRecordClick: (params: any) =>
    ipcRenderer.invoke('affiliate:recordClick', params),
  affiliateSimulateTestClick: (affiliateId?: string, offerId?: string, subId1?: string) =>
    ipcRenderer.invoke('affiliate:simulateTestClick', affiliateId, offerId, subId1),
  affiliateRecordConversion: (input: any) =>
    ipcRenderer.invoke('affiliate:recordConversion', input),
  getOrCreateReferralCode: (userId: string) =>
    ipcRenderer.invoke('affiliate:getOrCreateReferralCode', userId),
  getAffiliateSettings: () =>
    ipcRenderer.invoke('affiliate:getSettings'),
  affiliateGetPostbackConfig: (userId: string) =>
    ipcRenderer.invoke('affiliate:getPostbackConfig', userId),
  affiliateSavePostbackConfig: (userId: string, postbackUrl: string, method?: 'GET' | 'POST') =>
    ipcRenderer.invoke('affiliate:savePostbackConfig', userId, postbackUrl, method),
  affiliateRetryPostback: (postbackId: string, token?: string) =>
    ipcRenderer.invoke('affiliate:retryPostback', postbackId, token),
  affiliateGetAdminOverview: (token?: string) =>
    ipcRenderer.invoke('affiliate:getAdminOverview', token),
  affiliateAdminSaveSettings: (token: string, settings: any) =>
    ipcRenderer.invoke('affiliate:adminSaveSettings', token, settings),
  affiliateAdminSaveOffer: (token: string, offer: any) =>
    ipcRenderer.invoke('affiliate:adminSaveOffer', token, offer),
  affiliateAdminDeleteOffer: (token: string, offerId: string, permanent?: boolean) =>
    ipcRenderer.invoke('affiliate:adminDeleteOffer', token, offerId, permanent ?? true),
  affiliateAdminUpdateStatus: (token: string, affiliateId: string, status: any) =>
    ipcRenderer.invoke('affiliate:adminUpdateStatus', token, affiliateId, status),
  affiliateAdminUpdateWithdrawal: (token: string, withdrawalId: string, status: any, adminNotes?: string, txRef?: string) =>
    ipcRenderer.invoke('affiliate:adminUpdateWithdrawal', token, withdrawalId, status, adminNotes, txRef),
  affiliateAdminReverseCommission: (token: string, commissionId: string, reason: string) =>
    ipcRenderer.invoke('affiliate:adminReverseCommission', token, commissionId, reason),
  affiliateAdminAdjustBalance: (token: string, userId: string, amount: number, reason: string) =>
    ipcRenderer.invoke('affiliate:adminAdjustBalance', token, userId, amount, reason),
  affiliateAdminGetPostbackConfigs: (token?: string) =>
    ipcRenderer.invoke('affiliate:adminGetPostbackConfigs', token),
  affiliateAdminSavePostbackConfig: (token: string, userId: string, postbackUrl: string, method?: 'GET' | 'POST', isActive?: boolean) =>
    ipcRenderer.invoke('affiliate:adminSavePostbackConfig', token, userId, postbackUrl, method, isActive),
  affiliateAdminTestPostback: (token: string, postbackUrl: string, method?: 'GET' | 'POST') =>
    ipcRenderer.invoke('affiliate:adminTestPostback', token, postbackUrl, method),
  onAffiliateCommissionEarned: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:affiliate-commission-earned', callback)
    return () => ipcRenderer.removeListener('ui:affiliate-commission-earned', callback)
  },
  onAffiliateNewReferral: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:affiliate-new-referral', callback)
    return () => ipcRenderer.removeListener('ui:affiliate-new-referral', callback)
  },
  onAffiliateWithdrawalUpdated: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:affiliate-withdrawal-updated', callback)
    return () => ipcRenderer.removeListener('ui:affiliate-withdrawal-updated', callback)
  },
  onAffiliateOffersUpdated: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('affiliate:offers-updated', callback)
    return () => ipcRenderer.removeListener('affiliate:offers-updated', callback)
  },
  onAffiliateClickRecorded: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:affiliate-click-recorded', callback)
    return () => ipcRenderer.removeListener('ui:affiliate-click-recorded', callback)
  },
  onAffiliateRealtimeUpdate: (callback: (event: any, data: any) => void) => {
    ipcRenderer.on('ui:affiliate-realtime-update', callback)
    return () => ipcRenderer.removeListener('ui:affiliate-realtime-update', callback)
  },

  // ── Enterprise Platform APIs (P0–P3) ──
  enterprise: {
    listKernels: (engine?: 'chromium' | 'firefox') => ipcRenderer.invoke('enterprise:kernels:list', engine),
    installKernel: (releaseId: string) => ipcRenderer.invoke('enterprise:kernels:install', releaseId),
    uninstallKernel: (releaseId: string) => ipcRenderer.invoke('enterprise:kernels:uninstall', releaseId),
    cleanupKernelCache: () => ipcRenderer.invoke('enterprise:kernels:cleanup-cache'),
    getSystemDiagnostics: () => ipcRenderer.invoke('enterprise:diagnostics:system'),
    getProfileDiagnostics: (profileId: string) => ipcRenderer.invoke('enterprise:diagnostics:profile', profileId),

    moveToTrash: (profileId: string, deletedBy?: string) => ipcRenderer.invoke('enterprise:trash:move', profileId, deletedBy),
    listTrash: (userId?: string) => ipcRenderer.invoke('enterprise:trash:list', userId),
    restoreFromTrash: (profileId: string) => ipcRenderer.invoke('enterprise:trash:restore', profileId),
    bulkRestoreFromTrash: (profileIds: string[]) => ipcRenderer.invoke('enterprise:trash:bulk-restore', profileIds),
    permanentDeleteFromTrash: (profileId: string) => ipcRenderer.invoke('enterprise:trash:permanent-delete', profileId),
    purgeExpiredTrash: () => ipcRenderer.invoke('enterprise:trash:purge-expired'),

    listExtensions: (search?: string) => ipcRenderer.invoke('enterprise:extensions:list', search),
    uploadExtension: (packagePath: string, uploadedBy?: string) => ipcRenderer.invoke('enterprise:extensions:upload', packagePath, uploadedBy),
    toggleExtension: (extensionId: string, enabled: boolean) => ipcRenderer.invoke('enterprise:extensions:toggle', extensionId, enabled),
    removeExtension: (extensionId: string) => ipcRenderer.invoke('enterprise:extensions:remove', extensionId),
    assignExtensionToProfile: (extensionId: string, profileId: string) => ipcRenderer.invoke('enterprise:extensions:assign-profile', extensionId, profileId),
    assignExtensionToGroup: (extensionId: string, groupId: string) => ipcRenderer.invoke('enterprise:extensions:assign-group', extensionId, groupId),

    getCookies: (profileId: string, domainFilter?: string) => ipcRenderer.invoke('enterprise:cookies:get', profileId, domainFilter),
    importCookies: (profileId: string, rawPayload: string) => ipcRenderer.invoke('enterprise:cookies:import', profileId, rawPayload),
    exportCookies: (profileId: string, domainFilter?: string) => ipcRenderer.invoke('enterprise:cookies:export', profileId, domainFilter),
    deleteCookie: (profileId: string, name: string, domain: string) => ipcRenderer.invoke('enterprise:cookies:delete', profileId, name, domain),
    clearCookies: (profileId: string) => ipcRenderer.invoke('enterprise:cookies:clear', profileId),

    getSyncStatus: () => ipcRenderer.invoke('enterprise:sync:status'),
    startSync: (masterProfileId: string, followerProfileIds: string[]) => ipcRenderer.invoke('enterprise:sync:start', masterProfileId, followerProfileIds),
    stopSync: () => ipcRenderer.invoke('enterprise:sync:stop'),
    excludeSyncWindow: (profileId: string, excluded: boolean) => ipcRenderer.invoke('enterprise:sync:exclude', profileId, excluded),
    broadcastSyncAction: (action: any) => ipcRenderer.invoke('enterprise:sync:broadcast', action),
    tileSyncWindows: (profileIds: string[], layout: string, screenBounds?: { width: number; height: number }) =>
      ipcRenderer.invoke('enterprise:sync:tile', profileIds, layout, screenBounds),

    listWorkflows: () => ipcRenderer.invoke('enterprise:rpa:list'),
    createWorkflow: (input: any) => ipcRenderer.invoke('enterprise:rpa:create', input),
    deleteWorkflow: (id: string) => ipcRenderer.invoke('enterprise:rpa:delete', id),
    executeWorkflow: (workflowId: string, profileId: string) => ipcRenderer.invoke('enterprise:rpa:execute', workflowId, profileId),
    pauseExecution: (executionId: string) => ipcRenderer.invoke('enterprise:rpa:pause', executionId),
    resumeExecution: (executionId: string) => ipcRenderer.invoke('enterprise:rpa:resume', executionId),
    stopExecution: (executionId: string) => ipcRenderer.invoke('enterprise:rpa:stop', executionId),
    getExecution: (executionId: string) => ipcRenderer.invoke('enterprise:rpa:execution', executionId),

    getCloudSyncStatus: () => ipcRenderer.invoke('enterprise:cloud:status'),
    backupProfileCloud: (profileId: string, passphrase: string, createdBy?: string) =>
      ipcRenderer.invoke('enterprise:cloud:backup', profileId, passphrase, createdBy),
    listCloudBackups: (profileId: string) => ipcRenderer.invoke('enterprise:cloud:list', profileId),
    restoreCloudBackup: (backupId: string, passphrase: string) => ipcRenderer.invoke('enterprise:cloud:restore', backupId, passphrase),

    createTeam: (name: string, ownerId: string, ownerEmail: string) => ipcRenderer.invoke('enterprise:team:create', name, ownerId, ownerEmail),
    listTeams: (userId: string) => ipcRenderer.invoke('enterprise:team:list', userId),
    listTeamMembers: (teamId: string) => ipcRenderer.invoke('enterprise:team:members', teamId),
    inviteTeamMember: (teamId: string, actorId: string, email: string, role: string) =>
      ipcRenderer.invoke('enterprise:team:invite', teamId, actorId, email, role),
    acceptTeamInvite: (token: string, userId: string, email: string) => ipcRenderer.invoke('enterprise:team:accept-invite', token, userId, email),
    updateTeamMemberRole: (teamId: string, actorId: string, targetId: string, role: string) =>
      ipcRenderer.invoke('enterprise:team:update-role', teamId, actorId, targetId, role),
    removeTeamMember: (teamId: string, actorId: string, targetId: string) =>
      ipcRenderer.invoke('enterprise:team:remove-member', teamId, actorId, targetId),
    shareProfile: (teamId: string, actorId: string, profileId: string, opts: any) =>
      ipcRenderer.invoke('enterprise:team:share-profile', teamId, actorId, profileId, opts),
    getRolePermissions: (role: string) => ipcRenderer.invoke('enterprise:team:permissions', role),

    configureProxyEnterprise: (proxyId: string, config: any) => ipcRenderer.invoke('enterprise:proxy:configure', proxyId, config),
    rotateProxy: (proxyId: string) => ipcRenderer.invoke('enterprise:proxy:rotate', proxyId),
    getProxyRotationHistory: (proxyId: string, limit?: number) => ipcRenderer.invoke('enterprise:proxy:rotation-history', proxyId, limit)
  },

  // ── In-House Multi-Crypto Payment Gateway APIs ──
  crypto: {
    listNetworks: (onlyEnabled?: boolean) => ipcRenderer.invoke('crypto:networks:list', onlyEnabled),
    getExchangeRate: (symbol: string) => ipcRenderer.invoke('crypto:rate:get', symbol),
    createInvoice: (userId: string, networkId: string, usdAmount: number) =>
      ipcRenderer.invoke('crypto:invoice:create', userId, networkId, usdAmount),
    getInvoice: (invoiceId: string) => ipcRenderer.invoke('crypto:invoice:get', invoiceId),
    listInvoices: (filter?: any) => ipcRenderer.invoke('crypto:invoice:list', filter),
    verifyTransaction: (invoiceId: string, txHash: string) =>
      ipcRenderer.invoke('crypto:tx:verify', invoiceId, txHash),
    autoCheckInvoice: (invoiceId: string) =>
      ipcRenderer.invoke('crypto:invoice:auto-check', invoiceId),
    getWalletBalance: (userId: string) => ipcRenderer.invoke('crypto:wallet:balance', userId),
    getWalletLedger: (userId: string, limit?: number) => ipcRenderer.invoke('crypto:wallet:ledger', userId, limit),
    getAdminOverview: () => ipcRenderer.invoke('crypto:admin:overview', getSavedToken()),
    updateNetworkConfig: (networkId: string, patch: any) => ipcRenderer.invoke('crypto:admin:update-network', getSavedToken(), networkId, patch),
    runReconciliation: () => ipcRenderer.invoke('crypto:admin:reconcile', getSavedToken()),
    runMonitorSweep: () => ipcRenderer.invoke('crypto:admin:monitor-sweep', getSavedToken()),
    getHdWalletConfig: () => ipcRenderer.invoke('crypto:hd:get-config', getSavedToken()),
    saveHdWalletConfig: (patch: any) => ipcRenderer.invoke('crypto:hd:save-config', getSavedToken(), patch),
    revealHdMnemonic: () => ipcRenderer.invoke('crypto:hd:reveal-mnemonic', getSavedToken()),
    sweepInvoiceToTrustWallet: (invoiceId: string) => ipcRenderer.invoke('crypto:hd:sweep-invoice', getSavedToken(), invoiceId),
    listSweepLogs: (limit?: number) => ipcRenderer.invoke('crypto:hd:sweep-logs', getSavedToken(), limit)
  },

  // ── Ultra-Pro Anti-Detect Suite (Cookie Robot, 2FA TOTP Vault, Stealth Score, Sync Humanizer) ──
  ultraPro: {
    listVaultAccounts: (profileId?: string) => ipcRenderer.invoke('ultrapro:vault:list', profileId),
    upsertVaultAccount: (input: any) => ipcRenderer.invoke('ultrapro:vault:upsert', input),
    revealVaultPassword: (accountId: string) => ipcRenderer.invoke('ultrapro:vault:reveal', accountId),
    deleteVaultAccount: (accountId: string) => ipcRenderer.invoke('ultrapro:vault:delete', accountId),
    generateTotp: (secret: string) => ipcRenderer.invoke('ultrapro:vault:totp', secret),
    autoFillVaultAccount: (accountId: string) => ipcRenderer.invoke('ultrapro:vault:autofill', accountId),
    getCookieRobotPresets: () => ipcRenderer.invoke('ultrapro:cookie-robot:presets'),
    getCookieRobotRuns: (profileId?: string) => ipcRenderer.invoke('ultrapro:cookie-robot:runs', profileId),
    runCookieRobot: (options: any) => ipcRenderer.invoke('ultrapro:cookie-robot:run', options),
    runBatchCookieRobot: (options: any) => ipcRenderer.invoke('ultrapro:cookie-robot:run-batch', options),
    auditProfileStealth: (profileId: string) => ipcRenderer.invoke('ultrapro:stealth:audit', profileId),
    setSyncHumanize: (cfg: any) => ipcRenderer.invoke('ultrapro:sync:humanize', cfg),
    parseBulkProxies: (rawText: string, defaultType?: string) => ipcRenderer.invoke('ultrapro:proxy:parse-bulk', rawText, defaultType),
    importBulkProxies: (rawText: string, defaultType?: string) => ipcRenderer.invoke('ultrapro:proxy:import-bulk', rawText, defaultType),
    checkIpFraudScore: (ipOrHost: string) => ipcRenderer.invoke('ultrapro:proxy:fraud-score', ipOrHost),
    humanTypeIntoProfile: (options: any) => ipcRenderer.invoke('ultrapro:human-type', options),
    exportProfileBundle: (opts: any) => ipcRenderer.invoke('ultrapro:transfer:export', opts),
    importProfileBundle: (opts: any) => ipcRenderer.invoke('ultrapro:transfer:import', opts),
    configureProxyRotation: (proxyId: string, config: any) => ipcRenderer.invoke('ultrapro:proxy:configure-rotation', proxyId, config),
    rotateProxyIp: (proxyId: string) => ipcRenderer.invoke('ultrapro:proxy:rotate', proxyId),
    getSdkSnippets: (profileId: string) => ipcRenderer.invoke('ultrapro:sdk:snippets', profileId),
    getCamoufoxConfig: (profileId: string) => ipcRenderer.invoke('ultrapro:camoufox:config', profileId),
    getAutoSyncConfig: () => ipcRenderer.invoke('ultrapro:autosync:get-config'),
    setAutoSyncConfig: (input: any) => ipcRenderer.invoke('ultrapro:autosync:set-config', input),
    parseBatchCsv: (csvText: string) => ipcRenderer.invoke('ultrapro:bulk:parse-csv', csvText),
    importBatchCsv: (csvText: string, userId?: string) => ipcRenderer.invoke('ultrapro:bulk:import-csv', csvText, userId),
    bulkStartProfiles: (profileIds: string[], concurrency?: number) => ipcRenderer.invoke('ultrapro:bulk:start', profileIds, concurrency),
    bulkStopProfiles: (profileIds: string[]) => ipcRenderer.invoke('ultrapro:bulk:stop', profileIds),
    bulkAssignProxy: (profileIds: string[], proxyId: string | null) => ipcRenderer.invoke('ultrapro:bulk:assign-proxy', profileIds, proxyId),
    bulkMoveGroup: (profileIds: string[], groupId: string | null) => ipcRenderer.invoke('ultrapro:bulk:move-group', profileIds, groupId),
    bulkDeleteProfiles: (profileIds: string[]) => ipcRenderer.invoke('ultrapro:bulk:delete', profileIds),
    listRpaTemplates: () => ipcRenderer.invoke('ultrapro:rpa:templates'),
    runRpaTemplate: (templateId: string, profileId: string, options?: any) => ipcRenderer.invoke('ultrapro:rpa:run-template', templateId, profileId, options),
    listRpaSchedules: () => ipcRenderer.invoke('ultrapro:rpa:schedules:list'),
    createRpaSchedule: (input: any) => ipcRenderer.invoke('ultrapro:rpa:schedules:create', input),
    toggleRpaSchedule: (taskId: string, active: boolean) => ipcRenderer.invoke('ultrapro:rpa:schedules:toggle', taskId, active),
    deleteRpaSchedule: (taskId: string) => ipcRenderer.invoke('ultrapro:rpa:schedules:delete', taskId),
    runRpaScheduleNow: (taskId: string) => ipcRenderer.invoke('ultrapro:rpa:schedules:run-now', taskId),
    syncRemoteKernelCatalog: () => ipcRenderer.invoke('ultrapro:kernels:sync'),
    setZeroCdpStealth: (profileId: string, enabled: boolean) => ipcRenderer.invoke('ultrapro:stealth:set-zero-cdp', profileId, enabled),
    getProxyStorePackages: () => ipcRenderer.invoke('ultrapro:proxy-store:packages'),
    getProxyStoreOrders: () => ipcRenderer.invoke('ultrapro:proxy-store:orders'),
    purchaseProxyStorePackage: (packageId: string, country?: string, protocol?: string) =>
      ipcRenderer.invoke('ultrapro:proxy-store:purchase', packageId, country, protocol),
    importProxyStoreOrder: (order: any, assignProfileId?: string) =>
      ipcRenderer.invoke('ultrapro:proxy-store:import-order', order, assignProfileId),
    verifyLiveStealth: (profileId: string, options?: { openBenchmarkSites?: boolean }) =>
      ipcRenderer.invoke('ultrapro:stealth:verify-live', profileId, options),
    updateProfileQuickMeta: (profileId: string, patch: { workflowStatus?: string; notes?: string }) =>
      ipcRenderer.invoke('ultrapro:profile:quick-meta', profileId, patch)
  }
}

contextBridge.exposeInMainWorld('api', api)

