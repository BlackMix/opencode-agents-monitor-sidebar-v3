import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  AgentIdentityStore,
  DEFAULT_AGENT_ICON,
  agentIdForSession,
  agentName,
  convertUnicodeNotation,
  discoverAgentFiles,
  extractFrontmatter,
  globalAgentsDirectory,
  isNerdFontGlyph,
  isValidUnicodeScalar,
  normalizeHexColor,
  parseAgentMarkdown,
  parseFrontmatter,
  parseHexColor,
  parseIcon,
  projectAgentsDirectory,
  readCommentScalar,
  renderAgentIcon,
} from "../src/agent-identity.ts"

test("extracts raw frontmatter and parses conventional scalar keys", () => {
  const raw = `---\nname: reviewer\ncolor: "#ff6b6b"\nicon: U+F00C\nmode: subagent\n# icon: U+1F680\n---\n# Reviewer\n`
  const fm = extractFrontmatter(raw)
  assert.equal(typeof fm, "string")
  assert.ok(fm?.includes("# icon: U+1F680"))
  const parsed = parseFrontmatter(raw)
  assert.equal(parsed.name, "reviewer")
  assert.equal(parsed.color, "#ff6b6b")
  assert.equal(parsed.icon, "U+F00C")
  assert.equal(parsed.mode, "subagent")
  assert.ok(!("# icon" in parsed))
})

test("supports native `color` six-digit hex and validates invalid colors", () => {
  const agent = parseAgentMarkdown(`---\ncolor: "#FF6B6B"\n---\n`, "reviewer")
  assert.equal(agent.color, "#ff6b6b")

  assert.equal(normalizeHexColor("#fff"), "#ffffff")
  assert.equal(normalizeHexColor("#FFFFFF"), "#ffffff")
  assert.equal(normalizeHexColor("#ffffff"), "#ffffff")
  assert.equal(parseHexColor("#ffffff"), "#ffffff")

  for (const invalid of ["", "red", "#ffff", "#fffff", "#fffffff", "#12345", "#gggggg", "not-a-color", "#ffffffff", "null", "~"]) {
    assert.equal(normalizeHexColor(invalid), undefined, `invalid color ${invalid}`)
  }

  const invalid = parseAgentMarkdown(`---\ncolor: "#ff6b6bff"\nicon: U+1F680\n---\n`, "reviewer")
  assert.equal(invalid.color, undefined)
  assert.equal(invalid.icon, "🚀")
})

test("supports native `icon` and `# icon:` comment read from raw frontmatter", () => {
  const native = parseAgentMarkdown(`---\nname: reviewer\nicon: U+F00C\n---\n`, "reviewer")
  assert.equal(native.icon, "\uF00C")

  const comment = parseAgentMarkdown(`---\nname: reviewer\ncolor: "#ff6b6b"\n# icon: U+1F680\n---\n`, "reviewer")
  assert.equal(comment.icon, "🚀")
  assert.equal(comment.color, "#ff6b6b")

  const commentNoSpace = parseAgentMarkdown(`---\n#icon: "\\u{F00C}"\n---\n`, "reviewer")
  assert.equal(commentNoSpace.icon, "\uF00C")

  const nativeWins = parseAgentMarkdown(`---\nicon: U+F00C\n# icon: U+1F680\n---\n`, "reviewer")
  assert.equal(nativeWins.icon, "\uF00C")

  const fm = `name: reviewer\n# icon: U+1F680\n`
  assert.equal(readCommentScalar(fm, "icon"), "U+1F680")
})

test("converts Unicode notation U+XXXX and related forms via String.fromCodePoint", () => {
  assert.equal(convertUnicodeNotation("U+1F680"), "🚀")
  assert.equal(convertUnicodeNotation("U+0041"), "A")
  assert.equal(convertUnicodeNotation("U+e000"), "\uE000")
  assert.equal(convertUnicodeNotation("U+F0000"), String.fromCodePoint(0xf0000))
  assert.equal(parseIcon("U+1F680"), "🚀")
  assert.equal(parseIcon("\\u0041"), "A")
  assert.equal(parseIcon("\\u{1F680}"), "🚀")
  assert.equal(parseIcon("\\U0001F680"), "🚀")
  assert.equal(parseIcon("\u{1F680}"), "🚀")
  assert.equal(parseIcon("🚀"), "🚀")
  assert.equal(parseIcon("\uE000"), "\uE000")

  assert.equal(isValidUnicodeScalar(0x1f680), true)
  assert.equal(isValidUnicodeScalar(0x110000), false)
  assert.equal(isValidUnicodeScalar(0xd800), false)
  assert.equal(isValidUnicodeScalar(0xdfff), false)
  assert.equal(isValidUnicodeScalar(-1), false)
})

