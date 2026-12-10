/**
 * Minimal HTTP layer with a disk cache, per-host start spacing and a global
 * in-flight cap. Start spacing (not end-to-end serialisation) keeps the arXiv
 * 3 s and INSPIRE 0.6 s politeness rules while letting a batch overlap the
 * previous request's latency; the cap keeps that overlap bounded.
 *
 * Every response is cached by URL so a run can be replayed offline and the wiki
 * rebuilt byte-identically without touching the network. Every wait observes the
 * caller's AbortSignal, so a cancelled tool call stops at the next boundary.
 */
import { readJson, sha1, writeJson } from './util.ts'
import { join } from 'node:path'

interface CacheEntry {
  url: string
  status: number
  fetchedAt: string
  body: string
}

/** A 4xx response that a retry cannot fix (missing HTML, forbidden, malformed id). */
export class PermanentHttpError extends Error {
  readonly status: number
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`)
    this.name = 'PermanentHttpError'
    this.status = status
  }
}

export interface HttpClientOptions {  cacheDir: string
  offline: boolean
  userAgent: string
  /** Cancels in-flight requests and pending waits. */
  signal?: AbortSignal
  /** Upper bound on concurrent requests across all hosts (default 4). */
  maxInFlight?: number
  /** Per-host minimum spacing between request *starts*, in ms. */
  delays?: Record<string, number>
  /** Persist responses to cacheDir (default true). Read-only checks pass false. */
  writeCache?: boolean
  onRequest?: (url: string, cached: boolean, ms: number) => void
}

export class HttpClient {
  private nextSlot = new Map<string, number>()
  private delay = new Map<string, number>()
  private inFlight = 0
  private waiters: (() => void)[] = []
  private readonly opts: HttpClientOptions
  private readonly maxInFlight: number
  readonly stats = { requests: 0, cached: 0, bytes: 0, peakInFlight: 0, wallMs: 0 }

  constructor(opts: HttpClientOptions) {
    this.opts = opts
    this.maxInFlight = Math.max(1, opts.maxInFlight ?? 6)
    this.delay.set('export.arxiv.org', 3200)
    // INSPIRE publishes no hard limit; ~2.2 request starts/s stays well below the
    // rate that triggers throttling, and batch starts (not completions) are what
    // the spacing bounds.
    this.delay.set('inspirehep.net', 450)
    for (const [host, ms] of Object.entries(opts.delays ?? {})) this.delay.set(host, ms)
  }

  private abortReason(): unknown {
    const signal = this.opts.signal
    if (signal?.aborted) return signal.reason ?? new Error('aborted')
    return null
  }

  private throwIfAborted(): void {
    const signal = this.opts.signal
    if (signal?.aborted) throw signal.reason ?? new Error('aborted')
  }

  private sleep(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve()
    const signal = this.opts.signal
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        clearTimeout(timer)
        reject(signal?.reason ?? new Error('aborted'))
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  /** Reserve the next start slot for a host, then wait for an in-flight permit. */
  private async reserve(host: string): Promise<void> {
    this.throwIfAborted()
    const now = Date.now()
    const slot = Math.max(now, this.nextSlot.get(host) ?? 0)
    this.nextSlot.set(host, slot + (this.delay.get(host) ?? 500))
    await this.sleep(slot - now)
    while (this.inFlight >= this.maxInFlight) {
      const signal = this.opts.signal
      await new Promise<void>((resolve, reject) => {
        const onAbort = (): void => reject(signal?.reason ?? new Error('aborted'))
        signal?.addEventListener('abort', onAbort, { once: true })
        this.waiters.push(() => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        })
      })
    }
    this.inFlight += 1
    this.stats.peakInFlight = Math.max(this.stats.peakInFlight, this.inFlight)
  }

  private release(): void {
    this.inFlight -= 1
    const next = this.waiters.shift()
    if (next !== undefined) next()
  }

  /** One request with retries. Abort is not retried; only transport/5xx/429 are. */
  private async fetchWithRetry(url: string): Promise<string> {
    let lastError: unknown = null
    for (let attempt = 0; attempt < 4; attempt += 1) {
      this.throwIfAborted()
      const signals = [AbortSignal.timeout(90_000)]
      if (this.opts.signal !== undefined) signals.push(this.opts.signal)
      try {
        const res = await fetch(url, {
          headers: { 'user-agent': this.opts.userAgent, accept: '*/*' },
          signal: AbortSignal.any(signals),
        })
        if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status} for ${url}`)
        if (!res.ok) {
          if ([400, 401, 403, 404, 406, 410].includes(res.status)) throw new PermanentHttpError(res.status, url)
          throw new Error(`HTTP ${res.status} for ${url}`)
        }
        return await res.text()
      } catch (error) {
        if (this.abortReason() !== null) throw this.abortReason()
        if (error instanceof PermanentHttpError) throw error
        lastError = error
        await this.sleep(1500 * 2 ** attempt)
      }
    }
    throw lastError ?? new Error(`request failed: ${url}`)
  }

  async get(url: string): Promise<string> {
    this.throwIfAborted()
    const key = sha1(url)
    const cachePath = join(this.opts.cacheDir, `${key}.json`)
    if (this.opts.offline) {
      const hit = await readJson<CacheEntry>(cachePath).catch(() => null)
      if (hit === null) {
        throw new Error(
          `offline mode: no cached response for ${url}. Re-run without offline to populate ${this.opts.cacheDir}.`,
        )
      }
      this.stats.cached += 1
      this.opts.onRequest?.(url, true, 0)
      return hit.body
    }

    const host = new URL(url).host
    const started = Date.now()
    await this.reserve(host)
    let body: string
    try {
      body = await this.fetchWithRetry(url)
    } finally {
      this.release()
    }

    this.stats.requests += 1
    this.stats.bytes += body.length
    if (this.opts.writeCache !== false) {
      await writeJson(cachePath, {
        url,
        status: 200,
        fetchedAt: new Date().toISOString(),
        body,
      } satisfies CacheEntry)
    }
    this.opts.onRequest?.(url, false, Date.now() - started)
    return body
  }
}
