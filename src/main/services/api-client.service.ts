// ──────────────────────────────────────────────
// AntiProfiles — Central Backend HTTPS API Client
// Connects Electron Desktop Application to Central Server (https://antiprofiles.com)
// ──────────────────────────────────────────────

import { logger } from '../logging/logger'
import { app } from 'electron'
import os from 'os'

export interface CentralUser {
  id: string
  name: string
  email: string
  role: string
  emailVerified: boolean
  accountStatus: 'active' | 'suspended' | 'pending' | 'expired'
  createdAt?: string
  lastLoginAt?: string
}

export interface CentralLicense {
  valid: boolean
  account_status: string
  subscription_status: string
  expires_at?: string
  grace_period_active?: boolean
  error?: string
  plan?: {
    id?: string
    name?: string
    monthly_price?: number
    yearly_price?: number
  }
  features?: {
    browser_profiles: boolean
    advanced_fingerprint: boolean
    proxy_manager: boolean
    profile_templates: boolean
    team_management: boolean
    api_access: boolean
    allowed_proxy_types?: string[]
    [key: string]: any
  }
  limits?: {
    profiles: number
    team_members: number
    api_access: boolean
  }
  device?: {
    installation_id: string
    device_count: number
    max_devices: number
  }
  launch_url_config?: {
    enabled?: boolean
    url?: string
    forceOpen?: boolean
    [key: string]: any
  }
}

export interface AuthResponse {
  success: boolean
  sessionToken?: string
  token?: string
  user?: CentralUser
  license?: CentralLicense
  error?: string
  message?: string
  email?: string
  requiresVerification?: boolean
  verificationUrl?: string
  emailSent?: boolean
  requires2fa?: boolean
  requires_2fa?: boolean
}

export class CentralApiClient {
  private baseUrl: string = 'https://antiprofiles.com'
  private token: string | null = null
  private currentUser: CentralUser | null = null
  private currentLicense: CentralLicense | null = null
  private installationId: string = ''

  constructor() {
    this.installationId = `inst_${Math.random().toString(36).substring(2, 10)}_${Date.now()}`
  }

  public setBaseUrl(url: string): void {
    this.baseUrl = url.replace(/\/+$/, '')
  }

  public getBaseUrl(): string {
    return this.baseUrl
  }

  public setSessionToken(token: string | null): void {
    this.token = token
  }

  public getSessionToken(): string | null {
    return this.token
  }

  public setCurrentUser(user: CentralUser | null): void {
    this.currentUser = user
  }

  public getCurrentUser(): CentralUser | null {
    return this.currentUser
  }

  public setCurrentLicense(license: CentralLicense | null): void {
    this.currentLicense = license
  }

  public getCurrentLicense(): CentralLicense | null {
    return this.currentLicense
  }

  public setInstallationId(id: string): void {
    if (id) this.installationId = id
  }

  public getInstallationId(): string {
    return this.installationId
  }

