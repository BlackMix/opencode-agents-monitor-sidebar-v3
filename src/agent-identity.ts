import { promises as fs, watch as fsWatch } from "node:fs"
import type { FSWatcher } from "node:fs"
import os from "node:os"
import path from "node:path"

export const DEFAULT_AGENT_ICON = "•"
export const DEFAULT_NERD_FONTS_FALLBACK = "*"

const FRONTMATTER_DELIMITER = /^---\s*$/
const TOP_LEVEL_KEY = /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:\s*(.*)$/
const UNICODE_NOTATION = /^(?:U\+([0-9A-Fa-f]+)|\\u\{([0-9A-Fa-f]+)\}|\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8}))$/i
const HEX_COLOR = /^#?([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/
const NULL_SCALAR = /^(?:null|~)$/i

export type AgentScope = "default" | "global" | "project"

export type AgentFrontmatter = {
  name?: string
  color?: string
  icon?: string
  mode?: string
  [key: string]: string | undefined
}

export type AgentIdentity = {
  agentId: string
  icon: string
  color?: string
  sourceScope: AgentScope
  sourceFile?: string
  frontmatter: AgentFrontmatter
}

export type AgentSessionLike = {
  title?: string | null
  agent?: string | null
}

export type AgentIdentityStoreOptions = {
  globalAgentsDir?: string
  projectDirectory?: string
  projectAgentsDir?: string
  nerdFonts?: boolean
  nerdFontsFallback?: string
  onChange?: () => void
}

export type DiscoveredAgent = {
  agentId: string
  sourceFile: string
  sourceScope: AgentScope
  frontmatter: AgentFrontmatter
  rawFrontmatter: string
  mtimeMs?: number
}

export function isValidUnicodeScalar(codePoint: number): boolean {
  if (!Number.isInteger(codePoint)) return false
  if (codePoint < 0 || codePoint > 0x10ffff) return false
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return false
  return true
}

export function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      index += 1
      continue
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true
  }
  return false
}

export function isValidUnicodeString(value: string): boolean {
  return !hasLoneSurrogate(value)
}

export function unicodeScalarFromCodePoint(codePoint: number): string | undefined {
  if (!isValidUnicodeScalar(codePoint)) return undefined
  return String.fromCodePoint(codePoint)
}

export function convertUnicodeNotation(value: string): string | undefined {
  const input = value.trim()
  const match = UNICODE_NOTATION.exec(input)
  if (!match) {
    if (/^(?:U\+|\\u\{|\\u|\\U)/i.test(input)) return undefined
    return input
  }
  const hex = match[1] ?? match[2] ?? match[3] ?? match[4]
  const codePoint = Number.parseInt(hex, 16)
  return unicodeScalarFromCodePoint(codePoint)
}

export function parseIcon(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed || NULL_SCALAR.test(trimmed)) return undefined
  const unquoted = unquoteYamlScalar(trimmed)
  if (!unquoted || NULL_SCALAR.test(unquoted)) return undefined
  const converted = convertUnicodeNotation(unquoted)
  if (converted === undefined) return undefined
  if (!converted || hasLoneSurrogate(converted)) return undefined
  return converted
}

export function normalizeHexColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed || NULL_SCALAR.test(trimmed)) return undefined
  const unquoted = unquoteYamlScalar(trimmed)
  const match = HEX_COLOR.exec(unquoted)
  if (!match) return undefined
  let hex = match[1].toLowerCase()
  if (hex.length === 3) hex = hex.split("").map((char) => `${char}${char}`).join("")
  return `#${hex}`
}

export const parseHexColor = normalizeHexColor

export function isNerdFontGlyph(value: string): boolean {
  for (const char of value) {
    const codePoint = char.codePointAt(0)
    if (codePoint === undefined) continue
    if (codePoint >= 0xe000 && codePoint <= 0xf8ff) return true
    if (codePoint >= 0xf0000 && codePoint <= 0xffffd) return true
    if (codePoint >= 0x100000 && codePoint <= 0x10fffd) return true
  }
  return false
}

export function renderAgentIcon(
  identity: Pick<AgentIdentity, "icon">,
  options: { nerdFonts?: boolean; nerdFontsFallback?: string } = {},
): string {
  const icon = identity.icon || DEFAULT_AGENT_ICON
  if (options.nerdFonts === false && isNerdFontGlyph(icon)) {
    return options.nerdFontsFallback || DEFAULT_NERD_FONTS_FALLBACK
  }
  return icon
}

export function extractFrontmatter(raw: string): string | undefined {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  const lines = text.split("\n")
  if (lines.length < 2 || !FRONTMATTER_DELIMITER.test(lines[0].trim())) return undefined
  for (let index = 1; index < lines.length; index += 1) {
    if (FRONTMATTER_DELIMITER.test(lines[index].trim())) return lines.slice(1, index).join("\n")
  }
  return undefined
}

