export type DashboardTab = 'limits' | 'installed'

export type DashboardItem = {
  /** skill, command, agent, tool or mcp (a server a plugin ships). */
  kind: string
  name: string
  /** One line; empty when the source has none. */
  description: string
}

export type DashboardEntry = {
  id: string
  /**
   * plugin and mod: from `claude plugin list`; account: the claude.ai account's
   * plugins the desktop app keeps; app: plugins only the session knows;
   * connector: MCP servers the app or claude.ai adds.
   */
  group: 'plugin' | 'mod' | 'account' | 'skill' | 'mcp' | 'app' | 'connector'
  name: string
  /** "unknown" when no source states it. */
  version: string
  scope: string
  /** "yes", "no", "pending approval" or "unknown". */
  enabled: string
  /** A connection state, for an MCP server. */
  status?: string
  origin: string
  description: string
  items: DashboardItem[]
  itemsNote?: string
  /** The folder or file, with ~ for the home folder. */
  path?: string
  /** The day it was installed or last updated, YYYY-MM-DD. */
  installed?: string
  /** An http(s) link without credentials. */
  homepage?: string
  /** What its marketplace's local catalog says; absent outside marketplaces. */
  update?: 'available' | 'current' | 'unknown' | 'gone'
  /** The newest version the catalog names, or "unknown". */
  latest?: string
  updateNote?: string
  /** Why it needs a look, when it does. */
  attention?: string
}

export type DashboardSnapshot = {
  /** Milliseconds since the epoch; 0 before the first collection. */
  at: number
  entries: DashboardEntry[]
  notes: string[]
  /** The claude program the lists came from, with ~ for home; empty when none started. */
  cli?: string
}

export type DashboardLimit = { kind: string; percentUsed: number; resetsAt?: string }

export type DashboardUsage = {
  at: number
  limits: DashboardLimit[]
  contextPercent?: number
  contextTokens?: number
  contextWindow?: number
  /** Claude Code's own estimate for this session, not a bill. */
  costUsd?: number
  /** Some of the session's models had no known price. */
  costIsPartial?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    dashboard: {
      tab: DashboardTab
      expanded: string[]
      collapsed: string[]
      filter: string
      busy: boolean
      snapshot: Shaped<DashboardSnapshot>
      usage: Shaped<DashboardUsage>
    }
  }
}