test("rejects invalid Unicode values and falls back to default icon", () => {
  for (const invalid of ["U+", "U+ZZZZ", "U+D800", "U+DFFF", "U+110000", "U+FFFFFFFF", "\\uD800", "\\u{110000}", "\\U0000D800"]) {
    assert.equal(convertUnicodeNotation(invalid), undefined, `invalid unicode ${invalid}`)
    assert.equal(parseIcon(invalid), undefined, `invalid unicode ${invalid}`)
  }

  const agent = parseAgentMarkdown(`---\nicon: U+110000\n---\n`, "reviewer")
  assert.equal(agent.icon, DEFAULT_AGENT_ICON)
  assert.equal(parseAgentMarkdown(`---\nicon: ""\n---\n`, "reviewer").icon, DEFAULT_AGENT_ICON)
  assert.equal(parseAgentMarkdown(`---\nicon: null\n---\n`, "reviewer").icon, DEFAULT_AGENT_ICON)
})

test("default icon and color when unset; Nerd Fonts fallback option", () => {
  const agent = parseAgentMarkdown(`---\nname: reviewer\n---\n`, "reviewer")
  assert.equal(agent.icon, DEFAULT_AGENT_ICON)
  assert.equal(agent.color, undefined)
  assert.equal(renderAgentIcon(agent), DEFAULT_AGENT_ICON)

  const nerd = parseAgentMarkdown(`---\nicon: U+E000\n---\n`, "reviewer")
  assert.equal(nerd.icon, "\uE000")
  assert.equal(isNerdFontGlyph(nerd.icon), true)
  assert.equal(renderAgentIcon(nerd, { nerdFonts: true }), "\uE000")
  assert.equal(renderAgentIcon(nerd, { nerdFonts: false }), "*")
  assert.equal(renderAgentIcon(nerd, { nerdFonts: false, nerdFontsFallback: "◆" }), "◆")

  const unicode = parseAgentMarkdown(`---\nicon: U+1F680\n---\n`, "reviewer")
  assert.equal(renderAgentIcon(unicode, { nerdFonts: false, nerdFontsFallback: "*" }), "🚀")
})

test("matches agents by full id, not truncated display name; supports primary and subagents", () => {
  const longId = "team/very-long-agent-name-that-exceeds-ten-characters"
  assert.equal(agentName({ agent: longId }), longId)
  assert.equal(agentIdForSession({ agent: longId }), longId)
  assert.equal(agentIdForSession({ title: `Review (@${longId} subagent)`, agent: "other" }), longId)
  assert.equal(agentName({ title: `Review (@${longId} subagent)`, agent: "other" }), longId)
  assert.equal(agentIdForSession({ agent: "reviewer" }), "reviewer")
  assert.equal(agentIdForSession({ title: "Review (@team/reviewer subagent)" }), "team/reviewer")
  assert.equal(agentIdForSession({}), "agent")

  const identity = parseAgentMarkdown(`---\nicon: U+F00C\ncolor: "#ff6b6b"\n---\n`, longId)
  assert.equal(identity.agentId, longId)
})

