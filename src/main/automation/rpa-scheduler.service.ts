// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Prebuilt RPA Warmup Template Library & Cron Scheduler
// AdsPower-style ready-made account warmup flows + recurring scheduled runs
// ──────────────────────────────────────────────────────────────────

import { v4 as uuidv4 } from 'uuid'
import { getDatabase } from '../database/connection'
import { rpaEngine, matchesCronExpression, type RpaStep } from './rpa-engine'
import { profileManager } from '../browser/profile-manager'
import { processTracker } from '../browser/process-tracker'
import { logger } from '../logging/logger'

export interface RpaWarmupTemplate {
  id: string
  name: string
  category: 'google' | 'social' | 'ecommerce' | 'crypto' | 'general'
  description: string
  estimatedSeconds: number
  steps: RpaStep[]
}

export interface ScheduledRpaTask {
  id: string
  name: string
  templateId: string
  workflowId?: string | null
  profileIds: string[]
  cronExpression: string
  autoLaunch: boolean
  autoStopAfter: boolean
  active: boolean
  lastRunAt: string | null
  lastStatus: string
  runCount: number
  createdAt: string
}

export const RPA_WARMUP_TEMPLATES: RpaWarmupTemplate[] = [
  {
    id: 'tpl_google_warmup',
    name: 'Google & News Trust Warmup',
    category: 'google',
    description: 'Builds organic Google, Wikipedia, and news-site cookies with realistic human reading pauses and scrolls.',
    estimatedSeconds: 45,
    steps: [
      { id: 'g1', type: 'open_url', label: 'Visit Google News', url: 'https://news.google.com' },
      { id: 'g2', type: 'wait', label: 'Natural dwell', ms: 3500 },
      { id: 'g3', type: 'scroll', label: 'Scroll headlines', deltaY: 520 },
      { id: 'g4', type: 'wait', label: 'Read pause', ms: 2800 },
      { id: 'g5', type: 'open_url', label: 'Visit Wikipedia', url: 'https://www.wikipedia.org' },
      { id: 'g6', type: 'wait', label: 'Dwell', ms: 3000 },
      { id: 'g7', type: 'scroll', label: 'Browse page', deltaY: 440 },
      { id: 'g8', type: 'open_url', label: 'Visit YouTube Explore', url: 'https://www.youtube.com/feed/trending' },
      { id: 'g9', type: 'wait', label: 'Watch preview dwell', ms: 4000 },
      { id: 'g10', type: 'scroll', label: 'Scroll feed', deltaY: 600 }
    ]
  },
  {
    id: 'tpl_facebook_warmup',
    name: 'Facebook Human Feed Scroll',
    category: 'social',
    description: 'Opens Facebook and simulates gradual human feed scrolling with staggered reading intervals to build session trust.',
    estimatedSeconds: 40,
    steps: [
      { id: 'f1', type: 'open_url', label: 'Open Facebook', url: 'https://www.facebook.com' },
      { id: 'f2', type: 'wait', label: 'Initial load pause', ms: 4000 },
      {
        id: 'f3',
        type: 'loop',
        label: 'Natural feed scroll x4',
        loopCount: 4,
        children: [
          { id: 'f3a', type: 'scroll', label: 'Scroll down', deltaY: 480 },
          { id: 'f3b', type: 'wait', label: 'Read post pause', ms: 3500 }
        ]
      }
    ]
  },
  {
    id: 'tpl_tiktok_warmup',
    name: 'TikTok Explore & Scroll Warmup',
    category: 'social',
    description: 'Visits TikTok Explore feed and mimics human browsing intervals to season cookies before campaign actions.',
    estimatedSeconds: 38,
    steps: [
      { id: 't1', type: 'open_url', label: 'Open TikTok Explore', url: 'https://www.tiktok.com/explore' },
      { id: 't2', type: 'wait', label: 'Initial load', ms: 4500 },
      {
        id: 't3',
        type: 'loop',
        label: 'Explore scroll x4',
        loopCount: 4,
        children: [
          { id: 't3a', type: 'scroll', label: 'Scroll explore', deltaY: 560 },
          { id: 't3b', type: 'wait', label: 'Watch dwell', ms: 3200 }
        ]
      }
    ]
  },
  {
    id: 'tpl_ecommerce_cookie_farmer',
    name: 'E-Commerce Trust Cookie Farmer',
    category: 'ecommerce',
    description: 'Visits Amazon, eBay, and Reddit shopping communities to generate realistic commercial browsing history.',
    estimatedSeconds: 50,
    steps: [
      { id: 'e1', type: 'open_url', label: 'Visit Amazon Deals', url: 'https://www.amazon.com/gp/goldbox' },
      { id: 'e2', type: 'wait', label: 'Browse deals', ms: 3500 },
      { id: 'e3', type: 'scroll', label: 'Scroll catalog', deltaY: 620 },
      { id: 'e4', type: 'open_url', label: 'Visit eBay Daily Deals', url: 'https://www.ebay.com/deals' },
      { id: 'e5', type: 'wait', label: 'Dwell', ms: 3200 },
      { id: 'e6', type: 'scroll', label: 'Scroll listings', deltaY: 540 },
      { id: 'e7', type: 'open_url', label: 'Visit Reddit', url: 'https://www.reddit.com' },
      { id: 'e8', type: 'wait', label: 'Browse frontpage', ms: 3500 },
      { id: 'e9', type: 'scroll', label: 'Scroll posts', deltaY: 500 }
    ]
  },
  {
    id: 'tpl_crypto_defi_check',
    name: 'Web3 & Crypto Ecosystem Warmup',
    category: 'crypto',
    description: 'Warms up browser profile across CoinGecko, DeFiLlama, and GitHub for natural Web3/airdrop telemetry.',
    estimatedSeconds: 42,
    steps: [
      { id: 'c1', type: 'open_url', label: 'Visit CoinGecko', url: 'https://www.coingecko.com' },
      { id: 'c2', type: 'wait', label: 'Review prices', ms: 3500 },
      { id: 'c3', type: 'scroll', label: 'Scroll market cap list', deltaY: 650 },
      { id: 'c4', type: 'open_url', label: 'Visit DeFiLlama', url: 'https://defillama.com' },
      { id: 'c5', type: 'wait', label: 'Check TVL', ms: 3500 },
      { id: 'c6', type: 'scroll', label: 'Scroll protocols', deltaY: 550 },
      { id: 'c7', type: 'open_url', label: 'Visit GitHub Explore', url: 'https://github.com/explore' },
      { id: 'c8', type: 'wait', label: 'Dwell', ms: 2800 }
    ]
  }
]

