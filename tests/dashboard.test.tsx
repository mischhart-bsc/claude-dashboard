import type { SessionUsage } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import {
  accountOrigin,
  attentionOf,
  cleanSource,
  compareVersions,
  describeMarkdown,
  frontmatter,
  mask,
  oneLine,
  parseJsonLoose,
  parseMcpList,
  safeHomepage,
} from '../hooks/collect'
import { isStale, resetText } from '../hooks/register'
import { barGrid, filledSegments, ICONS, INK, mascot, moodOf, plate, textGrid, toCells, toSvg } from '../hooks/pixel'

// ---------- fixtures: a fake machine ----------

const HOME = 'C:/Users/tester'
const CWD = 'C:/work/proj'
const LOCAL = 'C:/Users/tester/AppData/Local'
const APPCC = `${LOCAL}/Claude-Data/claude_abc/claude-code`
// The running version's copy, not the newer leftover beside it.
const EXE = `${APPCC}/2.1.345/b1/claude.exe`
// Fake key-shaped values, built at run time so no scanner mistakes the source for a leak.
const SECRET_TOKEN = ['gh', 'p_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0123456789ab'].join('')
const SECRET_ENV = 'super-secret-env-value-123'

const PLUGIN_LIST = JSON.stringify([
  {
    id: 'notes@my-market',
    version: '1.2.0',
    scope: 'user',
    enabled: true,
    installPath: 'C:\\Users\\tester\\.claude\\plugins\\cache\\my-market\\notes\\1.2.0',
  },
  { id: 'cc-plugin-verbs@builtin', version: 'unknown', scope: 'user', enabled: true, displayName: 'Spinner verbs', summary: 'The words beside the spinner' },
  { id: 'paneful@my-market', version: '0.3.0', scope: 'project', enabled: false, installPath: 'C:/Users/tester/.claude/plugins/cache/my-market/paneful/0.3.0' },
])

const MCP_LIST = [
  'Checking MCP server health...',
  '',
  `github: npx -y server-github --token ${SECRET_TOKEN} - ✓ Connected`,
  'localdb: node C:/db/server.js - ✗ Failed to connect',
  'plugin:notes:search: node search.js - ✓ Connected',
].join('\n')