export function parseFrontmatter(raw: string): AgentFrontmatter {
  const frontmatter = extractFrontmatter(raw)
  if (frontmatter === undefined) return {}
  return parseFrontmatterBlock(frontmatter)
}

export function parseFrontmatterBlock(frontmatter: string): AgentFrontmatter {
  const result: AgentFrontmatter = {}
  const lines = frontmatter.replace(/\r\n?/g, "\n").split("\n")

  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue
    const withoutComment = stripYamlComment(line)
    if (!withoutComment.trim()) continue
    const match = TOP_LEVEL_KEY.exec(withoutComment)
    if (!match) continue
    const key = unquoteYamlScalar(match[1])
    const value = parseYamlScalar(match[2])
    if (value !== undefined) result[key] = value
  }

  return result
}

export function readRawTopLevelScalar(frontmatter: string, key: string): string | undefined {
  const lines = frontmatter.replace(/\r\n?/g, "\n").split("\n")
  const escapedKey = escapeRegExp(key)
  const pattern = new RegExp(`^\\s*(?:${escapedKey}|"${escapedKey}"|'${escapedKey}')\\s*:\\s*(.*)$`, "i")

  for (const line of lines) {
    const match = pattern.exec(line)
    if (!match) continue
    const rawValue = match[1].trim()
    if (!rawValue || NULL_SCALAR.test(unquoteYamlScalar(rawValue))) return undefined
    const stripped = stripTrailingYamlComment(rawValue).trim()
    if (!stripped || NULL_SCALAR.test(unquoteYamlScalar(stripped))) return undefined
    if (stripped.startsWith("#")) {
      // Native `color` may be written unquoted as `color: #ff6b6b`.
      // For every other key, a leading `#` starts a YAML comment.
      if (key.toLowerCase() === "color" && HEX_COLOR.test(stripped)) return unquoteYamlScalar(stripped)
      return undefined
    }
    return unquoteYamlScalar(stripped)
  }

  return undefined
}

export function readCommentScalar(frontmatter: string, key: string): string | undefined {
  const lines = frontmatter.replace(/\r\n?/g, "\n").split("\n")
  const escapedKey = escapeRegExp(key)
  const pattern = new RegExp(`^\\s*${escapedKey}\\s*:\\s*(.*?)\\s*$`, "i")
  let found: string | undefined

  for (const line of lines) {
    for (const comment of yamlComments(line)) {
      const match = pattern.exec(comment)
      if (!match) continue
      const value = match[1]
      if (!value || NULL_SCALAR.test(unquoteYamlScalar(value))) continue
      found = unquoteYamlScalar(value)
    }
  }

  return found
}

export function parseAgentMarkdown(raw: string, agentId = "agent", sourceScope: AgentScope = "global", sourceFile?: string): AgentIdentity {
  const rawFrontmatter = extractFrontmatter(raw) ?? ""
  const frontmatter = parseFrontmatterBlock(rawFrontmatter)

  const colorRaw = readRawTopLevelScalar(rawFrontmatter, "color") ?? frontmatter.color
  const iconRaw = readRawTopLevelScalar(rawFrontmatter, "icon") ?? frontmatter.icon
  const iconCommentRaw = readCommentScalar(rawFrontmatter, "icon")
  const nativeIcon = parseIcon(iconRaw)
  const commentIcon = parseIcon(iconCommentRaw)

  const identity: AgentIdentity = {
    agentId,
    icon: nativeIcon ?? commentIcon ?? DEFAULT_AGENT_ICON,
    sourceScope,
    frontmatter,
  }

  const color = normalizeHexColor(colorRaw)
  if (color) identity.color = color
  if (sourceFile) identity.sourceFile = sourceFile

  return identity
}

export function agentIdForSession(session: AgentSessionLike): string {
  const hit = (session.title ?? "").match(/\(@([^\s()]+)\s+subagent\)\s*$/)
  return hit?.[1] ?? session.agent ?? "agent"
}

export function agentName(session: AgentSessionLike): string {
  return agentIdForSession(session)
}

export function projectAgentsDirectory(projectDirectory: string): string {
  return path.join(projectDirectory, ".opencode", "agents")
}

export function globalAgentsDirectory(
  homeDirectory = os.homedir(),
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const configured = environment.XDG_CONFIG_HOME?.trim()
  const configHome = configured ? path.resolve(configured) : path.join(homeDirectory, ".config")
  return path.join(configHome, "opencode", "agents")
}

export function agentIdFromPath(agentsRoot: string, filePath: string): string {
  const relative = path.relative(agentsRoot, filePath)
  const withoutExtension = relative.replace(/\.md$/i, "")
  return withoutExtension.split(path.sep).join("/").replace(/\\/g, "/")
}