class RpaSchedulerService {
  private timer: ReturnType<typeof setInterval> | null = null
  private lastTickMinute = ''
  private runningTaskIds: Set<string> = new Set()

  private ensureTable(): void {
    const db = getDatabase()
    db.exec(`
      CREATE TABLE IF NOT EXISTS rpa_scheduled_tasks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        template_id TEXT NOT NULL,
        workflow_id TEXT,
        profile_ids_json TEXT NOT NULL,
        cron_expression TEXT NOT NULL,
        auto_launch INTEGER NOT NULL DEFAULT 1,
        auto_stop_after INTEGER NOT NULL DEFAULT 1,
        active INTEGER NOT NULL DEFAULT 1,
        last_run_at TEXT,
        last_status TEXT DEFAULT 'idle',
        run_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )
    `)
  }

  public start(): void {
    if (this.timer) return
    try {
      this.ensureTable()
    } catch {}

    this.timer = setInterval(() => {
      this.tick().catch(() => {})
    }, 30_000)
    if (typeof (this.timer as any).unref === 'function') {
      ;(this.timer as any).unref()
    }
    logger.info('automation', '[RpaScheduler] Background Cron Scheduler started (30s tick).')
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  public listTemplates(): RpaWarmupTemplate[] {
    return RPA_WARMUP_TEMPLATES
  }

  public listTasks(): ScheduledRpaTask[] {
    this.ensureTable()
    const db = getDatabase()
    const rows = db.prepare('SELECT * FROM rpa_scheduled_tasks ORDER BY created_at DESC').all() as any[]
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      templateId: r.template_id,
      workflowId: r.workflow_id || null,
      profileIds: (() => { try { return JSON.parse(r.profile_ids_json || '[]') } catch { return [] } })(),
      cronExpression: r.cron_expression,
      autoLaunch: Boolean(r.auto_launch),
      autoStopAfter: Boolean(r.auto_stop_after),
      active: Boolean(r.active),
      lastRunAt: r.last_run_at || null,
      lastStatus: r.last_status || 'idle',
      runCount: Number(r.run_count || 0),
      createdAt: r.created_at
    }))
  }

  public createTask(input: {
    name: string
    templateId: string
    profileIds: string[]
    cronExpression: string
    autoLaunch?: boolean
    autoStopAfter?: boolean
  }): ScheduledRpaTask {
    this.ensureTable()
    const tpl = RPA_WARMUP_TEMPLATES.find((t) => t.id === input.templateId)
    if (!tpl) {
      throw new Error(`Unknown RPA warmup template: ${input.templateId}`)
    }
    const cron = String(input.cronExpression || '').trim()
    if (cron.split(/\s+/).length !== 5) {
      throw new Error('Cron expression must have 5 fields (e.g. "0 9 * * *" for daily at 09:00 or "*/30 * * * *" for every 30 min).')
    }
    const profileIds = Array.from(new Set((input.profileIds || []).filter(Boolean)))
    if (profileIds.length === 0) {
      throw new Error('Select at least one profile for the scheduled task.')
    }

    // Materialize a backing RPA workflow so rpaEngine can execute & log it cleanly
    const wf = rpaEngine.createWorkflow({
      name: `[Template] ${input.name.trim() || tpl.name}`,
      description: tpl.description,
      steps: tpl.steps,
      scheduleCron: cron,
      scheduleActive: true
    })

    const id = `sched_${uuidv4().slice(0, 12)}`
    const now = new Date().toISOString()
    const db = getDatabase()
    db.prepare(`
      INSERT INTO rpa_scheduled_tasks (id, name, template_id, workflow_id, profile_ids_json, cron_expression, auto_launch, auto_stop_after, active, last_status, run_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'scheduled', 0, ?)
    `).run(
      id,
      input.name.trim() || tpl.name,
      tpl.id,
      wf.id,
      JSON.stringify(profileIds),
      cron,
      input.autoLaunch !== false ? 1 : 0,
      input.autoStopAfter !== false ? 1 : 0,
      now
    )

    return this.listTasks().find((t) => t.id === id)!
  }

  public toggleTask(taskId: string, active: boolean): boolean {
    this.ensureTable()
    const db = getDatabase()
    const res = db.prepare('UPDATE rpa_scheduled_tasks SET active = ? WHERE id = ?').run(active ? 1 : 0, taskId)
    return res.changes > 0
  }

  public deleteTask(taskId: string): boolean {
    this.ensureTable()
    const db = getDatabase()
    const res = db.prepare('DELETE FROM rpa_scheduled_tasks WHERE id = ?').run(taskId)
    return res.changes > 0
  }

  public async runTemplateOnProfile(
    templateId: string,
    profileId: string,
    options: { autoLaunch?: boolean; autoStopAfter?: boolean } = {}
  ): Promise<{ success: boolean; status: string; executionId?: string; error?: string }> {
    const tpl = RPA_WARMUP_TEMPLATES.find((t) => t.id === templateId)
    if (!tpl) throw new Error(`Template not found: ${templateId}`)

    const wasRunning = processTracker.isRunning(profileId)
    if (!wasRunning) {
      if (options.autoLaunch === false) {
        return { success: false, status: 'failed', error: 'Profile is not running and autoLaunch is disabled.' }
      }
      await profileManager.startProfile(profileId)
      await new Promise((r) => setTimeout(r, 2500))
    }

    const wf = rpaEngine.createWorkflow({
      name: `[QuickRun] ${tpl.name}`,
      description: tpl.description,
      steps: tpl.steps
    })

    try {
      const exec = await rpaEngine.executeWorkflow(wf.id, profileId)
      return {
        success: exec.status === 'completed',
        status: exec.status,
        executionId: exec.id,
        error: exec.error || undefined
      }
    } finally {
      if (!wasRunning && options.autoStopAfter !== false) {
        await profileManager.stopProfile(profileId).catch(() => {})
      }
    }
  }

  public async runTaskNow(taskId: string): Promise<{ taskId: string; total: number; succeeded: number; failed: number }> {
    const task = this.listTasks().find((t) => t.id === taskId)
    if (!task) throw new Error(`Scheduled task not found: ${taskId}`)
    if (this.runningTaskIds.has(taskId)) {
      throw new Error('This scheduled task is already running.')
    }

    this.runningTaskIds.add(taskId)
    const db = getDatabase()
    let succeeded = 0
    let failed = 0
    try {
      db.prepare("UPDATE rpa_scheduled_tasks SET last_status = 'running', last_run_at = ? WHERE id = ?")
        .run(new Date().toISOString(), taskId)

      for (const pid of task.profileIds) {
        try {
          const res = await this.runTemplateOnProfile(task.templateId, pid, {
            autoLaunch: task.autoLaunch,
            autoStopAfter: task.autoStopAfter
          })
          if (res.success) succeeded++
          else failed++
        } catch {
          failed++
        }
      }

      const finalStatus = failed === 0 ? 'completed' : succeeded > 0 ? 'partial' : 'failed'
      db.prepare('UPDATE rpa_scheduled_tasks SET last_status = ?, run_count = run_count + 1, last_run_at = ? WHERE id = ?')
        .run(finalStatus, new Date().toISOString(), taskId)

      logger.info('automation', `[RpaScheduler] Task "${task.name}" finished: ${succeeded}/${task.profileIds.length} succeeded`)
      return { taskId, total: task.profileIds.length, succeeded, failed }
    } finally {
      this.runningTaskIds.delete(taskId)
    }
  }

  private async tick(): Promise<void> {
    const now = new Date()
    const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`
    if (minuteKey === this.lastTickMinute) return
    this.lastTickMinute = minuteKey

    const activeTasks = this.listTasks().filter((t) => t.active)
    for (const task of activeTasks) {
      if (this.runningTaskIds.has(task.id)) continue
      if (matchesCronExpression(task.cronExpression, now)) {
        logger.info('automation', `[RpaScheduler] Triggering scheduled task "${task.name}" (${task.cronExpression})`)
        this.runTaskNow(task.id).catch((err) => {
          logger.warn('automation', `[RpaScheduler] Scheduled task "${task.name}" error: ${err?.message || err}`)
        })
      }
    }
  }
}

export const rpaScheduler = new RpaSchedulerService()
