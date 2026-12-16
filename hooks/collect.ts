// Gathers what the dashboard shows. Read-only: it reads files, runs
// `claude plugin list --json` and `claude mcp list`, and asks the session
// for its commands and tools. It writes nothing anywhere.
//
// Secrets: it never reads an MCP server's command, args, env, headers or
// URL out of a config file, never shows the middle of a `claude mcp list`
// line (where commands and URLs are), strips credentials from marketplace
// URLs, and masks anything shaped like a key in every text it shows.

import type { EngineInterface } from 'claude-code'
import type {
  DashboardEntry,
  DashboardItem,
  DashboardSnapshot,
} from '../types'

type $ = EngineInterface

export const UNKNOWN = 'unknown'

// ---------- text helpers (pure) ----------

const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_\-]+/g,
  /sk-[A-Za-z0-9_\-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /xox[abposr]-[A-Za-z0-9\-]+/g,
  /AKIA[0-9A-Z]{16}/g,
  /AIza[0-9A-Za-z_\-]{30,}/g,
  /eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]*/g,
  /\b(bearer|token|apikey|api_key|api-key|secret|password|passwd|authorization)\s*[:=]\s*\S+/gi,
  // A long run of letters and digits with both in it (base64 / hex keys).
  /\b(?=[A-Za-z0-9+_]*\d)(?=[A-Za-z0-9+_]*[A-Za-z])[A-Za-z0-9+_]{40,}={0,2}/g,
]

/** Replaces anything shaped like a key or token with "•••". */
export function mask(text: string): string {
  let out = text
  for (const p of SECRET_PATTERNS) out = out.replace(p, '•••')
  return out
}