export async function discoverAgentFiles(agentsRoot: string, sourceScope: AgentScope): Promise<DiscoveredAgent[]> {
  const discovered: DiscoveredAgent[] = []

  async function visit(directory: string): Promise<void> {
    let entries
    try {
      entries = await fs.readdir(directory, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (entry.name === "node_modules" || entry.name === ".git") continue
      const fullPath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        await visit(fullPath)
        continue
      }
      if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue

      try {
        const [raw, stat] = await Promise.all([fs.readFile(fullPath, "utf8"), fs.stat(fullPath)])
        const rawFrontmatter = extractFrontmatter(raw) ?? ""
        const agentId = agentIdFromPath(agentsRoot, fullPath)
        const parsed = parseAgentMarkdown(raw, agentId, sourceScope, fullPath)
        discovered.push({
          agentId,
          sourceFile: fullPath,
          sourceScope,
          frontmatter: parsed.frontmatter,
          rawFrontmatter,
          mtimeMs: stat.mtimeMs,
        })
      } catch {}
    }
  }

  await visit(agentsRoot)
  return discovered
}

export class AgentIdentityStore {
  private readonly globalAgentsDir: string
  private projectAgentsDir?: string
  private readonly nerdFontsFallback: string
  private nerdFontsEnabled: boolean
  private onChange?: () => void
  private cache = new Map<string, AgentIdentity>()
  private watchers: FSWatcher[] = []
  private watchedRoots = new Set<string>()
  private refreshTimer?: ReturnType<typeof setTimeout>
  private refreshing?: Promise<void>
  private disposed = false

  constructor(options: AgentIdentityStoreOptions = {}) {
    this.globalAgentsDir = options.globalAgentsDir ?? globalAgentsDirectory()
    this.projectAgentsDir = options.projectAgentsDir ?? (options.projectDirectory ? projectAgentsDirectory(options.projectDirectory) : undefined)
    this.nerdFontsEnabled = options.nerdFonts ?? true
    this.nerdFontsFallback = options.nerdFontsFallback ?? DEFAULT_NERD_FONTS_FALLBACK
    this.onChange = options.onChange
  }

  setOnChange(onChange?: () => void): void {
    this.onChange = onChange
  }

  setNerdFonts(enabled: boolean): void {
    if (this.nerdFontsEnabled === enabled) return
    this.nerdFontsEnabled = enabled
    this.emitChange()
  }

  setNerdFontsFallback(fallback: string): void {
    this.nerdFontsFallback = fallback
    this.emitChange()
  }

  setProjectDirectory(projectDirectory?: string): void {
    this.setProjectAgentsDirectory(projectDirectory ? projectAgentsDirectory(projectDirectory) : undefined)
  }

  setProjectAgentsDirectory(projectAgentsDir?: string): void {
    if (this.projectAgentsDir === projectAgentsDir) return
    this.projectAgentsDir = projectAgentsDir
    void this.invalidate()
  }

  get(agentId: string): AgentIdentity {
    const identity = this.cache.get(agentId) ?? defaultIdentity(agentId)
    const icon = renderAgentIcon(identity, {
      nerdFonts: this.nerdFontsEnabled,
      nerdFontsFallback: this.nerdFontsFallback,
    })
    return { ...identity, icon }
  }

  has(agentId: string): boolean {
    return this.cache.has(agentId)
  }

  size(): number {
    return this.cache.size
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing
    this.refreshing = this.rebuild()
    try {
      await this.refreshing
    } finally {
      this.refreshing = undefined
    }
  }

  async invalidate(): Promise<void> {
    this.cache.clear()
    await this.refresh()
  }

  scheduleRefresh(): void {
    if (this.disposed) return
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined
      void this.invalidate()
    }, 50)
  }

  async rebuild(): Promise<void> {
    const next = new Map<string, AgentIdentity>()

    const globalAgents = await discoverAgentFiles(this.globalAgentsDir, "global")
    for (const agent of globalAgents) next.set(agent.agentId, identityFromDiscovered(agent))

    if (this.projectAgentsDir) {
      const projectAgents = await discoverAgentFiles(this.projectAgentsDir, "project")
      for (const agent of projectAgents) next.set(agent.agentId, identityFromDiscovered(agent))
    }

    this.cache = next
    this.watchRoots()
    this.emitChange()
  }

  dispose(): void {
    this.disposed = true
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    this.refreshTimer = undefined
    for (const watcher of this.watchers) {
      try {
        watcher.close()
      } catch {}
    }
    this.watchers = []
    this.watchedRoots.clear()
  }

  private watchRoots(): void {
    for (const root of [this.globalAgentsDir, this.projectAgentsDir]) {
      if (!root || this.watchedRoots.has(root)) continue
      try {
        const watcher = watchDirectory(root, () => this.scheduleRefresh())
        if (!watcher) continue
        this.watchedRoots.add(root)
        this.watchers.push(watcher)
      } catch {}
    }
  }

  private emitChange(): void {
    this.onChange?.()
  }
}

