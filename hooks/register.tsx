// dashboard: a read-only sidebar in static pixel art. Limits (5-hour,
// weekly, context fill, session cost) and everything installed locally
// (plugins, mods, skills, MCP servers) with what each one adds.
// It opens at every session start, resume and /clear; /pixel-dashboard
// reopens it.
// It reads files and runs `claude plugin list --json` and `claude mcp list`;
// it writes nothing to disk and changes no setting.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, SessionContextUsage, SessionCost, SessionRateLimit } from 'claude-code'

import type { DashboardEntry, DashboardLimit, DashboardSnapshot, DashboardTab, DashboardUsage } from '../types'
import { collect, UNKNOWN } from './collect'
import {
  barGrid,
  ICONS,
  INK,
  levelOf,
  mascot,
  moodOf,
  plate,
  row as pxRow,
  textGrid,
  toCells,
  toSvg,
  type Grid,
  type Level,
  type Mood,
} from './pixel'

type $ = EngineInterface

const PANE = 'dashboard'
const TITLE = 'Dashboard'

// "/dashboard" is a name Claude Code keeps for itself (and the desktop app
// does not offer it), so the pane opens with /pixel-dashboard. The hook does
// not answer "dashboard", so Claude Code's own command stays its own.

const tab = atom({ plugin: 'dashboard', key: 'tab' } as const, 'limits' as DashboardTab)
const expanded = atom({ plugin: 'dashboard', key: 'expanded' } as const, [] as string[])
// The app's own MCP servers are many and rarely what you look for: folded at first.
const collapsed = atom({ plugin: 'dashboard', key: 'collapsed' } as const, ['connector'] as string[])
const filter = atom({ plugin: 'dashboard', key: 'filter' } as const, '')
const busy = atom({ plugin: 'dashboard', key: 'busy' } as const, false)
const EMPTY: DashboardSnapshot = { at: 0, entries: [], notes: [] }
const snapshot = atom({ plugin: 'dashboard', key: 'snapshot' } as const, EMPTY, { shape: 'snapshot-2' })
const usage = atom({ plugin: 'dashboard', key: 'usage' } as const, { at: 0, limits: [] } as DashboardUsage, {
  shape: 'usage-2',
})

// ---------- reading ----------

export function toUsage(u: {
  rateLimits: readonly SessionRateLimit[]
  context: SessionContextUsage
  cost?: SessionCost
}): DashboardUsage {
  return {
    at: Date.now(),
    limits: u.rateLimits
      .filter(l => Number.isFinite(l.percentUsed))
      .map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt })),
    contextPercent: u.context.percent,
    contextTokens: u.context.tokens,
    contextWindow: u.context.window,
    costUsd: u.cost && Number.isFinite(u.cost.usd) ? u.cost.usd : undefined,
    costIsPartial: u.cost?.hasUnknownPrice === true ? true : undefined,
  }
}

async function refreshUsage($: $): Promise<void> {
  try {
    const u = await $.session.usage()
    await update($, usage, () => toUsage(u))
  } catch {
    // Keep the last reading.
  }
}

let running: Promise<void> | undefined

/** Re-reads everything. One run at a time; a second ask joins the first. */
function refresh($: $): Promise<void> {
  if (running) return running
  running = (async () => {
    await update($, busy, () => true)
    try {
      await refreshUsage($)
      const snap = await collect($)
      await update($, snapshot, () => snap)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await update($, snapshot, s => ({ ...s, at: Date.now(), notes: [`Refresh failed: ${msg.slice(0, 160)}`] }))
    } finally {
      running = undefined
      await update($, busy, () => false)
    }
  })().catch(() => {
    // The module was unloaded or the session ended mid-refresh: nothing to show.
    running = undefined
  })
  return running
}

