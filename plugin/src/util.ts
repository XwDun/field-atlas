/**
 * Shared primitives: hashing, slugs, dates, fs helpers, provenance log.
 * No runtime dependencies so the plugin can be loaded straight from .ts.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

export function shortHash(text: string): string {
  return sha1(text).slice(0, 8)
}

export function slugify(text: string): string {
  const ascii = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return ascii.length >= 2 ? ascii : `atlas-${shortHash(text)}`
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function isoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`
}

export function yearOf(iso: string): number {
  return Number.parseInt(iso.slice(0, 4), 10)
}

export function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0
  let sum = 0
  for (const v of values) sum += v
  return sum / values.length
}

export function round(value: number, digits = 3): number {
  const f = 10 ** digits
  return Math.round(value * f) / f
}

export function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}

export async function writeText(path: string, text: string): Promise<void> {
  await ensureDir(dirname(path))
  await writeFile(path, text, 'utf8')
}

export async function writeJson(path: string, value: unknown): Promise<void> {
  await writeText(path, `${JSON.stringify(value, null, 2)}\n`)
}

export async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

export async function exists(path: string): Promise<boolean> {
  try {
    await readFile(path)
    return true
  } catch {
    return false
  }
}

export interface LogLine {
  at: string
  phase: string
  message: string
  data?: Record<string, unknown>
}

/** Append-only provenance log; every network call and artifact write is recorded. */
export class RunLog {
  readonly lines: LogLine[] = []
  readonly path: string

  constructor(path: string) {
    this.path = path
  }

  async add(phase: string, message: string, data?: Record<string, unknown>): Promise<void> {
    const line: LogLine = { at: new Date().toISOString(), phase, message }
    if (data !== undefined) line.data = data
    this.lines.push(line)
    await writeText(this.path, this.lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  }
}

export function atlasPaths(root: string) {
  return {
    root,
    manifest: join(root, 'atlas.json'),
    corpus: join(root, 'corpus.jsonl'),
    tree: join(root, 'tree.json'),
    labels: join(root, 'labels.json'),
    log: join(root, 'run.log'),
    cache: join(root, 'cache'),
    wiki: join(root, 'wiki'),
    figures: join(root, 'wiki', 'figures'),
    nodes: join(root, 'wiki', 'nodes'),
    papers: join(root, 'wiki', 'papers'),
  }
}