test("scans subdirs in global and project agents; project-local overrides global", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "agents-monitor-"))
  try {
    const globalDir = path.join(tmp, "global", "opencode", "agents")
    const projectDir = path.join(tmp, "project")
    const projectAgents = projectAgentsDirectory(projectDir)
    await mkdir(path.join(globalDir, "team"), { recursive: true })
    await mkdir(path.join(projectAgents, "team", "nested"), { recursive: true })

    await writeFile(path.join(globalDir, "reviewer.md"), `---\nname: reviewer\nicon: U+F00C\ncolor: "#111111"\n---\n`)
    await writeFile(path.join(globalDir, "team", "reviewer.md"), `---\nname: reviewer\nicon: U+F00C\ncolor: "#222222"\n---\n`)
    await writeFile(path.join(projectAgents, "team", "reviewer.md"), `---\nname: reviewer\nicon: U+1F680\ncolor: "#ff6b6b"\n---\n`)
    await writeFile(path.join(projectAgents, "team", "nested", "deep.md"), `---\nname: deep\nicon: U+E000\ncolor: "#333333"\n---\n`)

    const globalAgents = await discoverAgentFiles(globalDir, "global")
    assert.ok(globalAgents.some((a) => a.agentId === "reviewer"))
    assert.ok(globalAgents.some((a) => a.agentId === "team/reviewer"))

    const store = new AgentIdentityStore({ globalAgentsDir: globalDir, projectAgentsDir: projectAgents })
    await store.refresh()

    assert.equal(store.get("reviewer").color, "#111111")
    assert.equal(store.get("reviewer").icon, "\uF00C")
    assert.equal(store.get("team/reviewer").color, "#ff6b6b")
    assert.equal(store.get("team/reviewer").icon, "🚀")
    assert.equal(store.get("team/reviewer").sourceScope, "project")
    assert.equal(store.get("team/nested/deep").color, "#333333")
    assert.equal(store.get("team/nested/deep").icon, "\uE000")
    assert.equal(store.get("does-not-exist").sourceScope, "default")
    assert.equal(store.get("does-not-exist").icon, DEFAULT_AGENT_ICON)
    assert.notEqual(store.get("team/reviewer").color, store.get("reviewer").color)
    store.dispose()
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test("not limited to 8 agents", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "agents-monitor-many-"))
  try {
    const globalDir = path.join(tmp, "agents")
    await mkdir(globalDir, { recursive: true })
    for (let index = 0; index < 12; index += 1) {
      await writeFile(
        path.join(globalDir, `agent-${index}.md`),
        `---\nname: agent-${index}\nicon: U+F00${index.toString(16)}\ncolor: "#${String(index).padStart(6, "0")}"\n---\n`,
      )
    }
    const store = new AgentIdentityStore({ globalAgentsDir: globalDir })
    await store.refresh()
    assert.equal(store.size(), 12)
    assert.equal(store.get("agent-11").color, "#000011")
    store.dispose()
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test("cache avoids repetitive disk reads per render and invalidates on change", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "agents-monitor-cache-"))
  try {
    const globalDir = path.join(tmp, "agents")
    await mkdir(globalDir, { recursive: true })
    const file = path.join(globalDir, "reviewer.md")
    await writeFile(file, `---\nname: reviewer\nicon: U+F00C\ncolor: "#111111"\n---\n`)

    const originalReadFile = fs.readFile
    let reads = 0
    ;(fs as any).readFile = async (...args: any[]) => {
      reads += 1
      return (originalReadFile as any)(...args)
    }

    const store = new AgentIdentityStore({ globalAgentsDir: globalDir })
    await store.refresh()
    const afterRefresh = reads
    assert.ok(afterRefresh > 0)

    store.get("reviewer")
    store.get("reviewer")
    store.get("reviewer")
    assert.equal(reads, afterRefresh)

    await writeFile(file, `---\nname: reviewer\nicon: U+1F680\ncolor: "#ff6b6b"\n---\n`)
    await store.invalidate()
    assert.ok(reads > afterRefresh)
    assert.equal(store.get("reviewer").icon, "🚀")
    assert.equal(store.get("reviewer").color, "#ff6b6b")

    const afterInvalidate = reads
    store.get("reviewer")
    assert.equal(reads, afterInvalidate)

    store.dispose()
    ;(fs as any).readFile = originalReadFile

    const content = await readFile(file, "utf8")
    assert.ok(content.includes("U+1F680"))
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test("project directory helpers resolve global and project-local agent dirs", () => {
  assert.equal(projectAgentsDirectory("/project"), path.join("/project", ".opencode", "agents"))
  const home = path.join("/home", "user")
  assert.equal(globalAgentsDirectory(home, {}), path.join(home, ".config", "opencode", "agents"))
  assert.equal(globalAgentsDirectory(home, { XDG_CONFIG_HOME: "/xdg" }), path.join("/xdg", "opencode", "agents"))
})