function defaultIdentity(agentId: string): AgentIdentity {
  return {
    agentId,
    icon: DEFAULT_AGENT_ICON,
    sourceScope: "default",
    frontmatter: {},
  }
}

function identityFromDiscovered(agent: DiscoveredAgent): AgentIdentity {
  const raw = rawFrontmatterSource(agent)
  const parsed = parseAgentMarkdown(raw, agent.agentId, agent.sourceScope, agent.sourceFile)
  return parsed
}

function rawFrontmatterSource(agent: DiscoveredAgent): string {
  return `---\n${agent.rawFrontmatter}\n---\n`
}

function watchDirectory(root: string, onChange: () => void): FSWatcher | undefined {
  try {
    return fsWatch(root, { recursive: true }, onChange)
  } catch {
    try {
      return fsWatch(root, onChange)
    } catch {
      return undefined
    }
  }
}

function stripTrailingYamlComment(raw: string): string {
  let inSingle = false
  let inDouble = false

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index]
    if (inDouble && char === "\\") {
      index += 1
      continue
    }
    if (!inSingle && char === "\"") inDouble = !inDouble
    else if (!inDouble && char === "'") inSingle = !inSingle
    else if (!inSingle && !inDouble && char === "#" && index > 0 && /\s/.test(raw[index - 1])) {
      return raw.slice(0, index)
    }
  }

  return raw
}

function stripYamlComment(line: string): string {
  let inSingle = false
  let inDouble = false

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (inDouble && char === "\\") {
      index += 1
      continue
    }
    if (!inSingle && char === "\"") inDouble = !inDouble
    else if (!inDouble && char === "'") inSingle = !inSingle
    else if (!inSingle && !inDouble && char === "#" && (index === 0 || /\s/.test(line[index - 1]))) {
      return line.slice(0, index)
    }
  }

  return line
}

function yamlComments(line: string): string[] {
  const comments: string[] = []
  let inSingle = false
  let inDouble = false

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (inDouble && char === "\\") {
      index += 1
      continue
    }
    if (!inSingle && char === "\"") inDouble = !inDouble
    else if (!inDouble && char === "'") inSingle = !inSingle
    else if (!inSingle && !inDouble && char === "#" && (index === 0 || /\s/.test(line[index - 1]))) {
      comments.push(line.slice(index + 1).trim())
    }
  }

  return comments
}

function parseYamlScalar(raw: string): string | undefined {
  const value = stripYamlComment(raw).trim()
  if (!value || NULL_SCALAR.test(value)) return undefined
  const unquoted = unquoteYamlScalar(value)
  if (!unquoted || NULL_SCALAR.test(unquoted)) return undefined
  return unquoted
}

function unquoteYamlScalar(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length < 2) return trimmed

  if (trimmed[0] === "'" && trimmed[trimmed.length - 1] === "'") {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }

  if (trimmed[0] === "\"" && trimmed[trimmed.length - 1] === "\"") {
    return unescapeDoubleQuoted(trimmed.slice(1, -1))
  }

  return trimmed
}

function unescapeDoubleQuoted(value: string): string {
  let result = ""
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char !== "\\") {
      result += char
      continue
    }

    const next = value[++index]
    if (next === undefined) {
      result += "\\"
      continue
    }

    switch (next) {
      case "n":
        result += "\n"
        break
      case "t":
        result += "\t"
        break
      case "r":
        result += "\r"
        break
      case "b":
        result += "\b"
        break
      case "f":
        result += "\f"
        break
      case "0":
        result += "\0"
        break
      case "\"":
        result += "\""
        break
      case "'":
        result += "'"
        break
      case "\\":
        result += "\\"
        break
      case "/":
        result += "/"
        break
      case "u": {
        const hex = value.slice(index + 1, index + 5)
        if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
          const codePoint = Number.parseInt(hex, 16)
          if (!isValidUnicodeScalar(codePoint)) return result
          const unit = String.fromCharCode(codePoint)
          if (codePoint >= 0xd800 && codePoint <= 0xdfff) return result
          result += unit
          index += 4
        } else {
          result += `\\${next}`
        }
        break
      }
      case "U": {
        const hex = value.slice(index + 1, index + 9)
        if (/^[0-9A-Fa-f]{8}$/.test(hex)) {
          const codePoint = Number.parseInt(hex, 16)
          const scalar = unicodeScalarFromCodePoint(codePoint)
          if (scalar !== undefined) result += scalar
          index += 8
        } else {
          result += `\\${next}`
        }
        break
      }
      default:
        result += next
    }
  }
  return result
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