const NOTES = `${HOME}/.claude/plugins/cache/my-market/notes/1.2.0`
const MARKET = `${HOME}/.claude/plugins/marketplaces/my-market`
// The desktop app's copy of the claude.ai account's plugins.
const RPM = `${LOCAL}/Claude-Data/claude_abc/rpm/acct0001/org00001`
const FILES: Record<string, string> = {
  [`${HOME}/.claude/plugins/known_marketplaces.json`]: JSON.stringify({
    'my-market': {
      source: { source: 'git', url: `https://user:${SECRET_TOKEN}@github.com/acme/market.git?x=1` },
      installLocation: 'C:\\Users\\tester\\.claude\\plugins\\marketplaces\\my-market',
      lastUpdated: '2026-12-01T09:00:00.000Z',
    },
  }),
  // The marketplace's local catalog: notes has a newer version, paneful is current.
  [`${MARKET}/.claude-plugin/marketplace.json`]: JSON.stringify({
    name: 'my-market',
    plugins: [
      { name: 'notes', version: '1.10.0', source: './notes', homepage: `https://x:${SECRET_TOKEN}@notes.example.com/home?k=1` },
      { name: 'paneful', source: './paneful' },
    ],
  }),
  [`${MARKET}/paneful/.claude-plugin/plugin.json`]: JSON.stringify({ name: 'paneful', version: '0.3.0' }),
  [`${HOME}/.claude/plugins/installed_plugins.json`]: JSON.stringify({
    version: 2,
    plugins: {
      'notes@my-market': [{ scope: 'user', installedAt: '2026-10-01T08:00:00.000Z', lastUpdated: '2026-11-02T08:00:00.000Z', gitCommitSha: 'abc1234' }],
    },
  }),
  [`${RPM}/manifest.json`]: JSON.stringify({
    lastUpdated: 1,
    plugins: [
      { id: 'plugin_setup', name: 'a382e72d-390f-41fe-bb53-eeb7050ed284', updatedAt: '2026-12-06T04:43:16Z', marketplaceName: 'anthropic-plugin-directory', marketplaceKind: 'other_catalog' },
      { id: 'plugin_upload', name: 'my-report', updatedAt: '2026-10-10T07:57:40Z', marketplaceName: 'My Uploads', marketplaceKind: 'account_uploads', convertedSkill: true },
      { id: '../evil', name: 'evil-plugin' },
    ],
  }),
  [`${RPM}/plugin_setup/.claude-plugin/plugin.json`]: JSON.stringify({ name: 'claude-code-setup', version: '1.0.1', description: 'Set up Claude Code' }),
  [`${RPM}/plugin_setup/skills/claude-automation-recommender/SKILL.md`]: '---\nname: claude-automation-recommender\ndescription: Recommend automations for a codebase\n---\n',
  // The skills-folder plugin is switched off in the user's settings.
  [`${HOME}/.claude/settings.json`]: JSON.stringify({ enabledPlugins: { 'dashboard@skills-dir': false }, env: { SECRET: SECRET_ENV } }),
  [`${NOTES}/.claude-plugin/plugin.json`]: JSON.stringify({ name: 'notes', description: 'Take notes' }),
  [`${NOTES}/skills/jot/SKILL.md`]: '---\nname: jot\ndescription: >\n  Write a quick note\n  into the inbox.\n---\nBody',
  [`${NOTES}/commands/today.md`]: '---\ndescription: Show today’s notes\n---\n',
  [`${NOTES}/.mcp.json`]: JSON.stringify({ mcpServers: { search: { command: 'node', env: { KEY: SECRET_ENV } } } }),
  [`${HOME}/.claude/plugins/cache/my-market/paneful/0.3.0/hooks/hooks.json`]: JSON.stringify({ modules: ['./register.tsx'] }),
  [`${HOME}/.claude/skills/review/SKILL.md`]: '---\nname: review\ndescription: Review a diff carefully\n---\n',
  [`${HOME}/.claude/skills/dashboard/.claude-plugin/plugin.json`]: JSON.stringify({ name: 'dashboard', version: '0.1.0', description: 'This one' }),
  [`${HOME}/.claude/skills/dashboard/hooks/hooks.json`]: JSON.stringify({ modules: ['./register.tsx'] }),
  [`${CWD}/.claude/skills/deploy/SKILL.md`]: '---\nname: deploy\ndescription: Ship the project\n---\n',
  [`${HOME}/.claude.json`]: JSON.stringify({
    oauthAccount: { emailAddress: 'someone@example.com' },
    mcpServers: { github: { command: 'npx', args: ['--token', SECRET_TOKEN], env: { GITHUB_TOKEN: SECRET_ENV } } },
    projects: { 'C:\\work\\proj': { mcpServers: { localdb: { type: 'stdio', command: 'node', env: { PW: SECRET_ENV } } } } },
  }),
  [`${CWD}/.mcp.json`]: JSON.stringify({ mcpServers: { web: { type: 'http', url: `https://api.example.com/mcp?key=${SECRET_ENV}` } } }),
}

const DIRS: Record<string, { name: string; kind: 'file' | 'dir' }[]> = {
  [`${NOTES}/skills`]: [{ name: 'jot', kind: 'dir' }],
  [`${NOTES}/commands`]: [{ name: 'today.md', kind: 'file' }],
  [`${HOME}/.claude/skills`]: [
    { name: 'review', kind: 'dir' },
    { name: 'dashboard', kind: 'dir' },
  ],
  [`${CWD}/.claude/skills`]: [{ name: 'deploy', kind: 'dir' }],
  [`${LOCAL}/Claude-Data`]: [{ name: 'claude_abc', kind: 'dir' }],
  [`${LOCAL}/Claude-Data/claude_abc/rpm`]: [{ name: 'acct0001', kind: 'dir' }],
  [`${LOCAL}/Claude-Data/claude_abc/rpm/acct0001`]: [{ name: 'org00001', kind: 'dir' }],
  [`${RPM}/plugin_setup/skills`]: [{ name: 'claude-automation-recommender', kind: 'dir' }],
  [APPCC]: [
    { name: '2.1.300', kind: 'dir' },
    { name: '2.1.345', kind: 'dir' },
    { name: '2.1.400', kind: 'dir' },
  ],
  [`${APPCC}/2.1.300`]: [{ name: 'a0', kind: 'dir' }],
  [`${APPCC}/2.1.345`]: [{ name: 'b1', kind: 'dir' }],
  [`${APPCC}/2.1.400`]: [{ name: 'c2', kind: 'dir' }],
}

