// Renders docs/preview.html and docs/icon.html from the mod's own pixel-art
// code (hooks/pixel.ts) with sample data, for the README's preview image and
// the plugin icon. Needs Node 23.6 or newer (it imports a .ts file).
//
//   node scripts/preview.mjs
//
// Then turn the HTML into PNGs with any Chromium browser, for example:
//   msedge --headless --screenshot=docs/preview.png --window-size=980,1060 docs/preview.html
//   msedge --headless --screenshot=.claude-plugin/icon.png --window-size=512,512 docs/icon.html

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const px = await import(new URL('../hooks/pixel.ts', import.meta.url).href)

const svg = (grid, scale = 3) => px.toSvg(grid, scale)
const icon = name => svg(px.ICONS[name], 2)
const SHADOW = { ok: 'g', warn: 'y', danger: 'r', info: 's', idle: 'T' }

const meter = (iconName, label, percent, caption, level, unit = 'used') => `
  <div class="card">
    <div class="top">
      <div class="label">${icon(iconName)}<b>${label}</b></div>
      ${svg(px.plate(px.textGrid(`${percent}%`, 'o', SHADOW[level]), 'w', 1), 3)}
    </div>
    ${svg(px.barGrid(percent, 24, level), 3)}
    <div class="dim">${caption}</div>
  </div>`

const header = (mood, line, active) => `
  <div class="hero">
    <div class="banner">${svg(px.row([px.mascot(mood), px.plate(px.textGrid('DASHBOARD', 'o', 'b'))], 3), 3)}</div>
    <div class="mood ${mood}">♥ ${line}</div>
  </div>
  <div class="tabs">
    <span class="btn ${active === 'limits' ? 'primary' : ''}">♥ Limits</span>
    <span class="btn ${active === 'installed' ? 'primary' : ''}">★ Installed</span>
    <span class="btn">↻ Refresh</span>
  </div>
  <div class="dim">Updated just now · read-only</div>`

const limits = `
  <div class="pane">
    <div class="title">Dashboard</div>
    ${header('happy', 'All comfy! Plenty of room left.', 'limits')}
    <div class="gap"></div>
    ${meter('hourglass', '5-hour limit', 43, 'resets today 14:00 · in 2h 5m', 'ok')}
    ${meter('calendar', 'Weekly limit', 38, 'resets Mon 22.12. 09:00 · in 5d 20h', 'ok')}
    ${meter('jar', 'Context', 25, '50k of 200k tokens', 'info', 'full')}
    <div class="card">
      <div class="top">
        <div class="label">${icon('coin')}<b>Session cost</b></div>
        ${svg(px.plate(px.textGrid('$1.23', 'o', 'y'), 'w', 1), 3)}
      </div>
      <div class="dim">Claude Code’s own estimate, not your bill.</div>
    </div>
    <div class="dim">Limits come from the last reply, read just now.</div>
  </div>`

const row = (glyph, cls, name, facts, open = false) =>
  `<div class="row"><span class="${cls}">${glyph}</span> ${open ? '▾' : '▸'} ${name} <span class="dim">${facts}</span></div>`

const group = (iconName, title, count, rows, folded = false) => `
  <div class="group">
    <div class="ghead">${icon(iconName)}<b>${folded ? '▸' : '▾'} ${title}</b> <span class="dim">(${count})</span></div>
    ${folded ? '' : rows.join('')}
  </div>`

const installed = `
  <div class="pane">
    <div class="title">Dashboard</div>
    ${header('happy', 'All comfy! Plenty of room left.', 'installed')}
    <div class="gap"></div>
    <div>3 plugins · 1 mods · 3 account plugins · 2 skills · 2 MCP · 22 app connectors <span class="warn">· ▲ 1 update</span></div>
    <div class="card">
      <div class="label">${icon('alert')}<b class="warn">Needs a look (2)</b></div>
      <div>· notes@acme-tools <span class="dim">— update 1.4.0 available</span></div>
      <div>· postgres <span class="dim">— server failed to connect</span></div>
    </div>
    <div class="tools"><span class="input">Filter&nbsp;&nbsp;<span class="dim">name, skill, tool…</span></span><span class="dim">▾ open all ▸ close all</span></div>
    ${group('cartridge', 'PLUGINS', 3, [
      row('▲', 'warn', 'notes@acme-tools', 'v1.2.0 · user · → 1.4.0', true) +
        `<div class="details">
          <div>Take quick notes from any session</div>
          <div><span class="k">Version</span><span class="warn">1.2.0 → 1.4.0</span></div>
          <div><span class="k">Scope</span>user</div>
          <div><span class="k">From</span>marketplace “acme-tools” (github:acme/tools)</div>
          <div><span class="k">Installed</span>2026-11-02</div>
          <div class="kind">skills (1)</div>
          <div>· jot <span class="dim">— Write a quick note into the inbox</span></div>
          <div class="kind">tools (1)</div>
          <div>· search <span class="dim">— Find notes by text</span></div>
        </div>`,
      row('●', 'ok', 'github@claude-plugins', 'v2.0.1 · user'),
      row('○', 'off', 'linter@acme-tools', 'v0.9.0 · project · disabled'),
    ])}
    ${group('star', 'MODS', 1, [row('●', 'ok', 'dashboard@claude-dashboard', 'v1.2.1 · user')])}
    ${group('cloud', 'ACCOUNT PLUGINS', 3, [
      row('●', 'ok', 'claude-code-setup', 'v1.0.1 · account'),
      row('●', 'ok', 'superpowers', 'v7.1.0 · account'),
      row('●', 'ok', 'my-report', 'v unknown · account'),
    ])}
    ${group('book', 'SKILLS', 2, [row('●', 'ok', 'review', 'v unknown · user'), row('●', 'ok', 'deploy', 'v unknown · project')])}
    ${group('server', 'MCP SERVERS', 2, [row('!', 'bad', 'postgres', 'v unknown · project · Failed to connect'), row('●', 'ok', 'github', 'v unknown · user · Connected')])}
    ${group('server', 'APP TOOLS AND CONNECTORS', 22, [], true)}
  </div>`