async function openPane($: $, focus = false): Promise<boolean> {
  try {
    // The pane paints its own berry-pink ground under the body (a request the
    // surface may decline; the root Box paints it as well).
    const r = await $.ui.open(
      focus ? { id: PANE, title: TITLE, focus: true, backgroundColor: INK.bg } : { id: PANE, title: TITLE, backgroundColor: INK.bg },
    )
    return r.isPlaced
  } catch {
    return false
  }
}

// ---------- formatting (pure) ----------

const LIMIT_NAMES: Record<string, string> = {
  five_hour: '5-hour limit',
  seven_day: 'Weekly limit',
  seven_day_opus: 'Weekly limit (Opus)',
  seven_day_sonnet: 'Weekly limit (Sonnet)',
  spend_limit: 'Spend limit',
}

export function limitName(kind: string): string {
  return LIMIT_NAMES[kind] ?? kind.replace(/_/g, ' ')
}

function two(n: number): string {
  return String(n).padStart(2, '0')
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Whether a limit's reset time has passed since it was read: its numbers are old. */
export function isStale(l: DashboardLimit, now: number): boolean {
  const t = l.resetsAt ? Date.parse(l.resetsAt) : NaN
  return Number.isFinite(t) && t <= now
}

/** "resets today 14:00 · in 2h 5m", or what is known of it. */
export function resetText(iso: string | undefined, now: number): string {
  if (!iso) return 'reset time unknown'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'reset time unknown'
  const d = new Date(t)
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`
  const sameDay = new Date(now).toDateString() === d.toDateString()
  const stamp = sameDay ? `today ${clock}` : `${DAYS[d.getDay()]} ${two(d.getDate())}.${two(d.getMonth() + 1)}. ${clock}`
  if (t <= now) return `reset ${stamp} · the next reply brings fresh numbers`
  const mins = Math.max(1, Math.round((t - now) / 60_000))
  const left = mins >= 1440 ? `${Math.floor(mins / 1440)}d ${Math.floor((mins % 1440) / 60)}h` : mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`
  return `resets ${stamp} · in ${left}`
}

export function ago(ms: number, now: number): string {
  if (!ms) return 'never'
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86_400)} d ago`
}

function tokens(n: number | undefined): string {
  if (n === undefined) return UNKNOWN
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)
}

export function money(usd: number): string {
  return usd >= 100 ? `$${usd.toFixed(0)}` : usd >= 10 ? `$${usd.toFixed(1)}` : `$${usd.toFixed(2)}`
}

const MOOD_LINE: Record<Mood, string> = {
  happy: 'All comfy! Plenty of room left.',
  worried: 'Getting full… pace yourself a little.',
  dizzy: 'Almost out! A limit is nearly reached.',
  sleepy: 'Zzz… the numbers arrive with Claude’s first reply.',
}

/** The mood line on the white-pink header card: deep tones that read on it. */
const MOOD_ON_BLUSH: Record<Mood, string> = {
  happy: '#1e7d55',
  worried: '#9a6400',
  dizzy: '#b8324f',
  sleepy: '#7a4a6e',
}

const TEXT_COLOR: Record<Level, string | undefined> = {
  ok: INK.ok,
  warn: INK.warn,
  danger: INK.bad,
  info: INK.info,
  idle: undefined,
}

type Group = DashboardEntry['group']
const GROUPS: { group: Group; title: string; icon: string }[] = [
  { group: 'plugin', title: 'Plugins', icon: 'cartridge' },
  { group: 'mod', title: 'Mods', icon: 'star' },
  { group: 'account', title: 'Account plugins', icon: 'cloud' },
  { group: 'skill', title: 'Skills', icon: 'book' },
  { group: 'mcp', title: 'MCP servers', icon: 'server' },
  { group: 'app', title: 'Other plugins from the app', icon: 'heart' },
  { group: 'connector', title: 'App tools and connectors', icon: 'server' },
]

/** The glyph and color an entry's row starts with. */
export function glyphOf(x: DashboardEntry): [string, string | undefined] {
  if (x.update === 'available') return ['▲', INK.warn]
  if (x.attention) return ['!', INK.bad]
  if (x.enabled === 'no') return ['○', INK.off]
  if (x.enabled === 'pending approval') return ['◔', INK.warn]
  if (x.enabled === 'yes') return ['●', INK.ok]
  return ['◌', INK.off]
}

export function matchesFilter(x: DashboardEntry, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  const hay = [x.name, x.description, x.origin, x.scope, x.status ?? '', ...x.items.map(i => i.name)].join(' ').toLowerCase()
  return needle.split(/\s+/).every(w => hay.includes(w))
}

function rank(x: DashboardEntry): number {
  if (x.attention) return 0
  if (x.enabled === 'yes') return 1
  if (x.enabled === 'pending approval') return 2
  if (x.enabled === UNKNOWN) return 3
  return 4
}

export function sortEntries(list: readonly DashboardEntry[]): DashboardEntry[] {
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

function enabledWord(x: DashboardEntry): string {
  return x.enabled === 'yes' ? 'enabled' : x.enabled === 'no' ? 'disabled' : x.enabled === UNKNOWN ? 'enabled: unknown' : x.enabled
}

// ---------- the module ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    try {
      await $.command.register({
        name: 'pixel-dashboard',
        description: 'Open the pixel dashboard: limits and everything installed',
        argumentHint: '[limits|installed|close]',
        immediate: true,
      })
    } catch {
      // Another plugin holds the name: the pane still opens at every start.
    }
    void openPane($)
    void refresh($)
    $.clock.every(60_000, () => refreshUsage($))
    return started
  })

  // /clear raises no session.start; the classic SessionStart (source "clear") does.
  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    if (e.source === 'clear' || e.source === 'resume' || e.source === 'startup') {
      void openPane($)
      if (e.source === 'clear') void refresh($)
    }
    return result
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    await update($, usage, () => toUsage(e))
    return next(e)
  })

  on('command.run', { command: 'pixel-dashboard' }, async ($, e) => {
    const arg = String(e.args ?? '').trim().toLowerCase()
    if (arg === 'close') {
      await $.ui.close({ id: PANE })
      return { text: 'Dashboard closed. /pixel-dashboard brings it back.' }
    }
    if (arg === 'limits' || arg === 'installed') await update($, tab, () => arg as DashboardTab)
    const placed = await openPane($, true)
    void refresh($)
    return { text: placed ? 'Dashboard opened.' : 'Dashboard opened (this window has no room to show it yet).' }
  }).catch(() => ({ text: 'The dashboard could not open.' }))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button, Input, Link } = ui
    // The terminal draws no SVG (the table may still name it): it gets cells.
    const isTerminal = e.surface === 'terminal'
    const Svg = !isTerminal && 'Svg' in ui ? ui.Svg : undefined
    const Raster = isTerminal && 'Raster' in ui ? ui.Raster : undefined
    const [current, open, folded, query, isBusy, snap, use] = await Promise.all([
      read($, tab),
      read($, expanded),
      read($, collapsed),
      read($, filter),
      read($, busy),
      read($, snapshot),
      read($, usage),
    ])
    const now = Date.now()
    const columns = Math.max(24, Number(e.props.bodyColumns) || 48)

    /** Pixel art: an SVG where the surface draws one, terminal cells, else nothing. */
    const art = (key: string, grid: Grid, alt: string, scale = 3) =>
      Svg ? (
        <Svg key={key} source={toSvg(grid, scale)} alt={alt} />
      ) : Raster ? (
        <Raster key={key} {...toCells(grid)} />
      ) : null

    const fiveHour = use.limits.find(l => l.kind === 'five_hour')
    const weekly = use.limits.find(l => l.kind === 'seven_day')
    const others = use.limits.filter(l => l !== fiveHour && l !== weekly)
    const fresh = (l: DashboardLimit | undefined) => (l && !isStale(l, now) ? l.percentUsed : undefined)
    const mood = moodOf([fresh(fiveHour), fresh(weekly), ...others.map(fresh)])

    // Minimized desktop widget: a glance, no controls.
    if (e.props.placement === 'widget') {
      const pct = (l: DashboardLimit | undefined) => (l ? `${Math.round(l.percentUsed)}%` : '–')
      return (
        <Box flexDirection="row" gap={1} alignItems="center" backgroundColor={INK.bg} paddingX={2} paddingY={1}>
          {art('w-mascot', mascot(mood), `dashboard mascot, ${mood}`, 2)}
          <Box flexDirection="column">
            <Text color={INK.text}>
              5h {pct(fiveHour)} · week {pct(weekly)}
            </Text>
            <Text color={INK.dim}>context {use.contextPercent === undefined ? '–' : `${Math.round(use.contextPercent)}%`}</Text>
          </Box>
        </Box>
      )
    }

    // ----- header: the mascot, the title in pixel letters, the tabs -----
    const wideArt = Svg !== undefined || columns >= 58
    const banner = wideArt
      ? pxRow([mascot(mood), plate(textGrid('DASHBOARD', 'o', 'b'))], 3)
      : mascot(mood)
    const header = (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column" gap={1} backgroundColor={INK.blush} borderStyle="bold" borderColor={INK.border} paddingX={2} paddingY={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            {art('banner', banner, `Dashboard, the mascot looks ${mood}`, 3)}
            {wideArt ? null : (
              <Text color={INK.onBlush} bold>
                DASHBOARD
              </Text>
            )}
          </Box>
          <Text color={MOOD_ON_BLUSH[mood]} bold>
            ♥ {MOOD_LINE[mood]}
          </Text>
        </Box>
        <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          <Button key="tab:limits" hotkey="1" variant={current === 'limits' ? 'primary' : 'secondary'} onPress={() => update($, tab, () => 'limits' as DashboardTab)}>
            ♥ Limits
          </Button>
          <Button key="tab:installed" hotkey="2" variant={current === 'installed' ? 'primary' : 'secondary'} onPress={() => update($, tab, () => 'installed' as DashboardTab)}>
            ★ Installed
          </Button>
          <Button key="refresh" hotkey="r" onPress={() => refresh($)}>
            {isBusy ? '… Reading' : '↻ Refresh'}
          </Button>
        </Box>
        <Text color={INK.dim}>
          {isBusy ? 'Reading…' : `Updated ${ago(Math.max(snap.at, use.at), now)}`} · read-only
        </Text>
      </Box>
    )

    // ----- Limits tab -----
    const segments = Svg ? 24 : Math.max(8, Math.min(24, Math.floor((columns - 3) / 3)))

    const card = (key: string, children: RenderChildren[]) => (
      <Box key={key} flexDirection="column" borderStyle="bold" borderColor={INK.border} backgroundColor={INK.card} paddingX={1} marginBottom={1}>
        {children}
      </Box>
    )

    const meter = (
      key: string,
      icon: string,
      label: string,
      percent: number | undefined,
      caption: string,
      level: Level,
      unit = 'used',
    ) =>
      card(key, [
        <Box key="top" flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            {art(`${key}-icon`, ICONS[icon] ?? [], `${icon} icon`, 2)}
            <Text color={INK.text} bold>{label}</Text>
          </Box>
          {percent === undefined ? (
            <Text color={INK.dim}>{UNKNOWN}</Text>
          ) : Svg ? (
            art(`${key}-pct`, plate(textGrid(`${Math.round(percent)}%`, 'o', TEXT_SHADOW[level]), 'w', 1), `${Math.round(percent)}% ${unit}`, 3)
          ) : (
            <Text bold color={TEXT_COLOR[level] ?? INK.text}>
              {Math.round(percent)}% {unit}
            </Text>
          )}
        </Box>,
        percent === undefined ? null : art(`${key}-bar`, barGrid(percent, segments, level), `${Math.round(percent)}% ${unit}`, 3),
        <Text color={INK.dim} key="cap" wrap="wrap">
          {caption}
        </Text>,
      ])

    const limitCard = (key: string, icon: string, label: string, l: DashboardLimit | undefined) => {
      if (!l) return meter(key, icon, label, undefined, 'unknown until Claude’s first reply in this session', 'idle')
      const stale = isStale(l, now)
      return meter(key, icon, label, l.percentUsed, resetText(l.resetsAt, now), stale ? 'idle' : levelOf(l.percentUsed))
    }

    const contextCaption =
      use.contextTokens === undefined
        ? `window ${tokens(use.contextWindow)} tokens · fill unknown until the first reply`
        : `${tokens(use.contextTokens)} of ${tokens(use.contextWindow)} tokens`

    const limitsTab = (
      <Box flexDirection="column">
        {limitCard('five', 'hourglass', '5-hour limit', fiveHour)}
        {limitCard('week', 'calendar', 'Weekly limit', weekly)}
        {others.map(l => limitCard(`limit-${l.kind}`, 'calendar', limitName(l.kind), l))}
        {meter(
          'context',
          'jar',
          'Context',
          use.contextPercent,
          contextCaption,
          use.contextPercent === undefined ? 'idle' : use.contextPercent >= 90 ? 'danger' : use.contextPercent >= 75 ? 'warn' : 'info',
          'full',
        )}
        {use.costUsd === undefined
          ? null
          : card('cost', [
              <Box key="top" flexDirection="row" justifyContent="space-between" alignItems="center" gap={1}>
                <Box flexDirection="row" gap={1} alignItems="center">
                  {art('cost-icon', ICONS.coin ?? [], 'coin icon', 2)}
                  <Text color={INK.text} bold>Session cost</Text>
                </Box>
                {Svg ? art('cost-sum', plate(textGrid(money(use.costUsd), 'o', 'y'), 'w', 1), money(use.costUsd), 3) : <Text color={INK.text} bold>{money(use.costUsd)}</Text>}
              </Box>,
              <Text color={INK.dim} key="cap" wrap="wrap">
                Claude Code’s own estimate{use.costIsPartial ? ' (some models have no known price)' : ''}, not your bill.
              </Text>,
            ])}
        <Text color={INK.dim} wrap="wrap">
          Limits come from the last reply, read {ago(use.at, now)}. Only Claude subscriptions (Pro, Max) report them.
        </Text>
      </Box>
    )

    // ----- Installed tab -----
    const flip = (list: readonly string[], id: string) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])
    const toggleOpen = (id: string) => () => update($, expanded, list => flip(list, id))
    const toggleFold = (id: string) => () => update($, collapsed, list => flip(list, id))

    const field = (label: string, value: string, color?: string) => (
      <Box key={`f-${label}`} flexDirection="row" gap={1}>
        <Box width={10} flexShrink={0}>
          <Text color={INK.dim}>{label}</Text>
        </Box>
        <Text wrap="wrap" color={color ?? INK.text}>
          {value}
        </Text>
      </Box>
    )

    const details = (x: DashboardEntry) => {
      const kinds = [...new Set(x.items.map(i => i.kind))]
      return (
        <Box key="details" flexDirection="column" paddingLeft={2} marginBottom={1}>
          {x.description ? (
            <Text color={INK.text} key="desc" wrap="wrap">
              {x.description}
            </Text>
          ) : null}
          {x.attention ? field('Look', x.attention, INK.warn) : null}
          {field(
            'Version',
            x.update === 'available' && x.latest && x.latest !== UNKNOWN ? `${x.version} → ${x.latest}` : x.version,
            x.update === 'available' ? INK.warn : undefined,
          )}
          {x.updateNote ? field('Catalog', x.updateNote) : null}
          {field('Scope', x.scope)}
          {field('Enabled', enabledWord(x), x.enabled === 'no' ? INK.off : undefined)}
          {x.status ? field('Status', x.status, x.attention ? INK.bad : undefined) : null}
          {field('From', x.origin)}
          {x.installed ? field('Installed', x.installed) : null}
          {x.path ? field('Folder', x.path) : null}
          {x.homepage ? (
            <Box key="f-home" flexDirection="row" gap={1}>
              <Box width={10} flexShrink={0}>
                <Text color={INK.dim}>Homepage</Text>
              </Box>
              <Link href={x.homepage} label={x.homepage} />
            </Box>
          ) : null}
          {x.items.length === 0 ? (
            <Text color={INK.dim} key="none">
              {x.itemsNote ?? 'No commands, skills or tools found.'}
            </Text>
          ) : (
            kinds.map(kind => {
              const items = x.items.filter(i => i.kind === kind)
              return (
                <Box key={`kind-${kind}`} flexDirection="column" marginTop={1}>
                  <Text bold color={INK.info}>
                    {kind === 'mcp' ? 'MCP servers' : `${kind}s`} ({items.length})
                  </Text>
                  {items.map((i, n) => (
                    <Text color={INK.text} key={`item-${n}`} wrap="truncate-end">
                      · {i.name}
                      {i.description ? <Text color={INK.dim}> — {i.description}</Text> : null}
                    </Text>
                  ))}
                </Box>
              )
            })
          )}
        </Box>
      )
    }

    const entryRow = (x: DashboardEntry) => {
      const isOpen = open.includes(x.id)
      const [glyph, color] = glyphOf(x)
      const facts = [
        x.version === UNKNOWN ? 'v unknown' : `v${x.version.replace(/^v/i, '')}`,
        x.scope,
        ...(x.update === 'available' ? [x.latest && x.latest !== UNKNOWN ? `→ ${x.latest}` : 'new commit'] : []),
        ...(x.status && x.group === 'mcp' ? [x.status] : x.enabled === 'no' ? ['disabled'] : []),
      ].join(' · ')
      return (
        <Box key={`row-${x.id}`} flexDirection="column">
          <Button key={`entry:${x.id}`} plain label={`${x.name}, ${facts}`} onPress={toggleOpen(x.id)}>
            <Text color={color ?? INK.text}>{glyph}</Text>{' '}
            <Text color={INK.text}>
              {isOpen ? '▾' : '▸'} {x.name}
            </Text>{' '}
            <Text color={INK.dim}>{facts}</Text>
          </Button>
          {isOpen ? details(x) : null}
        </Box>
      )
    }

    const visible = snap.entries.filter(x => matchesFilter(x, query))
    const attention = snap.entries.filter(x => x.attention)
    const count = (g: Group) => snap.entries.filter(x => x.group === g).length
    const updates = snap.entries.filter(x => x.update === 'available').length

    const summary = [
      `${count('plugin')} plugins`,
      `${count('mod')} mods`,
      ...(count('account') ? [`${count('account')} account plugins`] : []),
      `${count('skill')} skills`,
      `${count('mcp')} MCP`,
      ...(count('app') ? [`${count('app')} other from the app`] : []),
      ...(count('connector') ? [`${count('connector')} app connectors`] : []),
    ].join(' · ')

    const installedTab =
      snap.at === 0 ? (
        <Text color={INK.dim}>{isBusy ? 'Reading what is installed…' : 'Nothing read yet. Press Refresh.'}</Text>
      ) : (
        <Box flexDirection="column">
          <Text color={INK.text} key="summary" wrap="wrap">
            {summary}
            {updates ? <Text color={INK.warn}> · ▲ {updates} update{updates === 1 ? '' : 's'}</Text> : null}
          </Text>
          {attention.length
            ? card('attention', [
                <Box key="top" flexDirection="row" gap={1} alignItems="center">
                  {art('alert-icon', ICONS.alert ?? [], 'alert icon', 2)}
                  <Text bold color={INK.warn}>
                    Needs a look ({attention.length})
                  </Text>
                </Box>,
                ...attention.map(x => (
                  <Button key={`look:${x.id}`} plain label={`${x.name}: ${x.attention}`} onPress={toggleOpen(x.id)}>
                    <Text color={INK.text}>· {x.name}</Text> <Text color={INK.dim}>— {x.attention}</Text>
                  </Button>
                )),
              ])
            : null}
          <Box key="tools" flexDirection="row" gap={1} flexWrap="wrap" alignItems="center" marginY={1}>
            <Input
              key="filter"
              label="Filter"
              placeholder="name, skill, tool…"
              value={query}
              submitLabel="filter"
              onInput={v => update($, filter, () => v)}
              onSubmit={v => update($, filter, () => v)}
            />
            {query ? (
              <Button key="clear-filter" plain onPress={() => update($, filter, () => '')}>
                <Text color={INK.accent}>✕ clear</Text>
              </Button>
            ) : null}
            <Button key="expand-all" plain onPress={() => update($, expanded, () => visible.map(x => x.id))}>
              <Text color={INK.accent}>▾ open all</Text>
            </Button>
            <Button key="collapse-all" plain onPress={() => update($, expanded, () => [])}>
              <Text color={INK.accent}>▸ close all</Text>
            </Button>
          </Box>
          {GROUPS.map(g => {
            const list = sortEntries(visible.filter(x => x.group === g.group))
            const total = count(g.group)
            // Groups only some setups have stay away while empty.
            if (total === 0 && (g.group === 'account' || g.group === 'app' || g.group === 'connector')) return null
            // A filter shows its matches even in a folded group.
            const isFolded = !query && folded.includes(g.group)
            return (
              <Box key={`group-${g.group}`} flexDirection="column" marginBottom={1}>
                <Box flexDirection="row" gap={1} alignItems="center">
                  {art(`g-${g.group}`, ICONS[g.icon] ?? [], `${g.title} icon`, 2)}
                  <Button key={`group:${g.group}`} plain label={`${g.title} (${list.length})`} onPress={toggleFold(g.group)}>
                    <Text color={INK.text} bold>
                      {isFolded ? '▸' : '▾'} {g.title.toUpperCase()}
                    </Text>{' '}
                    <Text color={INK.dim}>({query ? `${list.length} of ${total}` : total})</Text>
                  </Button>
                </Box>
                {isFolded ? null : list.length === 0 ? (
                  <Text color={INK.dim}>{query ? 'nothing matches' : 'none'}</Text>
                ) : (
                  list.map(entryRow)
                )}
              </Box>
            )
          })}
          {snap.notes.map((n, i) => (
            <Text key={`note-${i}`} color={INK.warn} wrap="wrap">
              ! {n}
            </Text>
          ))}
          <Text color={INK.dim} wrap="wrap">
            ● enabled ○ disabled ▲ update ! needs a look ◌ unknown · click an entry for its commands, skills and tools.
          </Text>
          {snap.cli ? (
            <Text color={INK.dim} wrap="truncate-middle">
              Lists from {snap.cli}
            </Text>
          ) : null}
        </Box>
      )

    return (
      <Box flexDirection="column" gap={1} backgroundColor={INK.bg} paddingX={3} paddingY={2} minHeight="100%" flexGrow={1}>
        {header}
        {current === 'limits' ? limitsTab : installedTab}
      </Box>
    )
  })
}

/** The pixel shadow under a big number, in its level's color. */
const TEXT_SHADOW: Record<Level, string> = {
  ok: 'g',
  warn: 'y',
  danger: 'r',
  info: 's',
  idle: 'T',
}