const EXES = new Set([`${APPCC}/2.1.300/a0/claude.exe`, EXE, `${APPCC}/2.1.400/c2/claude.exe`])

const PANE = {
  plugin: 'dashboard',
  component: 'Pane',
  requestId: 'dashboard',
  props: {
    title: 'Dashboard',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Extract<Parameters<typeof test>[1], (...args: any[]) => any>
type On = Parameters<Body>[1]
type Overrides = { usage?: SessionUsage; onOpen?: (id: string, backgroundColor?: string) => void; brokenExe?: string; onRegister?: (name: string) => void }

/**
 * The fixture's own spelling of a path. The fixtures use Windows paths; on
 * macOS and Linux those are not absolute, so the engine puts the working
 * folder in front of them (/Users/runner/…/C:/Users/tester/…): drop it.
 */
function fixturePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^.*?(?=[A-Za-z]:\/)/, '')
}

function machine(on: On, runs: string[][], o: Overrides = {}) {
  on('env.get', (_, e) =>
    // Like a desktop session: no CLAUDE_CODE_EXECPATH, claude not on PATH.
    ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\tester' : e.name === 'LOCALAPPDATA' ? 'C:\\Users\\tester\\AppData\\Local' : undefined }),
  )
  on('fs.exists', (_, e) => {
    const at = fixturePath(e.path)
    // A file, or a folder that holds one.
    return { value: EXES.has(at) || FILES[at] !== undefined || DIRS[at] !== undefined || Object.keys(FILES).some(f => f.startsWith(`${at}/`)) }
  })
  on('session.version', () => ({ value: { version: '2.1.345', base: '2.1.345' } }))
  on('session.cwd', () => ({ value: CWD }))
  on('fs.read', (_, e) => {
    const t = FILES[fixturePath(e.path)]
    if (t === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: t }
  })
  on('fs.list', (_, e) => {
    const d = DIRS[fixturePath(e.path)]
    if (!d) throw new Error(`ENOENT ${e.path}`)
    return { value: d.map(x => ({ ...x, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('process.run', (_, e) => {
    const argv = [e.argv[0] === undefined ? '' : fixturePath(e.argv[0]), ...e.argv.slice(1)]
    runs.push(argv)
    if (argv[0] === 'claude') throw new Error("ENOENT: Command 'claude' not found")
    if (argv[0] === o.brokenExe) throw new Error('EACCES: permission denied')
    const out = argv[1] === 'plugin' ? PLUGIN_LIST : argv[1] === 'mcp' ? MCP_LIST : ''
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.list', () => ({
    value: [
      { name: 'notes:jot', description: 'Write a quick note into the inbox.', source: 'plugin', plugin: 'notes@my-market' },
      { name: 'review', description: 'Review a diff carefully', source: 'user' },
      { name: 'superpowers:brainstorming', description: 'Use before creative work', source: 'plugin', plugin: 'superpowers' },
      { name: 'claude-code-setup:claude-automation-recommender', description: 'Recommend automations for a codebase', source: 'plugin', plugin: 'claude-code-setup' },
    ],
  }))
  on('tool.list', () => ({
    value: [
      { name: 'Bash', description: 'Runs a shell command', mcp: false },
      { name: 'mcp__github__create_issue', description: 'Create an issue.\nSecond line.', mcp: true },
      { name: 'mcp__plugin_notes_search__find', description: 'Find notes', mcp: true },
      { name: 'mcp__claude_ai_Gmail__send', description: 'Send an email', mcp: true },
    ],
  }))
  on('session.usage', () => ({
    value: o.usage ?? {
      startedAt: 0,
      context: { tokens: 50_000, window: 200_000, percent: 25 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 42.5, resetsAt: '2099-01-01T10:00:00Z' },
        { kind: 'seven_day', percentUsed: 91, resetsAt: '2099-01-05T10:00:00Z' },
      ],
      cost: { usd: 1.234 },
    },
  }))
  on('ui.open', (_, e) => {
    o.onOpen?.(e.id, typeof e.backgroundColor === 'string' ? e.backgroundColor : undefined)
    return { value: { isPlaced: true } }
  })
  on('command.register', (_, e) => {
    o.onRegister?.(e.name)
    return { value: { command: e.name } }
  })
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.SessionStart', () => ({}))
}

/** Every text and picture description in the drawing. */
async function allText(ui: { findAll: (q: object) => Promise<{ text: string; props: Record<string, unknown> }[]> }): Promise<string> {
  return (await ui.findAll({}))
    .map(x => [x.text, typeof x.props.alt === 'string' ? x.props.alt : '', typeof x.props.label === 'string' ? x.props.label : ''].join(' '))
    .join('\n')
}

// ---------- pure helpers ----------
test('mcp list lines keep the name and status, never the command', async () => {
  const rows = parseMcpList(MCP_LIST, ['github', 'localdb'])
  expect(rows).toEqual([
    { name: 'github', status: 'Connected' },
    { name: 'localdb', status: 'Failed to connect' },
    { name: 'plugin:notes:search', status: 'Connected' },
  ])
  expect(JSON.stringify(rows).includes('ghp_')).toBe(false)
})

test('front matter: folded descriptions, quotes and metadata.version', async () => {
  expect(frontmatter('---\nname: "a b"\ndescription: >\n  one\n  two\nmetadata:\n  version: 1.0\n---\n')).toEqual({
    name: 'a b',
    description: 'one two',
    'metadata.version': '1.0',
  })
  expect(describeMarkdown('# Title\n\nFirst line here.\n').description).toBe('First line here.')
})

test('keys and credentials are masked; links lose credentials', async () => {
  expect(mask(`token=${SECRET_TOKEN}`).includes(SECRET_TOKEN)).toBe(false)
  expect(mask(['sk', 'ant', 'api03', 'abcdefghijklmnop'].join('-'))).toBe('•••')
  expect(cleanSource({ source: 'git', url: `https://u:${SECRET_TOKEN}@github.com/a/b.git?t=1` })).toBe('git: https://github.com/a/b.git')
  expect(oneLine('a\n  b', 80)).toBe('a b')
  // A long path is not a key.
  expect(mask('C:/Users/tester/.claude/plugins/cache/claude-mod-manager/powermods-mod-manager/0.3.1')).toBe(
    'C:/Users/tester/.claude/plugins/cache/claude-mod-manager/powermods-mod-manager/0.3.1',
  )
  expect(safeHomepage(`https://u:${SECRET_TOKEN}@example.com/x?key=1`)).toBe('https://example.com/x')
  expect(safeHomepage('javascript:alert(1)')).toBe(undefined)
  expect(safeHomepage('file:///etc/passwd')).toBe(undefined)
})

test('versions compare as numbers, and CLI output may carry a warning first', async () => {
  expect(compareVersions('1.10.0', '1.9.3')).toBe(1)
  expect(compareVersions('v2.0', '2.0.0')).toBe(0)
  expect(compareVersions('1.0.0', '1.0.1')).toBe(-1)
  expect(compareVersions('unknown', '1.0.0')).toBe(null)
  expect(parseJsonLoose('\uFEFFWarning: something\n[{"id":"a@b"}]')).toEqual([{ id: 'a@b' }])
  let threw = false
  try {
    parseJsonLoose('no json here')
  } catch {
    threw = true
  }
  expect(threw).toBe(true)
})

test('where an account plugin came from', async () => {
  expect(accountOrigin('account_uploads', 'My Uploads')).toBe('your upload to claude.ai (My Uploads)')
  expect(accountOrigin('other_catalog', 'anthropic-plugin-directory')).toBe('claude.ai plugin directory, through your account')
  expect(accountOrigin('other_catalog', 'team-tools')).toBe('catalog “team-tools”, through your claude.ai account')
  expect(accountOrigin(undefined, undefined)).toBe('your claude.ai account')
})

test('what needs a look', async () => {
  expect(attentionOf({ group: 'mcp', status: 'Failed to connect', enabled: 'yes' })).toBe('server failed to connect')
  expect(attentionOf({ group: 'mcp', status: 'Needs authentication', enabled: 'yes' })).toBe('server needs you to sign in')
  expect(attentionOf({ group: 'mcp', status: 'not checked', enabled: 'pending approval' })).toBe('server waits for your approval')
  expect(attentionOf({ group: 'mcp', status: 'Failed to connect', enabled: 'no' })).toBe(undefined)
  expect(attentionOf({ group: 'plugin', update: 'available', latest: '2.0.0', enabled: 'yes' })).toBe('update 2.0.0 available')
  expect(attentionOf({ group: 'plugin', update: 'current', enabled: 'yes' })).toBe(undefined)
})

test('reset times: future, past and missing', async () => {
  const now = Date.parse('2026-12-16T10:00:00')
  expect(resetText(new Date(now + 125 * 60_000).toISOString(), now)).toContain('in 2h 5m')
  expect(resetText(new Date(now + 3 * 86_400_000).toISOString(), now)).toContain('in 3d 0h')
  expect(resetText(new Date(now - 60_000).toISOString(), now)).toContain('next reply brings fresh numbers')
  expect(resetText(undefined, now)).toBe('reset time unknown')
  expect(resetText('not a date', now)).toBe('reset time unknown')
  expect(isStale({ kind: 'five_hour', percentUsed: 80, resetsAt: new Date(now - 1).toISOString() }, now)).toBe(true)
  expect(isStale({ kind: 'five_hour', percentUsed: 80 }, now)).toBe(false)
})

// ---------- pixel art ----------

test('pixel art: sprites are rectangles, bars fill by segment, cells encode', async () => {
  for (const mood of ['happy', 'worried', 'dizzy', 'sleepy'] as const) {
    const g = mascot(mood)
    expect(g.length).toBe(12)
    expect(g.every(r => r.length === 16)).toBe(true)
  }
  for (const g of Object.values(ICONS)) expect(g.every(r => r.length === 8) && g.length === 8).toBe(true)
  expect(moodOf([])).toBe('sleepy')
  expect(moodOf([10, undefined])).toBe('happy')
  expect(moodOf([10, 75])).toBe('worried')
  expect(moodOf([95])).toBe('dizzy')
  expect(filledSegments(0, 10)).toBe(0)
  expect(filledSegments(0.4, 10)).toBe(1) // anything used shows
  expect(filledSegments(42, 10)).toBe(4)
  expect(filledSegments(250, 10)).toBe(10)
  expect(filledSegments(Number.NaN, 10)).toBe(0)
  const bar = barGrid(50, 10, 'ok')
  expect(bar.length).toBe(7)
  expect(bar.every(r => r.length === 31)).toBe(true)
  const t = textGrid('5H 42%', 'o', 'b')
  expect(t.length).toBe(6)
  const p = plate(t, 'w', 1)
  expect(p.length).toBe(6 + 4)
  expect(p[0]![0]).toBe('.') // cut corner
  expect(p[1]![0]).toBe('o') // rim
  expect(p[1]![1]).toBe('w') // light sticker
  const svg = toSvg(bar, 3)
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg).toContain('shape-rendering="crispEdges"')
  expect(svg).toContain('width="93"')
  expect(svg.includes('<script')).toBe(false)
  const cells = toCells(mascot('happy'))
  expect(cells.columns).toBe(16)
  expect(cells.rows).toBe(6)
  // 16 × 6 cells, three 4-byte words each, base64.
  expect(cells.cells.length).toBe(Math.ceil((16 * 6 * 12) / 3) * 4)
})

// ---------- the pane ----------

for (const surface of ['desktop', 'terminal'] as const) {
  test(`the pane on ${surface}: limits, installed list, updates, expand, no secrets`, async ($, on) => {
    const runs: string[][] = []
    machine(on, runs)
    await $.session.start({ cwd: CWD, surface, isInteractive: true })

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // Limits tab first.
    const limits = await allText(ui)
    expect(limits).toContain('5-hour limit')
    expect(limits).toContain('43% used')
    expect(limits).toContain('Weekly limit')
    expect(limits).toContain('91% used')
    expect(limits).toContain('25% full')
    expect(limits).toContain('50k of 200k tokens')
    expect(limits).toContain('$1.23')
    expect(limits).toContain('not your bill')
    expect(limits).toContain('Almost out!') // 91% weekly: the mascot is dizzy
    if (surface === 'desktop') expect(limits).toContain('the mascot looks dizzy') // the SVG's description

    // It ran the real CLI commands, through the running version's copy.
    expect(runs).toContainEqual([EXE, 'plugin', 'list', '--json'])
    expect(runs).toContainEqual([EXE, 'mcp', 'list'])
    expect(runs.some(r => r[0] === 'claude')).toBe(false)

    await ui.press({ key: 'tab:installed' })
    const installed = await allText(ui)
    expect(installed).toContain('notes@my-market')
    expect(installed).toContain('v1.2.0')
    expect(installed).toContain('→ 1.10.0') // the catalog has a newer version
    expect(installed).toContain('▲ 1 update')
    expect(installed).toContain('Needs a look')
    expect(installed).toContain('update 1.10.0 available')
    expect(installed).toContain('server failed to connect') // localdb
    expect(installed).toContain('Spinner verbs (cc-plugin-verbs@builtin)')
    expect(installed).toContain('v unknown')
    expect(installed).toContain('paneful@my-market')
    expect(installed).toContain('disabled')
    expect(installed).toContain('dashboard@skills-dir')
    expect(installed).toContain('review')
    expect(installed).toContain('deploy')
    expect(installed).toContain('github')
    expect(installed).toContain('Failed to connect')
    expect(installed).toContain('superpowers')

    // The claude.ai account's plugins, with the versions their own files state.
    expect(installed).toContain('ACCOUNT PLUGINS')
    expect(installed).toContain('claude-code-setup')
    expect(installed).toContain('v1.0.1 · account')
    expect(installed).toContain('my-report')
    expect(installed).toContain('2 account plugins')
    expect(installed).toContain('1 other from the app') // superpowers alone: claude-code-setup is not counted twice
    expect(installed.includes('evil')).toBe(false) // an id that is not a plain folder name is skipped

    // The app's own MCP servers wait in a folded group.
    expect(installed).toContain('APP TOOLS AND CONNECTORS')
    expect(installed.includes('claude_ai_Gmail (MCP)')).toBe(false)
    await ui.press({ key: 'group:connector' })
    expect(await allText(ui)).toContain('claude_ai_Gmail (MCP)')

    await ui.press({ key: 'entry:account:plugin_setup' })
    const setup = await allText(ui)
    expect(setup).toContain('claude.ai plugin directory, through your account')
    expect(setup).toContain('Recommend automations for a codebase')
    expect(setup).toContain('2026-12-06')
    await ui.press({ key: 'entry:account:plugin_upload' })
    const upload = await allText(ui)
    expect(upload).toContain('your upload to claude.ai (My Uploads)')
    expect(upload).toContain('A skill the app turned into a plugin.')

    // Expanding a plugin lists its skills, commands, server and tools, and its facts.
    await ui.press({ key: 'entry:plugin:notes@my-market:user' })
    const open = await allText(ui)
    expect(open).toContain('Write a quick note into the inbox.')
    expect(open).toContain('today')
    expect(open).toContain('Show today’s notes')
    expect(open).toContain('Find notes')
    expect(open).toContain('github.com/acme/market.git')
    expect(open).toContain('1.2.0 → 1.10.0')
    expect(open).toContain('catalog from 2026-12-01')
    expect(open).toContain('2026-11-02')
    expect(open).toContain('https://notes.example.com/home')
    expect(open).toContain('~/.claude/plugins/cache/my-market/notes/1.2.0')

    // The skills-folder plugin is off in settings.json.
    await ui.press({ key: 'entry:skills-dir:user:dashboard' })
    expect(/Enabled\s*disabled/.test(await allText(ui))).toBe(true)

    // The .mcp.json server is waiting for approval.
    await ui.press({ key: 'entry:mcp:project:web' })
    expect(await allText(ui)).toContain('pending approval')

    // Expanding an MCP server lists its tools with one line each.
    await ui.press({ key: 'entry:mcp:user:github' })
    const gh = await allText(ui)
    expect(gh).toContain('create_issue')
    expect(gh).toContain('Create an issue. Second line.')

    // Nothing secret anywhere in the drawing.
    for (const text of [limits, installed, open, gh]) {
      expect(text.includes(SECRET_TOKEN)).toBe(false)
      expect(text.includes(SECRET_ENV)).toBe(false)
      expect(text.includes('someone@example.com')).toBe(false)
      expect(text.includes('--token')).toBe(false)
      expect(text.includes('key=')).toBe(false)
    }
    await ui.unmount()
  })
}

test('the filter narrows the list; groups fold', async ($, on) => {
  machine(on, [])
  await $.session.start({ cwd: CWD, surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'tab:installed' })

  await ui.input({ key: 'filter', text: 'inbox', kind: 'change' })
  const filtered = await allText(ui)
  expect(filtered).toContain('notes@my-market') // its skill's description matches
  expect(filtered.includes('paneful@my-market')).toBe(false)
  expect(filtered).toContain('nothing matches')

  await ui.press({ key: 'clear-filter' })
  expect(await allText(ui)).toContain('paneful@my-market')

  await ui.press({ key: 'group:plugin' })
  const folded = await allText(ui)
  expect(folded.includes('Spinner verbs')).toBe(false)
  expect(folded).toContain('▸ PLUGINS')
  await ui.unmount()
})

test('the pane paints its own pink ground, and every text has its own color', async ($, on) => {
  const grounds: (string | undefined)[] = []
  machine(on, [], { onOpen: (_, bg) => grounds.push(bg) })
  await $.session.start({ cwd: CWD, surface: 'desktop', isInteractive: true })
  expect(grounds.length > 0).toBe(true)
  expect(grounds.every(g => g === INK.bg)).toBe(true)

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })
    for (const t of ['tab:limits', 'tab:installed']) {
      await ui.press({ key: t })
      // Theme colors are made for the theme's own ground: none may be left to it.
      const loose = (await ui.findAll({ type: 'Text' })).filter(x => typeof x.props.color !== 'string')
      expect(loose.map(x => x.text)).toEqual([])
    }
    await ui.unmount()
  }
})