/** Collapses whitespace and cuts to one line of at most `max` characters. */
export function oneLine(text: string | undefined, max = 160): string {
  const flat = mask((text ?? '').replace(/\s+/g, ' ').trim())
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/**
 * A marketplace or plugin source, without credentials: no user, password,
 * query or fragment in a URL.
 */
export function cleanSource(src: unknown): string {
  if (src === null || typeof src !== 'object') return UNKNOWN
  const s = src as Record<string, unknown>
  const kind = typeof s.source === 'string' ? s.source : ''
  if (kind === 'github' && typeof s.repo === 'string') return `github:${mask(s.repo)}`
  if (typeof s.url === 'string') return `${kind || 'url'}: ${cleanUrl(s.url)}`
  if (typeof s.path === 'string') return `folder: ${mask(s.path)}`
  if (typeof s.package === 'string') return `${kind}: ${mask(s.package)}`
  return kind || UNKNOWN
}

export function cleanUrl(raw: string): string {
  const scp = /^[\w.-]+@([\w.-]+):(.+)$/.exec(raw) // git@host:owner/repo
  if (scp) return mask(`${scp[1]}/${scp[2]}`)
  try {
    const u = new URL(raw)
    return mask(`${u.protocol}//${u.host}${u.pathname}`)
  } catch {
    return mask(raw.replace(/\/\/[^@/]*@/, '//').replace(/[?#].*$/, ''))
  }
}

/** The YAML front matter's top-level scalar fields (and `metadata.*`). */
export function frontmatter(text: string): Record<string, string> {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  const out: Record<string, string> = {}
  if (!m || m[1] === undefined) return out
  const lines = m[1].split(/\r?\n/)
  let parent = ''
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    const kv = /^(\s*)([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line)
    if (!kv) continue
    const indent = (kv[1] ?? '').length
    const key = kv[2] ?? ''
    let value = (kv[3] ?? '').trim()
    if (indent === 0) parent = value === '' ? key : ''
    else if (!parent) continue
    const name = indent === 0 ? key : `${parent}.${key}`
    if (/^[>|][+-]?$/.test(value)) {
      const block: string[] = []
      while (i + 1 < lines.length && /^\s+\S|^\s*$/.test(lines[i + 1] ?? '')) {
        const next = lines[i + 1] ?? ''
        if (/^\S/.test(next)) break
        if (indent > 0 && (next.match(/^\s*/)?.[0].length ?? 0) <= indent) break
        block.push(next.trim())
        i++
      }
      value = block.join(' ')
    }
    value = value.replace(/^(['"])([\s\S]*)\1$/, '$2')
    if (value !== '') out[name] = value
  }
  return out
}

/** A markdown file's description: its front matter's, else its first prose line. */
export function describeMarkdown(text: string): { name?: string; description: string; version?: string } {
  const fm = frontmatter(text)
  let description = fm.description ?? ''
  if (!description) {
    const body = text.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
    description = body.split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('#') && !l.startsWith('<!--')) ?? ''
  }
  return { name: fm.name, description: oneLine(description), version: fm.version ?? fm['metadata.version'] }
}

export type McpListLine = { name: string; status: string }

/**
 * `claude mcp list` lines, name and status only. A line reads
 * `<name>: <command or URL> - <status>`; the middle is never kept.
 * `knownNames` resolves names that hold ": " themselves.
 */
export function parseMcpList(stdout: string, knownNames: readonly string[] = []): McpListLine[] {
  const out: McpListLine[] = []
  const known = [...knownNames].sort((a, b) => b.length - a.length)
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^Checking MCP server health/i.test(line) || /^No MCP servers configured/i.test(line)) continue
    const dash = line.lastIndexOf(' - ')
    if (dash < 0) continue
    let name = known.find(n => line.startsWith(`${n}: `))
    if (!name) {
      const m = /^((?:plugin:[^:]+:)?[^:]+):\s/.exec(line)
      if (!m || m[1] === undefined) continue
      name = m[1]
    }
    const status = line.slice(dash + 3).replace(/^[✓✔✗✘⏸!⚠●○·\s]+/u, '').trim()
    out.push({ name, status: oneLine(status, 60) || UNKNOWN })
  }
  return out
}

/** The session's tool-name spelling of a server name: `mcp__<this>__tool`. */
export function toolPrefix(server: string): string {
  return `mcp__${server.replace(/[^A-Za-z0-9_-]/g, '_')}__`
}

export function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}


/**
 * JSON that may come after a warning line or a byte-order mark, as a CLI's
 * output sometimes does. Throws when there is none.
 */
export function parseJsonLoose(text: string): unknown {
  const clean = text.replace(/^﻿/, '').trim()
  try {
    return JSON.parse(clean)
  } catch {
    const start = clean.search(/[[{]/)
    if (start < 0) throw new Error('no JSON in the output')
    return JSON.parse(clean.slice(start))
  }
}

/**
 * Compares dotted versions numerically (1.10.0 is newer than 1.9.3), a
 * leading "v" ignored. Null when either is not a version.
 */
export function compareVersions(a: string | undefined, b: string | undefined): number | null {
  const parse = (v: string | undefined) => {
    const m = /^v?(\d+(?:\.\d+)*)/i.exec((v ?? '').trim())
    return m && m[1] !== undefined ? m[1].split('.').map(Number) : null
  }
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return null
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

/** A web address worth linking: http(s) only, without credentials or query. */
export function safeHomepage(v: unknown): string | undefined {
  if (typeof v !== 'string' || !/^https?:\/\//i.test(v)) return undefined
  const clean = cleanUrl(v)
  return /^https?:\/\/[^/]+/i.test(clean) && !clean.includes('•••') ? clean : undefined
}

/** What needs a look: a failing or waiting server, an update, a vanished plugin. */
export function attentionOf(x: Pick<DashboardEntry, 'group' | 'status' | 'update' | 'latest' | 'enabled'>): string | undefined {
  if (x.group === 'mcp' && x.enabled !== 'no') {
    const s = (x.status ?? '').toLowerCase()
    if (/fail|error|disconnect|timed? ?out/.test(s)) return 'server failed to connect'
    if (/auth/.test(s)) return 'server needs you to sign in'
    if (/pending|approv/.test(s) || x.enabled === 'pending approval') return 'server waits for your approval'
  }
  if (x.update === 'available') return x.latest && x.latest !== UNKNOWN ? `update ${x.latest} available` : 'a newer commit is available'
  if (x.update === 'gone') return 'no longer listed in its marketplace'
  return undefined
}

function day(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = Date.parse(v)
  if (Number.isNaN(t)) return undefined
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ---------- reading (through $) ----------

async function readText($: $, path: string): Promise<string | undefined> {
  try {
    return await $.fs.read(path)
  } catch {
    return undefined
  }
}

async function readJson($: $, path: string): Promise<Record<string, unknown> | undefined> {
  const text = await readText($, path)
  if (text === undefined) return undefined
  try {
    const v = parseJsonLoose(text)
    return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

async function listDir($: $, path: string): Promise<{ name: string; kind: string }[]> {
  try {
    return await $.fs.list(path)
  } catch {
    return []
  }
}

async function exists($: $, path: string): Promise<boolean> {
  try {
    return await $.fs.exists(path)
  } catch {
    return false
  }
}

function obj(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined
}

function strings(v: unknown): Set<string> {
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
}

function message(err: unknown): string {
  return oneLine(err instanceof Error ? err.message : String(err), 140)
}

export type Paths = {
  home: string
  config: string
  claudeJson: string
  cwd: string
  localAppData?: string
  appData?: string
  isWindows: boolean
}

export async function paths($: $): Promise<Paths> {
  const quiet = (p: Promise<string | undefined>) => p.then(v => v || undefined, () => undefined)
  const slash = (v: string | undefined) => v?.replace(/\\/g, '/')
  const userProfile = await quiet($.env.get('USERPROFILE'))
  const homeVar = await quiet($.env.get('HOME'))
  const os = await quiet($.env.get('OS'))
  const home = slash(userProfile ?? homeVar) ?? '~'
  const configDir = slash(await quiet($.env.get('CLAUDE_CONFIG_DIR')))
  const config = configDir ?? `${home}/.claude`
  const claudeJson = configDir ? `${configDir}/.claude.json` : `${home}/.claude.json`
  const cwd = (await $.session.cwd()).replace(/\\/g, '/')
  return {
    home,
    config,
    claudeJson,
    cwd,
    localAppData: slash(await quiet($.env.get('LOCALAPPDATA'))),
    appData: slash(await quiet($.env.get('APPDATA'))),
    isWindows: os === 'Windows_NT' || /^[a-z]:\//i.test(home),
  }
}

/** `~` for the home folder, so paths stay short. */
export function tilde(p: string, home: string): string {
  const n = p.replace(/\\/g, '/')
  return normPath(n).startsWith(normPath(home)) ? `~${n.slice(home.length)}` : n
}

// ---------- the desktop app's own folders ----------

/**
 * The folders where a Claude desktop app may keep its data: its copy of
 * claude (claude-code/) and the plugins of the claude.ai account (rpm/).
 * Only places that exist are returned; nothing is created.
 */
export async function appDataDirs($: $, p: Paths): Promise<string[]> {
  const out: string[] = []
  if (p.localAppData) {
    for (const d of await listDir($, `${p.localAppData}/Claude-Data`))
      if (d.kind === 'dir') out.push(`${p.localAppData}/Claude-Data/${d.name}`)
    out.push(`${p.localAppData}/Claude`, `${p.localAppData}/AnthropicClaude`)
  }
  if (p.appData) out.push(`${p.appData}/Claude`, `${p.appData}/Claude-Data`)
  if (!p.isWindows) out.push(`${p.home}/Library/Application Support/Claude`, `${p.home}/.config/Claude`)
  return out
}

/** A name that is an id the app made up (a UUID), not one a person reads. */
function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
}

/**
 * The folders that hold the account's plugins: <app data>/rpm/<account>/<org>,
 * each with a manifest.json. Those of this session's account and organization
 * when the session names them and one matches; else every one found.
 */
async function accountPluginDirs($: $, p: Paths, accountId?: string, orgId?: string): Promise<string[]> {
  const found: { dir: string; account: string; org: string }[] = []
  for (const base of await appDataDirs($, p)) {
    for (const a of await listDir($, `${base}/rpm`)) {
      if (a.kind !== 'dir') continue
      for (const o of await listDir($, `${base}/rpm/${a.name}`)) {
        const dir = `${base}/rpm/${a.name}/${o.name}`
        if (o.kind === 'dir' && (await exists($, `${dir}/manifest.json`))) found.push({ dir, account: a.name, org: o.name })
      }
    }
  }
  const mine = found.filter(
    f => accountId && orgId && accountId.toLowerCase().startsWith(f.account.toLowerCase()) && orgId.toLowerCase().startsWith(f.org.toLowerCase()),
  )
  return (mine.length ? mine : found).map(f => f.dir)
}

/** Where an account plugin came from, in words. */
export function accountOrigin(kind: string | undefined, catalog: string | undefined): string {
  if (kind === 'account_uploads') return 'your upload to claude.ai (My Uploads)'
  if (catalog === 'anthropic-plugin-directory') return 'claude.ai plugin directory, through your account'
  if (catalog) return `catalog “${oneLine(catalog, 60)}”, through your claude.ai account`
  return 'your claude.ai account'
}

// ---------- finding and running the claude program ----------

/**
 * Where a copy of the claude program may be, best first. The desktop app
 * keeps its own copy under <app data>/claude-code/<version>/… and puts none
 * on PATH, and its sessions set no CLAUDE_CODE_EXECPATH, so its folders are
 * searched (the running version first); then the native installer's
 * ~/.local/bin, then PATH. Nothing is guessed: each path is checked.
 */
export async function claudeCandidates($: $, p: Paths): Promise<string[]> {
  const out: string[] = []
  const quiet = (q: Promise<string | undefined>) => q.then(v => v || undefined, () => undefined)
  const fromEnv = await quiet($.env.get('CLAUDE_CODE_EXECPATH'))
  if (fromEnv) out.push(fromEnv.replace(/\\/g, '/'))

  const running = await $.session.version().then(v => v.version, () => undefined)
  const appRoots = (await appDataDirs($, p)).map(d => `${d}/claude-code`)
  const exeNames = p.isWindows ? ['claude.exe'] : ['claude']
  for (const root of appRoots) {
    const versions = (await listDir($, root))
      .filter(v => v.kind === 'dir' && /^\d/.test(v.name))
      .map(v => v.name)
      .sort((a, b) => (a === running ? -1 : b === running ? 1 : (compareVersions(b, a) ?? 0)))
    for (const version of versions) {
      for (const n of exeNames) out.push(`${root}/${version}/${n}`)
      for (const build of await listDir($, `${root}/${version}`))
        if (build.kind === 'dir') for (const n of exeNames) out.push(`${root}/${version}/${build.name}/${n}`)
    }
  }
  if (p.isWindows) {
    try {
      const r = await $.process.run(['where.exe', 'claude'], { timeoutMs: 10_000 })
      if (r.exitCode === 0)
        for (const line of r.stdout.split(/\r?\n/)) if (/\.exe$/i.test(line.trim())) out.push(line.trim().replace(/\\/g, '/'))
    } catch {
      // where.exe missing: the fixed places below still apply.
    }
  }
  for (const n of exeNames) out.push(`${p.home}/.local/bin/${n}`, `${p.home}/.claude/local/${n}`)
  return [...new Set(out)]
}

let launcher: string | undefined
let finding: Promise<string[]> | undefined

/**
 * Runs `claude <args>` with the first copy that starts. A copy that starts
 * and fails gives its answer: only a copy that cannot start is skipped.
 */
export async function runClaude(
  $: $,
  p: Paths,
  args: string[],
  timeoutMs: number,
): Promise<{ exitCode: number; stdout: string; stderr: string; exe: string }> {
  const tried: string[] = []
  const attempt = async (exe: string) => {
    const r = await $.process.run([exe, ...args], { cwd: p.cwd, timeoutMs })
    launcher = exe
    return { exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr, exe }
  }
  if (launcher) {
    try {
      return await attempt(launcher)
    } catch {
      launcher = undefined
    }
  }
  // Two calls side by side share one search.
  finding ??= claudeCandidates($, p).finally(() => {
    finding = undefined
  })
  for (const exe of await finding) {
    if (!(await exists($, exe))) continue
    tried.push(exe)
    try {
      return await attempt(exe)
    } catch {
      // It would not start: try the next copy.
    }
  }
  try {
    return await attempt('claude')
  } catch (err) {
    const where = tried.length ? `tried ${tried.length} cop${tried.length === 1 ? 'y' : 'ies'} and PATH` : 'not in the app’s folders, ~/.local/bin or on PATH'
    throw new Error(`the claude program could not start (${where}): ${message(err)}`)
  }
}

/** Forgets the copy of claude that worked, as a test between cases needs. */
export function forgetLauncher(): void {
  launcher = undefined
}

// ---------- plugin folders ----------

/** The skills, commands, agents and MCP servers inside a plugin folder. */
async function scanPluginFolder($: $, root: string): Promise<DashboardItem[]> {
  const items: DashboardItem[] = []
  for (const d of await listDir($, `${root}/skills`)) {
    if (d.kind !== 'dir') continue
    const t = await readText($, `${root}/skills/${d.name}/SKILL.md`)
    if (t === undefined) continue
    const md = describeMarkdown(t)
    items.push({ kind: 'skill', name: md.name ?? d.name, description: md.description })
  }
  const walk = async (dir: string, prefix: string, kind: string, depth: number) => {
    if (depth > 4) return
    for (const f of await listDir($, dir)) {
      if (f.kind === 'dir') await walk(`${dir}/${f.name}`, `${prefix}${f.name}:`, kind, depth + 1)
      else if (f.name.toLowerCase().endsWith('.md')) {
        const t = await readText($, `${dir}/${f.name}`)
        if (t === undefined) continue
        const md = describeMarkdown(t)
        items.push({ kind, name: `${prefix}${f.name.replace(/\.md$/i, '')}`, description: md.description })
      }
    }
  }
  await walk(`${root}/commands`, '', 'command', 0)
  await walk(`${root}/agents`, '', 'agent', 0)
  const manifest = await readJson($, `${root}/.claude-plugin/plugin.json`)
  const mcpFile = await readJson($, `${root}/.mcp.json`)
  const servers = { ...obj(obj(mcpFile).mcpServers ?? mcpFile), ...obj(manifest?.mcpServers) }
  for (const name of Object.keys(servers)) items.push({ kind: 'mcp', name, description: 'MCP server this plugin ships' })
  return items
}

async function isMod($: $, root: string): Promise<boolean> {
  const hooks = await readJson($, `${root}/hooks/hooks.json`)
  return Array.isArray(hooks?.modules) && hooks.modules.length > 0
}

type CliPlugin = {
  id: string
  version?: string
  scope?: string
  enabled?: boolean
  installPath?: string
  displayName?: string
  summary?: string
}

type InstallRecord = { scope?: string; installedAt?: string; lastUpdated?: string; gitCommitSha?: string; installPath?: string }

/** What the marketplace's local catalog says about a plugin: newest version, link. */
type Latest = { update: NonNullable<DashboardEntry['update']>; latest?: string; note: string; homepage?: string }

async function latestOf(
  $: $,
  name: string,
  installed: string,
  sha: string | undefined,
  market: Record<string, unknown>,
  marketName: string,
): Promise<Latest> {
  const location = str(market.installLocation)?.replace(/\\/g, '/')
  const refreshed = day(market.lastUpdated)
  const asOf = refreshed ? ` (catalog from ${refreshed})` : ''
  if (!location) return { update: 'unknown', note: `marketplace “${marketName}” has no local catalog` }
  const catalog = await readJson($, `${location}/.claude-plugin/marketplace.json`)
  if (!catalog) return { update: 'unknown', note: `could not read the catalog of “${marketName}”` }
  const entry = (Array.isArray(catalog.plugins) ? catalog.plugins : []).map(obj).find(e => e.name === name)
  if (!entry) return { update: 'gone', note: `not listed in “${marketName}” any more${asOf}` }
  const src = entry.source
  let latest = str(entry.version)
  if (!latest && typeof src === 'string') {
    const rel = src.replace(/^\.?\/+/, '').replace(/^\.$/, '').replace(/\/+$/, '')
    const pj = await readJson($, rel ? `${location}/${rel}/.claude-plugin/plugin.json` : `${location}/.claude-plugin/plugin.json`)
    latest = str(pj?.version)
  }
  const so = obj(src)
  if (!latest && /^v?\d+\.\d+/.test(str(so.ref) ?? '')) latest = str(so.ref)?.replace(/^v/i, '')
  const homepage =
    safeHomepage(entry.homepage) ??
    safeHomepage(entry.repository) ??
    (typeof so.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(so.repo) ? `https://github.com/${so.repo}` : undefined)
  const pinned = str(so.sha)
  const cmp = compareVersions(latest, installed)
  if (cmp === 1) return { update: 'available', latest, note: `version ${latest} is in the catalog${asOf}`, homepage }
  if (pinned && sha && !pinned.toLowerCase().startsWith(sha.slice(0, 7).toLowerCase()) && !sha.toLowerCase().startsWith(pinned.slice(0, 7).toLowerCase()) && (cmp === 0 || !latest))
    return { update: 'available', latest: latest ?? UNKNOWN, note: `a newer commit (${pinned.slice(0, 7)}) is in the catalog${asOf}`, homepage }
  if (cmp !== null || (latest && latest === installed)) return { update: 'current', latest, note: `up to date${asOf}`, homepage }
  return { update: 'unknown', latest: latest ?? UNKNOWN, note: `the catalog does not say which version is newest${asOf}`, homepage }
}

export type Collected = DashboardSnapshot

/** Collects every entry. Each source that fails adds a note instead. */
export async function collect($: $): Promise<Collected> {
  const notes: string[] = []
  const p = await paths($)
  const entries: DashboardEntry[] = []

  const [commands, tools] = await Promise.all([
    $.command.list().catch(() => {
      notes.push('Could not read the session’s commands.')
      return []
    }),
    $.tool.list().catch(() => {
      notes.push('Could not read the session’s tools.')
      return []
    }),
  ])
  const pluginOf = (c: { plugin?: string }) => (c.plugin ?? '').split('@')[0] ?? ''
  const commandsOfPlugin = (name: string): DashboardItem[] =>
    commands
      .filter(c => c.source === 'plugin' && pluginOf(c) === name)
      .map(c => ({ kind: c.name.includes(':') ? 'skill' : 'command', name: c.name, description: oneLine(c.description) }))
  const toolsWithPrefix = (prefix: string): DashboardItem[] =>
    tools
      .filter(t => t.mcp && t.name.startsWith(prefix))
      .map(t => ({ kind: 'tool', name: t.name.slice(prefix.length), description: oneLine(t.description) }))
  const commandNames = new Set(commands.map(c => c.name))

  // Config files: read first, they are quick and name the servers.
  const [marketplacesFile, recordsFile, claudeJsonFile, mcpJsonFile, userSettings, projectSettings, localSettings] = await Promise.all([
    readJson($, `${p.config}/plugins/known_marketplaces.json`),
    readJson($, `${p.config}/plugins/installed_plugins.json`),
    readJson($, p.claudeJson),
    readJson($, `${p.cwd}/.mcp.json`),
    readJson($, `${p.config}/settings.json`),
    readJson($, `${p.cwd}/.claude/settings.json`),
    readJson($, `${p.cwd}/.claude/settings.local.json`),
  ])
  const marketplaces = obj(marketplacesFile)
  const records = obj(obj(recordsFile).plugins)
  // Later files win, as Claude Code layers them: user, project, local.
  const enabledPlugins: Record<string, unknown> = {
    ...obj(userSettings?.enabledPlugins),
    ...obj(projectSettings?.enabledPlugins),
    ...obj(localSettings?.enabledPlugins),
  }

  type Cfg = { name: string; scope: string; origin: string; type: string; enabled: string }
  const cfg: Cfg[] = []
  const typeOf = (v: unknown) => {
    const o = obj(v)
    return str(o.type) ?? (o.url !== undefined ? 'http' : 'stdio')
  }
  const claudeJson = obj(claudeJsonFile)
  for (const [name, v] of Object.entries(obj(claudeJson.mcpServers)))
    cfg.push({ name, scope: 'user', origin: tilde(p.claudeJson, p.home), type: typeOf(v), enabled: UNKNOWN })
  const projects = obj(claudeJson.projects)
  const projectKey = Object.keys(projects).find(k => normPath(k) === normPath(p.cwd))
  const proj = obj(projectKey ? projects[projectKey] : undefined)
  for (const [name, v] of Object.entries(obj(proj.mcpServers)))
    cfg.push({ name, scope: 'local', origin: `${tilde(p.claudeJson, p.home)} (this folder)`, type: typeOf(v), enabled: UNKNOWN })
  const enabledJson = strings(proj.enabledMcpjsonServers)
  const disabledJson = strings(proj.disabledMcpjsonServers)
  const enableAllJson = proj.enableAllProjectMcpServers === true || localSettings?.enableAllProjectMcpServers === true
  for (const [name, v] of Object.entries(obj(obj(mcpJsonFile).mcpServers)))
    cfg.push({
      name,
      scope: 'project',
      origin: '.mcp.json',
      type: typeOf(v),
      enabled: disabledJson.has(name) ? 'no' : enabledJson.has(name) || enableAllJson ? 'yes' : 'pending approval',
    })
  const disabledServers = strings(proj.disabledMcpServers)

  // The two CLI calls run side by side: `mcp list` checks each server's health.
  const [pluginRun, mcpRun] = await Promise.all([
    runClaude($, p, ['plugin', 'list', '--json'], 60_000).then(
      r => ({ r }),
      (err: unknown) => ({ err }),
    ),
    runClaude($, p, ['mcp', 'list'], 90_000).then(
      r => ({ r }),
      (err: unknown) => ({ err }),
    ),
  ])

  // ----- plugins and mods: claude plugin list --json -----
  const seenPlugins = new Set<string>()
  let cli: CliPlugin[] = []
  let cliPath = ''
  if ('r' in pluginRun) {
    cliPath = tilde(pluginRun.r.exe, p.home)
    try {
      if (pluginRun.r.exitCode !== 0) throw new Error(oneLine(pluginRun.r.stderr || pluginRun.r.stdout, 120) || `exit code ${pluginRun.r.exitCode}`)
      const parsed = parseJsonLoose(pluginRun.r.stdout)
      const list = Array.isArray(parsed) ? parsed : obj(parsed).installed
      if (Array.isArray(list)) cli = list.filter((x): x is CliPlugin => typeof obj(x).id === 'string')
    } catch (err) {
      notes.push(`“claude plugin list” failed: ${message(err)}`)
    }
  } else notes.push(`“claude plugin list” failed: ${message(pluginRun.err)}`)

  const seenIds = new Set<string>()
  for (const pl of cli) {
    const at = pl.id.lastIndexOf('@')
    const name = at > 0 ? pl.id.slice(0, at) : pl.id
    const market = at > 0 ? pl.id.slice(at + 1) : ''
    const scope = str(pl.scope) ?? UNKNOWN
    const id = `plugin:${pl.id}:${scope}`
    if (seenIds.has(id)) continue
    seenIds.add(id)
    seenPlugins.add(name)
    const root = pl.installPath?.replace(/\\/g, '/')
    const mod = root ? await isMod($, root) : false
    let origin: string
    let description = oneLine(pl.summary)
    let version = str(pl.version) ?? UNKNOWN
    if (market === 'builtin') origin = 'built into Claude Code'
    else if (market === 'skills-dir') origin = root ? `skills folder: ${tilde(root, p.home)}` : 'skills folder'
    else if (market === 'inline') origin = root ? `--plugin-dir: ${tilde(root, p.home)}` : '--plugin-dir'
    else {
      const m = obj(marketplaces[market])
      origin = `marketplace “${market}” (${m.source ? cleanSource(m.source) : UNKNOWN})`
    }
    const items: DashboardItem[] = root ? await scanPluginFolder($, root) : []
    let homepage: string | undefined
    if (root) {
      const manifest = await readJson($, `${root}/.claude-plugin/plugin.json`)
      if (!description) description = oneLine(str(manifest?.description))
      if (version === UNKNOWN && str(manifest?.version)) version = str(manifest?.version) ?? UNKNOWN
      homepage = safeHomepage(manifest?.homepage) ?? safeHomepage(manifest?.repository)
    }
    for (const c of commandsOfPlugin(name)) if (!items.some(i => i.name === c.name || `${name}:${i.name}` === c.name)) items.push(c)
    items.push(...toolsWithPrefix(`mcp__plugin_${name.replace(/[^A-Za-z0-9_-]/g, '_')}_`))

    const recs = (Array.isArray(records[pl.id]) ? (records[pl.id] as unknown[]) : [records[pl.id]]).map(obj) as InstallRecord[]
    const rec = recs.find(r => r.scope === scope) ?? recs[0]
    const isMarket = market !== '' && !['builtin', 'skills-dir', 'inline'].includes(market) && marketplaces[market] !== undefined
    const latest = isMarket ? await latestOf($, name, version, str(rec?.gitCommitSha), obj(marketplaces[market]), market) : undefined

    const entry: DashboardEntry = {
      id,
      group: mod ? 'mod' : 'plugin',
      name: str(pl.displayName) && pl.displayName !== name ? `${pl.displayName} (${pl.id})` : pl.id,
      version,
      scope,
      enabled: pl.enabled === true ? 'yes' : pl.enabled === false ? 'no' : UNKNOWN,
      origin,
      description,
      items,
      itemsNote: market === 'builtin' && items.length === 0 ? 'Built in: its parts are not listed on disk.' : undefined,
      path: root ? tilde(root, p.home) : undefined,
      installed: day(rec?.lastUpdated) ?? day(rec?.installedAt),
      homepage: latest?.homepage ?? homepage,
      update: latest?.update,
      latest: latest?.latest,
      updateNote: latest?.note,
    }
    entry.attention = attentionOf(entry)
    entries.push(entry)
  }

  // ----- plugins of the claude.ai account, which the desktop app keeps in its own folder -----
  const [accountId, orgId] = await Promise.all([
    $.env.get('CLAUDE_CODE_ACCOUNT_UUID').then(v => v || undefined, () => undefined),
    $.env.get('CLAUDE_CODE_ORGANIZATION_UUID').then(v => v || undefined, () => undefined),
  ])
  for (const dir of await accountPluginDirs($, p, accountId, orgId)) {
    const manifest = await readJson($, `${dir}/manifest.json`)
    for (const pl of (Array.isArray(manifest?.plugins) ? manifest.plugins : []).map(obj)) {
      const folderId = str(pl.id)
      // The id names a folder: plain letters, digits, _ and - only.
      if (!folderId || !/^[\w-]+$/.test(folderId)) continue
      const id = `account:${folderId}`
      if (entries.some(x => x.id === id)) continue
      const root = `${dir}/${folderId}`
      const pj = await readJson($, `${root}/.claude-plugin/plugin.json`)
      const listedName = str(pl.name)
      const name = str(pj?.name) ?? (listedName && !isUuid(listedName) ? listedName : folderId)
      seenPlugins.add(name)
      const items = (await exists($, root)) ? await scanPluginFolder($, root) : []
      const loaded = commandsOfPlugin(name)
      for (const c of loaded) if (!items.some(i => i.name === c.name || `${name}:${i.name}` === c.name)) items.push(c)
      items.push(...toolsWithPrefix(`mcp__plugin_${name.replace(/[^A-Za-z0-9_-]/g, '_')}_`))
      const isModule = await isMod($, root)
      entries.push({
        id,
        group: 'account',
        name,
        version: str(pj?.version) ?? UNKNOWN,
        scope: 'account',
        enabled: loaded.length > 0 ? 'yes' : UNKNOWN,
        origin: accountOrigin(str(pl.marketplaceKind), str(pl.marketplaceName)),
        description: [
          isModule ? 'A mod.' : '',
          oneLine(str(pj?.description)) || (pl.convertedSkill === true ? 'A skill the app turned into a plugin.' : ''),
        ]
          .filter(Boolean)
          .join(' '),
        items,
        itemsNote: items.length === 0 ? 'Its files are not on this computer yet.' : undefined,
        path: tilde(root, p.home),
        installed: day(pl.updatedAt),
        homepage: safeHomepage(pj?.homepage) ?? safeHomepage(pj?.repository),
      })
    }
  }

  // ----- skills folders: personal (~/.claude/skills) and project (.claude/skills) -----
  const skillRoots: { dir: string; scope: string }[] = [
    { dir: `${p.config}/skills`, scope: 'user' },
    { dir: `${p.cwd}/.claude/skills`, scope: 'project' },
  ]
  for (const { dir, scope } of skillRoots) {
    if (scope === 'project' && normPath(dir) === normPath(`${p.config}/skills`)) continue
    for (const d of await listDir($, dir)) {
      if (d.kind !== 'dir') continue
      const root = `${dir}/${d.name}`
      const manifest = await readJson($, `${root}/.claude-plugin/plugin.json`)
      if (manifest) {
        // A plugin folder in a skills folder: loads as <name>@skills-dir.
        const name = str(manifest.name) ?? d.name
        if (seenPlugins.has(name)) continue
        seenPlugins.add(name)
        const items = await scanPluginFolder($, root)
        for (const c of commandsOfPlugin(name)) if (!items.some(i => i.name === c.name)) items.push(c)
        const setting = enabledPlugins[`${name}@skills-dir`]
        entries.push({
          id: `skills-dir:${scope}:${d.name}`,
          group: (await isMod($, root)) ? 'mod' : 'plugin',
          name: `${name}@skills-dir`,
          version: str(manifest.version) ?? UNKNOWN,
          scope,
          enabled: setting === false ? 'no' : setting === true || commandsOfPlugin(name).length > 0 ? 'yes' : UNKNOWN,
          origin: `skills folder: ${tilde(root, p.home)}`,
          description: oneLine(str(manifest.description)),
          items,
          path: tilde(root, p.home),
          homepage: safeHomepage(manifest.homepage) ?? safeHomepage(manifest.repository),
        })
        continue
      }
      const text = await readText($, `${root}/SKILL.md`)
      if (text === undefined) continue
      const md = describeMarkdown(text)
      const name = md.name ?? d.name
      entries.push({
        id: `skill:${scope}:${d.name}`,
        group: 'skill',
        name,
        version: md.version ?? UNKNOWN,
        scope,
        enabled: commandNames.has(name) ? 'yes' : UNKNOWN,
        origin: tilde(`${root}/SKILL.md`, p.home),
        description: md.description,
        items: [{ kind: 'skill', name: `/${name}`, description: md.description }],
        path: tilde(root, p.home),
      })
    }
  }
  // Personal and project slash commands (.claude/commands/*.md).
  for (const { dir, scope } of [
    { dir: `${p.config}/commands`, scope: 'user' },
    { dir: `${p.cwd}/.claude/commands`, scope: 'project' },
  ]) {
    if (scope === 'project' && normPath(dir) === normPath(`${p.config}/commands`)) continue
    for (const f of await listDir($, dir)) {
      if (f.kind !== 'file' || !f.name.toLowerCase().endsWith('.md')) continue
      const text = await readText($, `${dir}/${f.name}`)
      if (text === undefined) continue
      const md = describeMarkdown(text)
      const name = f.name.replace(/\.md$/i, '')
      entries.push({
        id: `command:${scope}:${name}`,
        group: 'skill',
        name: `/${name} (command)`,
        version: md.version ?? UNKNOWN,
        scope,
        enabled: commandNames.has(name) ? 'yes' : UNKNOWN,
        origin: tilde(`${dir}/${f.name}`, p.home),
        description: md.description,
        items: [{ kind: 'command', name: `/${name}`, description: md.description }],
        path: tilde(`${dir}/${f.name}`, p.home),
      })
    }
  }

  // ----- MCP servers: config files for scope, claude mcp list for status -----
  let listed: McpListLine[] = []
  if ('r' in mcpRun) {
    if (!cliPath) cliPath = tilde(mcpRun.r.exe, p.home)
    if (mcpRun.r.exitCode === 0) listed = parseMcpList(mcpRun.r.stdout, cfg.map(c => c.name))
    else notes.push(`“claude mcp list” failed: ${oneLine(mcpRun.r.stderr || mcpRun.r.stdout, 120) || `exit code ${mcpRun.r.exitCode}`}`)
  } else notes.push(`“claude mcp list” failed: ${message(mcpRun.err)}`)

  const seenServers = new Set<string>()
  const addServer = (name: string, c: Cfg | undefined, status: string | undefined) => {
    seenServers.add(name)
    const pluginServer = /^plugin:([^:]+):(.+)$/.exec(name)
    const prefix = pluginServer ? toolPrefix(`plugin_${pluginServer[1]}_${pluginServer[2]}`) : toolPrefix(name)
    const items = toolsWithPrefix(prefix)
    const lowered = (status ?? '').toLowerCase()
    const enabled = disabledServers.has(name)
      ? 'no'
      : c?.enabled && c.enabled !== UNKNOWN
        ? c.enabled
        : lowered.includes('disabled')
          ? 'no'
          : status
            ? 'yes'
            : UNKNOWN
    const entry: DashboardEntry = {
      id: `mcp:${c?.scope ?? 'cli'}:${name}`,
      group: 'mcp',
      name,
      version: UNKNOWN,
      scope: c?.scope ?? (pluginServer ? `plugin ${pluginServer[1]}` : UNKNOWN),
      enabled,
      status: status ?? 'not checked',
      origin: c ? `${c.origin} · ${c.type}` : pluginServer ? `plugin ${pluginServer[1]}` : '“claude mcp list”',
      description: '',
      items,
      itemsNote: items.length === 0 ? 'No tools: the server is not connected in this session.' : undefined,
    }
    entry.attention = attentionOf(entry)
    entries.push(entry)
  }
  for (const c of cfg) {
    if (entries.some(x => x.id === `mcp:${c.scope}:${c.name}`)) continue
    addServer(c.name, c, listed.find(l => l.name === c.name)?.status)
  }
  for (const l of listed) if (!seenServers.has(l.name)) addServer(l.name, undefined, l.status)

  // ----- what only this session has: plugins and MCP servers the app added -----
  const appPlugins = new Map<string, DashboardItem[]>()
  for (const c of commands) {
    if (c.source !== 'plugin') continue
    const name = pluginOf(c)
    if (!name || seenPlugins.has(name)) continue
    const list = appPlugins.get(name) ?? []
    list.push({ kind: c.name.includes(':') ? 'skill' : 'command', name: c.name, description: oneLine(c.description) })
    appPlugins.set(name, list)
  }
  for (const [name, items] of appPlugins)
    entries.push({
      id: `app-plugin:${name}`,
      group: 'app',
      name,
      version: UNKNOWN,
      scope: 'app (this session)',
      enabled: 'yes',
      origin: 'added by the app for this session, not in “claude plugin list”',
      description: '',
      items,
    })
  const appServers = new Map<string, DashboardItem[]>()
  const localPrefixes = [...seenServers].map(n => {
    const ps = /^plugin:([^:]+):(.+)$/.exec(n)
    return ps ? toolPrefix(`plugin_${ps[1]}_${ps[2]}`) : toolPrefix(n)
  })
  for (const t of tools) {
    if (!t.mcp || localPrefixes.some(pre => t.name.startsWith(pre))) continue
    const m = /^mcp__(.+?)__(.+)$/.exec(t.name)
    if (!m || m[1] === undefined || m[2] === undefined) continue
    if (m[1].startsWith('plugin_')) continue // a plugin's server: listed with its plugin
    const list = appServers.get(m[1]) ?? []
    list.push({ kind: 'tool', name: m[2], description: oneLine(t.description) })
    appServers.set(m[1], list)
  }
  for (const [name, items] of appServers)
    entries.push({
      id: `app-mcp:${name}`,
      group: 'connector',
      name: `${name} (MCP)`,
      version: UNKNOWN,
      scope: 'app (this session)',
      enabled: 'yes',
      status: 'connected',
      origin: 'the desktop app or claude.ai, not a local config file',
      description: '',
      items,
    })

  return { at: Date.now(), entries, notes, cli: cliPath }
}