const css = `
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px; background: #1c1520; font: 13px/1.45 ui-monospace, "Cascadia Mono", Consolas, monospace; color: ${px.INK.text}; }
  h1 { margin: 0 0 4px; font-size: 15px; color: ${px.INK.accent}; letter-spacing: .5px; }
  .sub { color: ${px.INK.dim}; margin-bottom: 18px; }
  .panes { display: flex; gap: 24px; align-items: flex-start; }
  .pane { width: 470px; background: ${px.INK.bg}; border: 1px solid ${px.INK.card}; border-radius: 10px; padding: 22px 26px 26px; }
  .title { color: ${px.INK.dim}; font-size: 12px; margin-bottom: 10px; }
  svg { display: block; image-rendering: pixelated; }
  .banner { margin-bottom: 8px; }
  .hero { background: ${px.INK.blush}; border: 3px solid ${px.INK.border}; padding: 10px 14px; margin-bottom: 10px; }
  .mood { font-weight: bold; } .mood.happy { color: #1e7d55; } .mood.worried { color: #9a6400; } .mood.dizzy { color: #b8324f; }
  .tabs { display: flex; gap: 8px; margin: 10px 0 6px; }
  .btn { border: 2px solid ${px.INK.card}; padding: 2px 10px; border-radius: 4px; color: ${px.INK.text}; }
  .btn.primary { background: ${px.INK.accent}; border-color: ${px.INK.accent}; color: #3d1f3c; font-weight: bold; }
  .dim { color: ${px.INK.dim}; }
  .gap { height: 10px; }
  .card { border: 3px solid ${px.INK.border}; background: ${px.INK.card}; padding: 8px 10px; margin-bottom: 10px; }
  .card .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
  .label, .ghead { display: flex; align-items: center; gap: 8px; }
  .warn { color: ${px.INK.warn}; } .ok { color: ${px.INK.ok}; } .bad { color: ${px.INK.bad}; } .off { color: ${px.INK.off}; }
  .tools { display: flex; gap: 14px; align-items: center; margin: 10px 0; }
  .tools .dim { color: ${px.INK.accent}; }
  .input { border: 2px solid ${px.INK.card}; padding: 2px 8px; border-radius: 4px; min-width: 210px; }
  .group { margin-bottom: 10px; }
  .row { padding-left: 2px; }
  .details { padding: 2px 0 6px 22px; }
  .details .k { display: inline-block; width: 86px; color: ${px.INK.dim}; }
  .kind { color: ${px.INK.info}; font-weight: bold; margin-top: 4px; }
`

const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Pixel Dashboard preview</title><style>${css}</style></head>
<body>
  <h1>Pixel Dashboard for Claude Code</h1>
  <div class="sub">Preview drawn from the mod's own pixel-art code with sample data · left: Limits · right: Installed</div>
  <div class="panes">${limits}${installed}</div>
</body></html>`

const iconPage = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; width: 512px; height: 512px; overflow: hidden; background: #fde7f0; }
  .wrap { width: 512px; height: 512px; display: flex; align-items: center; justify-content: center; }
  svg { image-rendering: pixelated; }
</style></head><body><div class="wrap">${svg(px.mascot('happy'), 26)}</div></body></html>`

mkdirSync(join(root, 'docs'), { recursive: true })
writeFileSync(join(root, 'docs', 'preview.html'), page)
writeFileSync(join(root, 'docs', 'icon.html'), iconPage)
console.log('wrote docs/preview.html and docs/icon.html')