test('a copy of claude that will not start is skipped for the next one', async ($, on) => {
  const runs: string[][] = []
  // The running version's copy is broken: the next one must answer.
  machine(on, runs, { brokenExe: EXE })
  await $.session.start({ cwd: CWD, surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await ui.press({ key: 'tab:installed' })
  const text = await allText(ui)
  expect(text).toContain('notes@my-market')
  expect(runs.some(r => r[0]?.endsWith('/2.1.400/c2/claude.exe') && r[1] === 'plugin')).toBe(true)
  expect(text.includes('“claude plugin list” failed')).toBe(false)
  await ui.unmount()
})

test('limits show "unknown" before the first reply, and the mascot sleeps', async ($, on) => {
  machine(on, [], { usage: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } })
  await $.session.start({ cwd: CWD, surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  const text = await allText(ui)
  expect(text).toContain('unknown until Claude’s first reply in this session')
  expect(text).toContain('fill unknown until the first reply')
  expect(text).toContain('Zzz')
  expect(text.includes('Session cost')).toBe(false)
  await ui.unmount()
})

test('a limit whose reset time has passed is shown as old, not as current', async ($, on) => {
  machine(on, [], {
    usage: {
      startedAt: 0,
      context: { window: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 97, resetsAt: '2001-01-01T10:00:00Z' }],
    },
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'refresh' })
  const text = await allText(ui)
  expect(text).toContain('next reply brings fresh numbers')
  expect(text.includes('Almost out!')).toBe(false) // an old 97% does not alarm the mascot
  await ui.unmount()
})

test('/pixel-dashboard is registered and opens the pane; startup and /clear open it too', async ($, on) => {
  const opened: string[] = []
  const closed: string[] = []
  const registered: string[] = []
  machine(on, [], { onOpen: id => opened.push(id), onRegister: name => registered.push(name) })
  on('ui.close', (_, e) => {
    closed.push(e.id)
    return { value: undefined }
  })
  await $.session.start({ cwd: CWD, surface: 'desktop', isInteractive: true })
  expect(opened).toContain('dashboard')
  // Only /pixel-dashboard, never the name Claude Code keeps for itself.
  expect(registered).toEqual(['pixel-dashboard'])

  opened.length = 0
  await $.classic.SessionStart({ source: 'clear' })
  expect(opened).toContain('dashboard')

  const run = (command: string, args: string) =>
    $.command.run({
      command,
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 120 },
    } as Parameters<typeof $.command.run>[0])

  opened.length = 0
  const r = await run('pixel-dashboard', 'installed')
  expect(opened).toContain('dashboard')
  expect(JSON.stringify(r)).toContain('Dashboard opened.')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await allText(ui)).toContain('PLUGINS') // it opened on the Installed tab
  await ui.unmount()

  opened.length = 0
  await run('pixel-dashboard', '')
  expect(opened).toContain('dashboard')

  const c = await run('pixel-dashboard', 'close')
  expect(closed).toContain('dashboard')
  expect(JSON.stringify(c)).toContain('Dashboard closed.')
})
