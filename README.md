<p align="center">
  <picture>
    <source srcset="assets/logo-dark.svg" media="(prefers-color-scheme: dark)">
    <source srcset="assets/logo-light.svg" media="(prefers-color-scheme: light)">
    <img src="assets/logo-light.svg" alt="agents logo v1">
  </picture>
</p>
<p align="center">Keep every OpenCode agent in sight.</p>
<p align="center">
  <a href="https://github.com/BlackMix/opencode-agents-monitor-sidebar-v3/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" /></a>
</p>
<p align="center">
  English | <a href="README.zh-CN.md">中文</a> | <a href="README.pt-BR.md">Português (Brasil)</a>
</p>

---

An [OpenCode](https://opencode.ai) TUI plugin that brings live agent progress straight into the session sidebar. See the session's primary agent alongside every sub-agent, which ones are still working, what each one is doing, and the elapsed time, context, and cost for each, all without leaving your main session.

Expand an agent for its model, current tool, and cost. When you need the full story, open the child session directly from the sidebar.

<p align="center">
  <img src="assets/opencode-agents-monitor.png" alt="Agents sidebar tracking an OpenCode primary agent and its sub-agents">
</p>
<p align="center"><sub>Primary agent and live sub-agent progress</sub></p>

<p align="center">
  <img src="assets/opencode-agents-monitor-2.png" alt="Agents sidebar showing a sub-agent with done work">
</p>
<p align="center"><sub>Sub-agent done work</sub></p>

### Why use it?

Once a session fans out across several tasks, it becomes hard to tell what is still moving and what has already finished. The widget keeps that picture visible: active work updates in real time, the last completed run of each sub-agent stays listed with a dimmed marker, older runs move into an opt-in history section, and earlier child sessions reappear when the TUI starts.

### What you get ->

- **Primary agent included:** the session's main agent always appears above its sub-agents, marked `primary`
- **Every sub-agent, at any depth:** nested sub-agents are listed too, indented under their parent
- **Live progress at a glance:** distinguish `thinking`, `tool`, `retry`, `done`, and `idle` states as they change
- **The current tool, while it runs:** see a concise call such as `bash npm test` before it finishes
- **Useful numbers, not noise:** context, elapsed time, model, and cost for each agent
- **Idle agents stay visible:** when a sub-agent finishes it remains in the list with a dimmed `-` marker, so you always know what is idle instead of watching rows disappear
- **A tidy long-running session:** only the latest run of each sub-agent stays in the main list; older runs hide behind an opt-in `history` checkbox and are paginated when opened
- **Reviewer verdicts at a glance:** when a sub-agent ends with `REVIEW_STATUS:` and a single verdict, the sidebar shows a colored `review:` line (`approved`, `rejected`, or `blocked`); an approval also shows the `NEXT_SLICE` as a blue `next:` line
- **Rejection details on demand:** when a review is `rejected`, a `[reason]` button opens a scrollable dialog with `FINDINGS`, `REQUIRED_FIXES`, `DEVELOPER_INSTRUCTIONS`, and `NEXT_SLICE`; close it with `[x]` or `esc`
- **Details on demand:** keep rows compact, expand the ones you care about, or use `[view]` to open the full child session; press `up` to return
- **History after a restart:** context and elapsed time for earlier agents are restored lazily from the API

### Compatibility

This fork targets the OpenCode v2 TUI plugin API (`@opencode/plugin@2`, `Plugin.define`) and OpenCode `2.0.0+`. It is tested with OpenCode `2.2.5`.

### Installation

#### From this repository

```bash
git clone https://github.com/BlackMix/opencode-agents-monitor-sidebar-v3.git
cd opencode-agents-monitor-sidebar-v3
bun install
bun run build
```

Point the global `~/.config/opencode/cli.json` at the checkout. In OpenCode v2, TUI plugins are configured only there; `tui.json` is no longer read.

```json
{
  "plugins": ["/absolute/path/to/opencode-agents-monitor-sidebar-v3"]
}
```

Reload the TUI (`/reload`). The widget appears in the session sidebar; press `ctrl+x`, then `b` if the sidebar is hidden.

### Bundled agents

The package ships two agent definitions in `agents/`:

- `developer.md` — primary agent that plans, implements, tests, and coordinates the reviewer
- `reviewer.md` — read-only subagent that reviews plans, audits implementations, and selects the next slice

They are copied into `~/.config/opencode/agents/` by the npm `postinstall` hook and, for local-path installs, the first time the plugin starts. Existing files are never overwritten, so local edits survive plugin updates. To refresh them explicitly:

```bash
node script/install-agents.mjs --force
```

Agents defined in a project's `.opencode/agents/` still take precedence over these global copies.

### Custom agent icons and colors

Every agent can have its own icon and color in its Markdown YAML frontmatter. This works for primary agents and subagents, for global definitions, and for project-local definitions. Matching uses the **full agent id** (for example `team/reviewer`), not a truncated display name, and agents are not limited to 8 entries.

```markdown
---
name: reviewer
mode: subagent
color: "#ff6b6b"
icon: "U+F00C" # any Nerd Fonts glyph, Unicode scalar, or emoji
---

You review changes...
```

You can also put the icon in a YAML comment, read from the raw frontmatter because conventional YAML parsers drop comments:

```markdown
---
name: reviewer
color: "#ff6b6b"
# icon: "U+1F680"
---
```

A real `icon:` key wins over `# icon:`. `color` uses native OpenCode hex color syntax (`#RRGGBB`, e.g. `#ff6b6b`; `#RGB` such as `#f6b` is accepted and normalized). `icon` accepts a literal Unicode/emoji string, a Nerd Fonts glyph, `U+XXXX`, `U+XXXXXX`, `\uXXXX`, `\u{XXXXXX}`, or `\UXXXXXXXX`. `U+XXXX` is converted with `String.fromCodePoint`. Invalid colors and invalid Unicode values fall back to the default color/icon instead of breaking rendering.

Defaults: icon `•`, and the plugin's existing theme-derived name color. The custom color applies to **both the icon and the agent name**; the activity indicator (`-`, `.`, `o`, `O`, `!`) keeps its independent state color.

Directories scanned recursively, including nested subdirectories:

- Global: `~/.config/opencode/agents/` (or `$XDG_CONFIG_HOME/opencode/agents/`)
- Project-local: `<project>/.opencode/agents/`

Project-local agent definitions override global definitions with the same full id. Subdirectories become part of the id, e.g. `.opencode/agents/team/reviewer.md` -> `team/reviewer`. A project-local definition is used as-is; an unset `icon`/`color` falls back to defaults, not to the global file. No synchronous disk read happens per render: identities are cached in memory and re-scanned asynchronously when agent files change.

Visual demo:

```text
Agents
Primary
  o [my-primary-agent] think 12k 00:08
Sub Agents
  \ue000 [team/reviewer] done 8k 00:03    custom icon + name color; state stays green
  • [team/architect] idle - -             default icon + name color; state stays muted
```

#### Nerd Fonts

Custom Nerd Fonts icons require a terminal whose font includes Nerd Fonts patches. Install a patched font such as **JetBrainsMono Nerd Font** and select it in your terminal:

- **macOS:** `brew install --cask font-jetbrains-mono-nerd-font`
- **Debian/Ubuntu:** `sudo apt install fonts-jetbrains-mono-nerd-font`
- **Windows / any platform:** download `JetBrainsMono.zip` from <https://www.nerdfonts.com/font-downloads>, install the font, then choose `JetBrainsMono NF` / `JetBrainsMono Nerd Font` in your terminal.
- Font browser: <https://www.nerdfonts.com/cheat-sheet>

```markdown
---
name: reviewer
color: "#ff6b6b"
icon: "\uE000"      # Nerd Fonts glyph
# icon: "U+E000"   # same idea via U+XXXX
---
```

If your terminal does **not** have Nerd Fonts, disable Nerd Fonts and choose a safe fallback. Unicode/emoji icons still render; only Nerd Fonts private-use glyphs are replaced.

```bash
OPENCODE_AGENTS_MONITOR_NERD_FONTS=false opencode
OPENCODE_AGENTS_MONITOR_NERD_FONTS_FALLBACK='*' opencode
```

The fallback option can also be passed to the plugin as `nerdFonts: false` and `nerdFontsFallback: "*"` when your TUI plugin host forwards plugin options. Defaults: Nerd Fonts enabled, fallback `*`.

#### From npm

Once the package is published:

```bash
opencode plugin add opencode-agents-monitor-sidebar-v3
```

### Usage

| Action | Result |
| --- | --- |
| Click the `Agents` header | Collapse or expand the entire widget (persists) |
| Click an agent row | Show or hide its model, current tool, and cost |
| Click `[view]` | Open the agent's complete child session |
| Click `[ ] history (n)` | Show or hide completed agents (persists) |
| Click `[<]` / `[>]` | Move through history pages |

Status markers breathe while an agent is active; `!` means retrying, and `-` means idle or done. State words are color-coded: `think` in purple, `tool` in blue, `done` in green. The primary row shows its state, context, and elapsed time without any `primary` label.

### How it works

- Uses the TUI's official `sidebar.content` slot, the same extension point as the built-in Context and Todo widgets. No host patching required.
- Resolves the root session and finds every descendant session (`parentID`) from `session.created`, `session.updated`, and `session.deleted` events, plus one initial `session.list()` call. The root is rendered as the `primary` row, and the sidebar stays anchored to it even while you view a child session.
- Combines `session.status` (`busy` / `retry` / `idle`) with the shared message store to show live state and the latest tool call.
- Fetches `session.messages` once for completed agents when needed, restoring context size and elapsed time for historical sessions.
- Keeps completed sessions out of the active list using their run state, `time.idle`, and `outcome`, so the same sub-agent does not appear twice.
- Scans each sub-agent's last assistant text for a standalone `REVIEW_STATUS: APPROVED|REJECTED|BLOCKED` line and renders it as a colored `review:` row; the template line with all three options separated by `|` is ignored. When the verdict is `APPROVED`, the `NEXT_SLICE` block is shown as a blue `next:` row; when it is `REJECTED`, `[reason]` opens the findings and required fixes in a dialog. The primary row never shows review data.
- Keeps widget state outside the slot component tree, so slot re-renders do not reset your expanded and history preferences.

### Development

```bash
git clone https://github.com/BlackMix/opencode-agents-monitor-sidebar-v3.git
cd opencode-agents-monitor-sidebar-v3
bun install
bun run build
```

Point the global `~/.config/opencode/cli.json` at this checkout:

```json
{
  "plugins": ["/absolute/path/to/opencode-agents-monitor-sidebar-v3"]
}
```

For a local path, OpenCode v2 resolves the physical `tui.js` in the repository root, which re-exports the build output `dist/index.js`, so run `bun run build` after changing the source.

After changing the logo source, regenerate both variants with `node script/logo.mjs`.

### Publishing

The npm package must ship a compiled ESM entry. The host only applies its Solid JSX transform outside `node_modules`, so exporting raw `src/index.tsx` would cause the plugin to be skipped during loading.

```bash
bun install
bun run build # writes dist/index.js
npm publish
```

### Author

BlackMix · [mixchatmix3@gmail.com](mailto:mixchatmix3@gmail.com)

### License

MIT. See [LICENSE](LICENSE).