  private getHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-Installation-ID': this.installationId,
      'X-Platform': process.platform || 'darwin',
      'X-App-Version': app ? app.getVersion() : '1.0.0',
      ...extraHeaders
    }
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`
    }
    return headers
  }

  public async request<T = any>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`
    
    try {
      const response = await fetch(url, {
        ...options,
        headers: this.getHeaders(options.headers as Record<string, string>)
      })

      const text = await response.text()
      let data: any
      try {
        data = JSON.parse(text)
      } catch {
        data = { success: response.ok, raw: text, status: response.status }
      }

      if (data && typeof data === 'object' && !Array.isArray(data)) {
        data._httpStatus = response.status
      }

      if (!response.ok && data && !data.error) {
        data.error = `HTTP Error ${response.status}: ${response.statusText}`
      }

      return data as T
    } catch (err: any) {
      logger.warn('central-api', `Network request to ${url} failed: ${err.message}`)
      return {
        success: false,
        error: err.message || 'Unable to connect to central server. Please check your internet connection.'
      } as unknown as T
    }
  }

  // ── Authentication APIs ──
  public async login(email: string, password: string, captchaToken?: string, totpCode?: string): Promise<AuthResponse> {
    const payload: Record<string, any> = {
      email,
      password,
      captcha_token: captchaToken,
      installationId: this.installationId,
      platform: process.platform
    }
    if (totpCode && totpCode.trim()) {
      payload.totp_code = totpCode.trim()
      payload.totpCode = totpCode.trim()
    }

    const res = await this.request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    })

    if (res.success && res.sessionToken && res.user) {
      this.setSessionToken(res.sessionToken)
      this.setCurrentUser(res.user)
      if (res.license) this.setCurrentLicense(res.license)
    }
    return res
  }

  public async register(name: string, email: string, password: string, captchaToken?: string): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, captcha_token: captchaToken })
    })

    if (res.success && res.sessionToken && res.user) {
      this.setSessionToken(res.sessionToken)
      this.setCurrentUser(res.user)
      if (res.license) this.setCurrentLicense(res.license)
    }
    return res
  }

  public async googleAuth(payload: any): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        installationId: this.installationId,
        platform: process.platform
      })
    })

    if (res.success && res.sessionToken && res.user) {
      this.setSessionToken(res.sessionToken)
      this.setCurrentUser(res.user)
      if (res.license) this.setCurrentLicense(res.license)
    }
    return res
  }

  public async getGoogleOAuthConfig(): Promise<{ success: boolean; data?: { enabled: boolean; clientId: string; oneTap: boolean }; error?: string }> {
    return await this.request<{ success: boolean; data?: { enabled: boolean; clientId: string; oneTap: boolean }; error?: string }>('/api/auth/google-config', {
      method: 'GET'
    })
  }

  public async getCaptchaConfig(): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request<{ success: boolean; data?: any; error?: string }>('/api/auth/captcha-config', {
      method: 'GET'
    })
  }

  public async getProfile(): Promise<{ success: boolean; user?: CentralUser; license?: CentralLicense; error?: string }> {
    const res = await this.request<{ success: boolean; user?: CentralUser; license?: CentralLicense; error?: string }>('/api/auth/me', {
      method: 'GET'
    })

    if (res.success && res.user) {
      this.setCurrentUser(res.user)
      if (res.license) this.setCurrentLicense(res.license)
    }
    return res
  }

  public async logout(): Promise<{ success: boolean }> {
    try {
      await this.request('/api/auth/logout', { method: 'POST' })
    } catch {}
    this.token = null
    this.currentUser = null
    this.currentLicense = null
    return { success: true }
  }

  public async forgotPassword(email: string, captchaToken?: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email, captcha_token: captchaToken })
    })
  }

  public async resetPassword(token: string, newPassword: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword })
    })
  }

  public async resendVerification(email: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email })
    })
  }

  public async verifyEmail(token: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token })
    })
  }

  public async updateUserProfile(data: { name?: string; avatarUrl?: string }): Promise<{ success: boolean; user?: CentralUser; message?: string; error?: string }> {
    return await this.request('/api/auth/update-profile', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }

  public async changePassword(data: { oldPassword?: string; newPassword: string }): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }

  // ── Licensing & Expiry APIs ──
  public async validateLicense(): Promise<{ success: boolean; data?: CentralLicense; error?: string }> {
    const res = await this.request<{ success: boolean; data?: CentralLicense; error?: string }>('/api/license/validate', {
      method: 'POST',
      body: JSON.stringify({
        installationId: this.installationId,
        platform: process.platform,
        appVersion: app ? app.getVersion() : '1.0.0'
      })
    })

    if (res.success && res.data) {
      this.setCurrentLicense(res.data)
    }
    return res
  }

  public async heartbeat(): Promise<{ success: boolean; data?: CentralLicense; error?: string }> {
    return await this.validateLicense()
  }

  // ── Live Support APIs ──
  public async getUserConversations(): Promise<{ success: boolean; data?: any[]; error?: string }> {
    return await this.request('/api/support?action=user-conversations', { method: 'GET' })
  }

  public async getConversation(conversationId: string): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request(`/api/support?action=conversation&id=${encodeURIComponent(conversationId)}`, { method: 'GET' })
  }

  public async createTicket(subject: string, message: string, priority: string = 'normal', guestInfo?: any): Promise<{ success: boolean; data?: any; conversation_id?: string; error?: string }> {
    return await this.request('/api/support?action=create-conversation', {
      method: 'POST',
      body: JSON.stringify({ subject, message, priority, ...(guestInfo || {}) })
    })
  }

  public async sendMessage(conversationId: string, message: string, attachment?: any, clientMessageId?: string): Promise<{ success: boolean; message_id?: string; data?: any; error?: string }> {
    return await this.request('/api/support?action=send-message', {
      method: 'POST',
      body: JSON.stringify({
        conversation_id: conversationId,
        message,
        attachment,
        client_message_id: clientMessageId || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
      })
    })
  }

  public async markSupportRead(conversationId: string): Promise<{ success: boolean; error?: string }> {
    return await this.request('/api/support?action=mark-read', {
      method: 'POST',
      body: JSON.stringify({ conversation_id: conversationId })
    })
  }

  // ── Central Admin Support APIs ──
  public async adminGetSupportConversations(options: { status?: string; search?: string } = {}): Promise<{ success: boolean; data?: any[]; unreadTotal?: number; error?: string }> {
    let url = '/api/support?action=admin-conversations'
    if (options.status && options.status !== 'all') url += `&status=${encodeURIComponent(options.status)}`
    if (options.search) url += `&search=${encodeURIComponent(options.search)}`
    return await this.request(url, { method: 'GET' })
  }

  public async adminGetSupportConversation(conversationId: string): Promise<{ success: boolean; conversation?: any; messages?: any[]; internal_notes?: any[]; error?: string }> {
    return await this.request(`/api/support?action=admin-thread&conversation_id=${encodeURIComponent(conversationId)}`, { method: 'GET' })
  }

  public async adminSendSupportReply(conversationId: string, message: string): Promise<{ success: boolean; message_id?: string; data?: any; error?: string }> {
    return await this.request('/api/support?action=admin-reply', {
      method: 'POST',
      body: JSON.stringify({
        conversation_id: conversationId,
        message
      })
    })
  }

  public async adminCloseSupportConversation(conversationId: string): Promise<{ success: boolean; error?: string }> {
    return await this.request('/api/support?action=admin-close', {
      method: 'POST',
      body: JSON.stringify({ conversation_id: conversationId })
    })
  }

  public async adminAddInternalNote(conversationId: string, note: string): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request('/api/support?action=admin-add-internal-note', {
      method: 'POST',
      body: JSON.stringify({ conversation_id: conversationId, note })
    })
  }

  public async adminGetSupportSettings(): Promise<{ success: boolean; data?: Record<string, string>; error?: string }> {
    return await this.request('/api/support?action=get-settings', { method: 'GET' })
  }

  public async adminSaveSupportSettings(settings: Record<string, string>): Promise<{ success: boolean; error?: string }> {
    return await this.request('/api/support?action=admin-save-settings', {
      method: 'POST',
      body: JSON.stringify({ settings })
    })
  }

  // ── Central Profiles Management APIs ──
  public async getProfiles(search?: string, groupId?: string, status?: string): Promise<{ success: boolean; data?: any[]; error?: string }> {
    let url = '/api/profiles?action=list'
    if (search) url += `&search=${encodeURIComponent(search)}`
    if (groupId) url += `&groupId=${encodeURIComponent(groupId)}`
    if (status) url += `&status=${encodeURIComponent(status)}`
    return await this.request(url, { method: 'GET' })
  }

  public async createProfile(profileData: any): Promise<{ success: boolean; data?: any; error?: string; message?: string }> {
    return await this.request('/api/profiles?action=create', {
      method: 'POST',
      body: JSON.stringify(profileData)
    })
  }

  public async updateProfile(id: string, profileData: any): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request(`/api/profiles?action=update&id=${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify(profileData)
    })
  }

  public async deleteProfile(id: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request(`/api/profiles?action=delete&id=${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ id })
    })
  }

  public async setProfileStatus(id: string, status: 'running' | 'stopped'): Promise<{ success: boolean; status?: string; error?: string }> {
    return await this.request('/api/profiles?action=status', {
      method: 'POST',
      body: JSON.stringify({ id, status })
    })
  }

  // ── Central CPA Affiliate APIs ──
  public async getAffiliateOffers(onlyActive: boolean = true): Promise<{ success: boolean; data?: any[]; error?: string }> {
    return await this.request(`/api/affiliate?action=get-offers${onlyActive ? '' : '&all=1'}`, { method: 'GET' })
  }

  public async getAffiliateSummary(): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request('/api/affiliate?action=get-summary', { method: 'GET' })
  }

  public async generateAffiliateTrackingLink(offerId: string, subId1?: string, subId2?: string): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request('/api/affiliate?action=generate-tracking-link', {
      method: 'POST',
      body: JSON.stringify({ offer_id: offerId, sub_id1: subId1, sub_id2: subId2 })
    })
  }

  public async saveAffiliatePostbackConfig(postbackUrl: string, httpMethod: string = 'GET', isActive: boolean = true): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/affiliate?action=save-postback-config', {
      method: 'POST',
      body: JSON.stringify({ postback_url: postbackUrl, http_method: httpMethod, is_active: isActive ? 1 : 0 })
    })
  }

  public async requestAffiliateWithdrawal(amount: number, payoutMethod: string, payoutDetails: any): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/affiliate?action=request-withdrawal', {
      method: 'POST',
      body: JSON.stringify({ amount, payout_method: payoutMethod, payout_details: payoutDetails })
    })
  }

  public async adminSaveAffiliateOffer(offerData: any): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/affiliate?action=admin-save-offer', {
      method: 'POST',
      body: JSON.stringify(offerData)
    })
  }

  public async adminDeleteAffiliateOffer(offerId: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request('/api/affiliate?action=admin-delete-offer', {
      method: 'POST',
      body: JSON.stringify({ id: offerId })
    })
  }

  // ── Global Launch URL / Start Page System ──
  public async getGlobalLaunchUrlConfig(): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request('/api/admin?action=get-launch-url-config', { method: 'GET' })
  }

  public async adminSaveGlobalLaunchUrlConfig(config: any): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request('/api/admin?action=save-launch-url-config', {
      method: 'POST',
      body: JSON.stringify(config)
    })
  }

  // ── Central Proxy Management APIs ──
  public async getProxies(search?: string): Promise<{ success: boolean; data?: any[]; error?: string }> {
    let url = '/api/proxies?action=list'
    if (search) url += `&search=${encodeURIComponent(search)}`
    return await this.request(url, { method: 'GET' })
  }

  public async getProxyById(id: string): Promise<{ success: boolean; data?: any; error?: string }> {
    return await this.request(`/api/proxies?action=get&id=${encodeURIComponent(id)}`, { method: 'GET' })
  }

  public async saveProxy(proxyData: any): Promise<{ success: boolean; data?: any; error?: string; message?: string }> {
    return await this.request('/api/proxies?action=save', {
      method: 'POST',
      body: JSON.stringify(proxyData)
    })
  }

  public async updateProxyLocation(id: string, locationData: any): Promise<{ success: boolean; data?: any; error?: string; message?: string }> {
    return await this.request(`/api/proxies?action=update-location&id=${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify(locationData)
    })
  }

  public async deleteRemoteProxy(id: string): Promise<{ success: boolean; message?: string; error?: string }> {
    return await this.request(`/api/proxies?action=delete&id=${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ id })
    })
  }

  // ── Central Software Version & Release Management APIs ──
  public async getRemoteSoftwareVersions(): Promise<{ success: boolean; data?: any[]; error?: string }> {
    return await this.request('/api/admin.php?action=get-software-versions', { method: 'GET' })
  }

  public async adminSaveSoftwareVersion(versionData: any): Promise<{ success: boolean; data?: any; error?: string; message?: string }> {
    return await this.request('/api/admin.php?action=save-software-version', {
      method: 'POST',
      body: JSON.stringify(versionData)
    })
  }

  public async adminPublishSoftwareVersion(versionId: string): Promise<{ success: boolean; data?: any; error?: string; message?: string }> {
    return await this.request('/api/admin.php?action=publish-software-version', {
      method: 'POST',
      body: JSON.stringify({ id: versionId })
    })
  }

  public async adminRollbackSoftwareVersion(versionId: string): Promise<{ success: boolean; data?: any; error?: string; message?: string }> {
    return await this.request('/api/admin.php?action=rollback-software-version', {
      method: 'POST',
      body: JSON.stringify({ id: versionId })
    })
  }

  public async adminDeleteSoftwareVersion(versionId: string): Promise<{ success: boolean; error?: string; message?: string }> {
    return await this.request('/api/admin.php?action=delete-software-version', {
      method: 'POST',
      body: JSON.stringify({ id: versionId })
    })
  }

  // ── Distributed Team Profile Session Lock (90s TTL Lease via /api/team/lock/*) ──
  public async lockProfile(
    profileId: string,
    ttlSeconds: number = 90
  ): Promise<{
    success: boolean
    locked?: boolean
    lockedBy?: string
    lockToken?: string
    expiresAt?: string
    httpStatus?: number
    error?: string
  }> {
    if (!this.token) return { success: true }
    const deviceName = `${os.hostname() || 'Desktop'} (${process.platform})`
    const res = await this.request<any>('/api/team/lock/acquire', {
      method: 'POST',
      body: JSON.stringify({
        profile_id: profileId,
        device_name: deviceName,
        ttl_seconds: ttlSeconds
      })
    })

    const httpStatus = res?._httpStatus
    if (httpStatus === 423 || (res?.success === false && res?.locked === true)) {
      const lockedBy = res?.lock?.lockedByEmail
        ? `${res.lock.lockedByEmail}${res.lock.deviceName ? ` (${res.lock.deviceName})` : ''}`
        : (res?.lockedBy || 'another team member')
      return {
        success: false,
        locked: true,
        lockedBy,
        httpStatus: 423,
        error: res?.error || `Profile is currently open by ${lockedBy}.`
      }
    }

    return {
      success: Boolean(res?.success),
      locked: Boolean(res?.locked),
      lockToken: res?.lockToken,
      expiresAt: res?.expiresAt,
      httpStatus,
      error: res?.error
    }
  }

  public async heartbeatProfileLock(
    profileId: string,
    lockToken: string,
    ttlSeconds: number = 90
  ): Promise<{ success: boolean; expiresAt?: string; error?: string }> {
    if (!this.token || !lockToken) return { success: true }
    return await this.request('/api/team/lock/heartbeat', {
      method: 'POST',
      body: JSON.stringify({
        profile_id: profileId,
        lock_token: lockToken,
        ttl_seconds: ttlSeconds
      })
    })
  }

  public async unlockProfile(
    profileId: string,
    lockToken?: string
  ): Promise<{ success: boolean; released?: boolean; unlocked?: boolean; error?: string }> {
    if (!this.token) return { success: true, released: true, unlocked: true }
    return await this.request('/api/team/lock/release', {
      method: 'POST',
      body: JSON.stringify({
        profile_id: profileId,
        lock_token: lockToken || ''
      })
    })
  }

  // ── Cloud Team Workspaces & Shared Profiles API (/api/team/*) ──
  public async listCloudTeams(): Promise<{ success: boolean; workspaces?: any[]; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/team/workspaces', { method: 'GET' })
  }

  public async createCloudTeam(name: string): Promise<{ success: boolean; workspace?: any; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/team/create', {
      method: 'POST',
      body: JSON.stringify({ name })
    })
  }

  public async listCloudTeamMembers(teamId: string): Promise<{ success: boolean; members?: any[]; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request(`/api/team/members?team_id=${encodeURIComponent(teamId)}`, { method: 'GET' })
  }

  public async inviteCloudTeamMember(
    teamId: string,
    email: string,
    role: string
  ): Promise<{ success: boolean; invitation?: any; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/team/invite', {
      method: 'POST',
      body: JSON.stringify({ team_id: teamId, email, role })
    })
  }

  public async acceptCloudTeamInvite(token: string): Promise<{ success: boolean; teamId?: string; role?: string; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/team/accept', {
      method: 'POST',
      body: JSON.stringify({ token })
    })
  }

  public async shareCloudTeamProfile(
    teamId: string,
    profileId: string,
    profileName: string,
    groupName: string = 'Default'
  ): Promise<{ success: boolean; profileId?: string; teamId?: string; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/team/share-profile', {
      method: 'POST',
      body: JSON.stringify({
        team_id: teamId,
        profile_id: profileId,
        profile_name: profileName,
        group_name: groupName
      })
    })
  }

  public async listCloudSharedProfiles(teamId: string): Promise<{ success: boolean; profiles?: any[]; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request(`/api/team/shared-profiles?team_id=${encodeURIComponent(teamId)}`, { method: 'GET' })
  }

  // ── Zero-Config Central E2E Cloud Session Vault API (/api/cloud-sync/*) ──
  public async uploadCloudSnapshot(payload: {
    profileId: string
    remoteKey: string
    versionNum: number
    ivHex: string
    saltHex: string
    authTagHex: string
    dataBase64: string
  }): Promise<{ success: boolean; remoteKey?: string; sha256?: string; sizeBytes?: number; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/cloud-sync/upload', {
      method: 'POST',
      body: JSON.stringify({
        profile_id: payload.profileId,
        remote_key: payload.remoteKey,
        version_num: payload.versionNum,
        iv_hex: payload.ivHex,
        salt_hex: payload.saltHex,
        auth_tag_hex: payload.authTagHex,
        data_base64: payload.dataBase64
      })
    })
  }

  public async downloadCloudSnapshot(remoteKey: string): Promise<{
    success: boolean
    remoteKey?: string
    sha256?: string
    ivHex?: string
    saltHex?: string
    authTagHex?: string
    versionNum?: number
    dataBase64?: string
    error?: string
  }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request(`/api/cloud-sync/download?remote_key=${encodeURIComponent(remoteKey)}`, { method: 'GET' })
  }

  public async listCloudSnapshots(profileId: string): Promise<{ success: boolean; snapshots?: any[]; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request(`/api/cloud-sync/list?profile_id=${encodeURIComponent(profileId)}`, { method: 'GET' })
  }

  public async deleteCloudSnapshot(remoteKey: string): Promise<{ success: boolean; deleted?: boolean; error?: string }> {
    if (!this.token) return { success: false, error: 'Not signed in to central server' }
    return await this.request('/api/cloud-sync/delete', {
      method: 'POST',
      body: JSON.stringify({ remote_key: remoteKey })
    })
  }

  // ── Dynamic Remote Browser Kernel Catalog (/api/public/kernels) ──
  public async getRemoteKernelCatalog(): Promise<{ success: boolean; kernels?: any[]; updatedAt?: string; error?: string }> {
    return await this.request('/api/public/kernels', { method: 'GET' })
  }

  // ── Built-in Proxy Marketplace & Reseller Store (/api/proxy-store/*) ──
  public async getProxyStorePackages(): Promise<{
    success: boolean
    packages?: any[]
    walletBalanceUsd?: number | null
    countries?: string[]
    error?: string
  }> {
    return await this.request('/api/proxy-store/packages', { method: 'GET' })
  }

  public async getProxyStoreOrders(): Promise<{
    success: boolean
    orders?: any[]
    walletBalanceUsd?: number
    error?: string
  }> {
    if (!this.token) return { success: false, error: 'Sign in to view your purchased proxies.' }
    return await this.request('/api/proxy-store/orders', { method: 'GET' })
  }

  public async purchaseProxyStorePackage(
    packageId: string,
    country: string = 'US',
    protocol: string = 'socks5'
  ): Promise<{
    success: boolean
    order?: any
    walletBalanceUsd?: number
    insufficientBalance?: boolean
    message?: string
    error?: string
  }> {
    if (!this.token) return { success: false, error: 'Sign in to purchase proxies.' }
    return await this.request('/api/proxy-store/purchase', {
      method: 'POST',
      body: JSON.stringify({ package_id: packageId, country, protocol })
    })
  }

  // ── Cloud Billing, Wallet Deposit, Stripe/Bachs/Crypto Checkout & Plan Upgrade/Renew ──
  public async getCloudBillingSummary(): Promise<any> {
    if (!this.token) return { success: false, error: 'Please sign in to access cloud billing & deposits.' }
    return await this.request('/api/payments/billing-summary', { method: 'GET' })
  }

  public async getCloudCryptoRate(symbol: string): Promise<{
    success: boolean
    symbol?: string
    rateUsd?: number
    source?: string
    error?: string
  }> {
    return await this.request(`/api/payments/crypto/rate?symbol=${encodeURIComponent(symbol)}`, { method: 'GET' })
  }

  public async createCloudCheckout(payload: {
    plan_id: string
    gateway: 'crypto' | 'stripe' | 'bachs'
    amount?: number
    network?: string
    billing_cycle?: 'monthly' | 'yearly'
  }): Promise<any> {
    if (!this.token) return { success: false, error: 'Please sign in to create a deposit or checkout.' }
    return await this.request('/api/payments/create-checkout', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
  }

  public async verifyCloudCryptoInvoice(invoiceNumber: string, txHash?: string): Promise<any> {
    return await this.request('/api/payments/crypto/verify', {
      method: 'POST',
      body: JSON.stringify({ invoice: invoiceNumber, tx_hash: txHash || '' })
    })
  }

  public async verifyCloudCardSession(
    gateway: 'stripe' | 'bachs',
    invoiceNumber: string,
    sessionId?: string
  ): Promise<any> {
    const endpoint = gateway === 'bachs' ? '/api/payments/bachs/verify' : '/api/payments/stripe/verify'
    return await this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify({ invoice: invoiceNumber, session_id: sessionId || '' })
    })
  }

  public async paySubscriptionWithWallet(planId: string, billingCycle: 'monthly' | 'yearly' = 'monthly'): Promise<any> {
    if (!this.token) return { success: false, error: 'Please sign in to upgrade or renew your package.' }
    return await this.request('/api/payments/pay-with-wallet', {
      method: 'POST',
      body: JSON.stringify({ plan_id: planId, billing_cycle: billingCycle })
    })
  }
}

export const centralApi = new CentralApiClient()
