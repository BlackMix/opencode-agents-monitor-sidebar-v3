# opencode-agents-monitor-sidebar-v3

Plugin de TUI do OpenCode que mostra progresso ao vivo do agente principal e de subagentes na barra lateral. Preserva os recursos existentes: estados `thinking`, `tool`, `retry`, `done`, `idle`, ferramenta atual, tempo, contexto, custo, histórico, `REVIEW_STATUS`, `NEXT_SLICE`, subagentes em qualquer profundidade, agentes principais + subagentes, sem limite de 8 agentes, sem modificar o código-fonte do OpenCode.

- English: [README.md](README.md)
- 中文: [README.zh-CN.md](README.zh-CN.md)

## Instalação

```bash
git clone https://github.com/BlackMix/opencode-agents-monitor-sidebar-v3.git
cd opencode-agents-monitor-sidebar-v3
bun install
bun run build
```

Aponte `~/.config/opencode/cli.json` para o checkout. No OpenCode v2, plugins de TUI são configurados apenas ali; `tui.json` não é lido.

```json
{
  "plugins": ["/absolute/path/to/opencode-agents-monitor-sidebar-v3"]
}
```

Recarregue a TUI (`/reload`). O widget aparece na barra lateral; `ctrl+x`, depois `b`, se a barra lateral estiver oculta.

A partir do npm, quando publicado:

```bash
opencode plugin add opencode-agents-monitor-sidebar-v3
```

## Ícone e cor personalizados por agente

Cada agente pode definir ícone e cor no frontmatter YAML do Markdown. Vale para agentes principais e subagentes, para definições globais e projeto-local. A correspondência usa o **id completo** do agente (ex.: `team/reviewer`), não o nome exibido truncado. Não há limite de 8 agentes.

```markdown
---
name: reviewer
mode: subagent
color: "#ff6b6b"
icon: "U+F00C" # Nerd Fonts, Unicode escalar, ou emoji
---

Você revisa mudanças...
```

### `icon` em comentário YAML

Suporta `icon:` normal e também comentário YAML `# icon:` lido do frontmatter **bruto** (parsers YAML convencionais descartam comentários):

```markdown
---
name: reviewer
color: "#ff6b6b"
# icon: "U+1F680"
---
```

`icon:` real tem precedência sobre `# icon:`. `#icon:` também funciona.

### `color`

`color` usa a sintaxe nativa do OpenCode para hex: `#RRGGBB`, ex. `#ff6b6b`. `#RGB`, ex. `#f6b`, é aceito e normalizado para `#ff66bb`. Cores inválidas caem no padrão. `color` pode ser escrito entre aspas; `color: #ff6b6b` também é reconhecido no frontmatter bruto.

### `icon`

`icon` aceita:

- string Unicode/emoji literal: `icon: "🚀"`, `icon: "★"`
- Nerd Fonts / glifo Unicode particular: `icon: "\uE000"`, `icon: U+E000`
- `U+XXXX` / `U+XXXXXX`: `icon: U+F00C`, `icon: U+1F680`
- `\uXXXX`: `icon: "\uF00C"`
- `\u{XXXXXX}`: `icon: "\u{1F680}"`
- `\UXXXXXXXX`: `icon: "\U0001F680"`

`U+XXXX` é convertido com `String.fromCodePoint`. Valores Unicode inválidos (faixa > U+10FFFF, substitutos solitários, `U+D800`-`U+DFFF`, `U+ZZZZ`, etc.) caem no ícone padrão. Nerd Fonts, Unicode e emoji são suportados. Não há truncamento do id do agente para encontrar o arquivo.

### Padrões

- ícone padrão: `•`
- cor padrão: cor de nome derivada do tema atual quando `color` não está definido
- cor personalizada aplicada ao **ícone e ao nome do agente**
- indicador de atividade independente: `-`, `.`, `o`, `O`, `!` continuam com a cor de estado, não com `color`

### Diretórios, incluindo subdiretórios

Escaneia recursivamente arquivos `.md`, incluindo subdiretórios:

- Global: `~/.config/opencode/agents/` (ou `$XDG_CONFIG_HOME/opencode/agents/`)
- Projeto-local: `<projeto>/.opencode/agents/`

Projeto-local sobrescreve global com o mesmo id completo. Subdiretórios fazem parte do id: `.opencode/agents/team/reviewer.md` -> `team/reviewer`. `.opencode/agents/team/nested/deep.md` -> `team/nested/deep`. Definição projeto-local é usada como está; `icon`/`color` não definidos caem no padrão, não no arquivo global.

### Cache

Sem leitura síncrona de disco por render. As identidades são cacheadas em memória; ao detectar mudança em arquivo, o cache é invalidado e reescaneado assincronamente.

## Nerd Fonts

Ícones Nerd Fonts exigem terminal com fonte patchada Nerd Fonts. Instale, por exemplo, **JetBrainsMono Nerd Font** e selecione no terminal.

- **macOS:** `brew install --cask font-jetbrains-mono-nerd-font`
- **Debian/Ubuntu:** `sudo apt install fonts-jetbrains-mono-nerd-font`
- **Windows / qualquer plataforma:** baixe `JetBrainsMono.zip` em <https://www.nerdfonts.com/font-downloads>, instale e escolha `JetBrainsMono NF` / `JetBrainsMono Nerd Font`.
- Cheat sheet: <https://www.nerdfonts.com/cheat-sheet>

```markdown
---
name: reviewer
color: "#ff6b6b"
icon: "\uE000"      # glifo Nerd Fonts
# icon: "U+E000"   # mesma ideia com U+XXXX
---
```

Se o terminal **não** tiver Nerd Fonts, desative Nerd Fonts e escolha fallback seguro. Unicode/emoji continuam; só glifos de área particular Nerd Fonts são substituídos.

```bash
OPENCODE_AGENTS_MONITOR_NERD_FONTS=false opencode
OPENCODE_AGENTS_MONITOR_NERD_FONTS_FALLBACK='*' opencode
```

Também pode passar `nerdFonts: false` e `nerdFontsFallback: "*"` quando o host de plugins da TUI encaminhar opções. Padrão: Nerd Fonts habilitado, fallback `*`.

## Demonstração visual

```text
Agents
Primary
  o [meu-agente-principal] think 12k 00:08
Sub Agents
  \ue000 [team/reviewer] done 8k 00:03    ícone + nome coloridos; estado continua verde
  • [team/architect] idle - -             ícone + nome padrão; estado continua muted
```

Exemplo com Nerd Fonts + hex:

```markdown
---
name: reviewer
mode: subagent
color: "#ff6b6b"
icon: "U+F00C"
# icon: "U+1F680"
---
```

```text
  \uf00c [team/reviewer] done   ícone Nerd Fonts colorido; nome #ff6b6b; done verde
```

## Desenvolvimento

```bash
bun install
npm test
bun run build
```

`npm test` roda `node --test`; `bun run build` compila `src/index.tsx` -> `dist/index.js`. Não há lint/CI/tsconfig neste repositório. Não modificar código-fonte do OpenCode.

## Licença

MIT. Ver [LICENSE](LICENSE).
