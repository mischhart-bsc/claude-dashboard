# Pixel Dashboard for Claude Code

A cute, **read-only** pixel-art sidebar for [Claude Code](https://claude.com/claude-code). It opens at the start of every session and shows two tabs:

- **Limits**: your 5-hour and weekly plan usage with reset times, how full the context window is, and Claude Code's estimate of the session cost. A small pixel mascot shows the mood: comfy, getting full, or almost out.
- **Installed**: everything on your machine, including plugins, mods, skills, slash commands and MCP servers. It also lists the plugins you added to your claude.ai account in the desktop app. Each shows its version, scope (user, project, local or account), whether it is enabled, and where it came from. Click an entry to see its commands, skills and tools, each with a one-line description.

![Pixel Dashboard preview: the Limits tab on the left, the Installed tab on the right](docs/preview.png)

<sub>Preview drawn from the mod's own pixel-art code (`scripts/preview.mjs`) with sample data.</sub>

## Install

You need Claude Code in the terminal, the desktop app (Code tab) or the VS Code extension, in a version that runs mods. It was built and tested with Claude Code 2.1.345.

**At the Claude Code prompt** (terminal):

```
/plugin install dashboard --marketplace mischhart-bsc/claude-dashboard
```

Answer `y` to add the marketplace, then pick the **user** scope so the dashboard opens in every project.

**From a shell**, the same in two steps:

```sh
claude plugin marketplace add mischhart-bsc/claude-dashboard
claude plugin install dashboard@claude-dashboard --scope user
```

**In the Claude desktop app**, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, then **Add marketplace**. Enter `mischhart-bsc/claude-dashboard` and add the **dashboard** plugin. A plugin installed at user scope from a terminal also loads in the desktop app.

Start a new session (or run `/reload-plugins`). The sidebar opens by itself.

> **Windows and the desktop app:** the desktop app keeps its own copy of `claude` and doesn't put it on `PATH`. You don't need to do anything: the dashboard finds that copy by itself. To run the shell commands above, either install the CLI (`npm install -g @anthropic-ai/claude-code`) or use the desktop app's **Plugins** menu.

## Use

| You do | It does |
| --- | --- |
| start, resume or `/clear` a session | the sidebar opens (on the right where the app has room) |
| `/pixel-dashboard` | opens it again after you closed it, and refreshes |
| `/pixel-dashboard limits` or `/pixel-dashboard installed` | opens it on that tab |
| `/pixel-dashboard close` | closes it |
| `1` / `2` while the pane has focus | switches to the Limits or Installed tab |
| `r` or **↻ Refresh** | reads everything again |
| click an entry | shows its details: version, scope, folder, catalog status, homepage, and its commands, skills and tools |
| type in **Filter** | narrows the list by name, description, skill or tool name |
| click a group title | folds or unfolds the group |

The command is `/pixel-dashboard`: `/dashboard` itself is a name Claude Code keeps for its own use.

Row glyphs: `●` enabled, `○` disabled, `▲` update in the marketplace catalog, `!` needs a look (a server that failed or waits for approval), `◌` not known.

The list has these groups:

| Group | What is in it |
| --- | --- |
| Plugins, Mods | what `claude plugin list` reports, in every scope |
| Account plugins | plugins you added to your claude.ai account (from the plugin directory or uploaded), which the desktop app downloads into its own folder |
| Skills | personal and project skills and slash commands |
| MCP servers | servers from `~/.claude.json` and the project's `.mcp.json` |
| Other plugins from the app | plugins this session has that no file on disk explains |
| App tools and connectors | MCP servers the desktop app or claude.ai adds. Folded at first; a filter still finds what is inside |

The **Needs a look** box at the top of the Installed tab collects what may want your attention: MCP servers that failed to connect, need you to sign in or wait for approval, plugins with a newer version in their marketplace catalog, and plugins no longer listed in it.

## What it reads, and what it never does

The dashboard **only reads**. It writes no file, changes no setting, installs or updates nothing, and has no tool the model can call.

It reads:

- `claude plugin list --json` and `claude mcp list`, run in the session's folder
- `~/.claude/plugins/known_marketplaces.json`, `installed_plugins.json`, and each marketplace's local `marketplace.json` catalog (for "update available")
- `~/.claude/skills`, `~/.claude/commands`, and the project's `.claude/skills` and `.claude/commands`
- the names and types of MCP servers in `~/.claude.json` and the project's `.mcp.json`
- `enabledPlugins` from `~/.claude/settings.json` and the project's `.claude/settings.json` and `settings.local.json`
- in the desktop app's data folder (on Windows `%LOCALAPPDATA%\Claude-Data\…\rpm\…`), the `manifest.json` of your claude.ai account's plugins and each plugin's `.claude-plugin/plugin.json`, skills, commands and agents
- the session's own usage numbers, commands and tools, which Claude Code gives every mod

It never shows API keys, tokens or environment values. It never reads an MCP server's command, arguments, environment, headers or URL from a config file. From `claude mcp list` it keeps only the server name and the status, never the command or URL in the middle of the line. It strips credentials and query strings from every link it shows, and masks anything shaped like a key.

Where no source states a version, it shows `unknown` rather than guessing.

`claude mcp list` checks each server's health, so it may start your local MCP servers briefly, as running the command yourself does. The dashboard makes no network requests of its own. The "update available" check compares against the marketplace catalog already on your disk, as of its last refresh (`claude plugin marketplace update` refreshes it).

## Limits of what it can show

- **The 5-hour and weekly limits** appear only after Claude's first reply in a session, and only on a Claude subscription (Pro or Max). Until then they read `unknown`. If a reset time passes, the bar turns grey until the next reply brings fresh numbers.
- **Which side the sidebar docks on** is up to Claude Code. In the desktop app and a wide terminal it docks beside the chat. In a narrow terminal it sits above the prompt.
- **Plugins from your claude.ai account** are not in `claude plugin list`. The dashboard finds them in the desktop app's data folder, which it knows on Windows. Elsewhere, and for any plugin the session has that no file explains, they appear under **Other plugins from the app**, known only by their commands and tools, with version `unknown`.
- **MCP tools** are listed only for servers that are connected in the current session.
- **In the terminal**, the pixel art is drawn with half-block characters. Terminals without true color show approximate colors.

## Turn it off

Disable it, which keeps it installed:

```sh
claude plugin disable dashboard@claude-dashboard
```

Turn it back on with `claude plugin enable dashboard@claude-dashboard`. Remove it completely with:

```sh
claude plugin uninstall dashboard@claude-dashboard
```

In the desktop app, the same switches are under **+**, then **Plugins**. Changes apply from the next session, or after `/reload-plugins`.

## Development

```sh
claude plugin validate .     # what the mod hooks, calls and reads
claude plugin test .         # the tests in tests/
node scripts/preview.mjs     # regenerate docs/preview.html and docs/icon.html (Node 23.6+)
```

To try a change without installing it, start Claude Code with `claude --plugin-dir .`.

Layout:

```
.claude-plugin/plugin.json        the plugin manifest
.claude-plugin/marketplace.json   makes this repository its own marketplace
.claude-plugin/icon.png           the plugin icon
hooks/hooks.json                  names the hooks module
hooks/register.tsx                the pane, the /pixel-dashboard command, the session hooks
hooks/collect.ts                  reads what is installed (read-only)
hooks/pixel.ts                    palette, sprites, pixel font, SVG and terminal drawing
types/index.d.ts                  the shape of the pane's state
tests/dashboard.test.tsx          tests on a fake machine, desktop and terminal
scripts/preview.mjs               draws the README preview and the icon
```

## Credits

Ideas came from two MIT-licensed mods: [claude-usage-pane](https://github.com/ktsachor-hash/claude-usage-pane) by ktsachor-hash (the cost estimate and reset-day format) and [claude-mod-manager](https://github.com/netgfx/claude-mod-manager) by netgfx (the catalog version check, status glyphs, the filter and the claude launcher fallbacks). The dashboard keeps all of it read-only.

## License

[MIT](LICENSE)
