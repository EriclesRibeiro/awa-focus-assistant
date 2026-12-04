# Identidade visual — AWA

> **Status:** marca escolhida — **03 / Uma de muitas**. Aplicada aos ícones de `resources/app.ico` e `resources/tray.ico` em 21/11/2026. O soak de 8 h usou o pacote anterior; os ícones embutidos no executável/instalador passam a valer no próximo `pnpm package`. Mudanças de asset não reiniciam um processo em teste.
>
> **Substituída a partir da v0.2.0:** a marca em desenvolvimento é a **constelação**, documentada em
> [`docs/design-v0.2.0/assets/brand`](../../../design-v0.2.0/assets/brand/README.md). Este documento
> descreve o design publicado na v0.1.0 e permanece como registro.

## A ideia

A lista em cascata é o dia. A trilha de cima é a **task em foco**; o ponto âmbar é o **timer**. A trilha ativa sobe acima das outras, como a barra sobe acima das janelas.

- As três trilhas abaixo são o resto do dia — presentes, mas em silêncio.
- Não há nuvem, quadro de quatro cores, check, cérebro ou qualquer referência ao logo do Azure. A marca ilustra a mecânica do produto, não a categoria “cloud”.
- O wordmark **AWA** é monoline, desenhado em paths, com tracking amplo: calmo e preciso.

## Arquivos canônicos

| Arquivo | Uso |
| --- | --- |
| `awa-logo-primary.svg` | Lockup principal para fundos escuros. **Fonte de verdade.** |
| `awa-logo-primary.png` | PNG 960×320, transparente. |
| `awa-logo-primary-light.svg` | Lockup para fundos claros (tinta + azul profundo). |
| `awa-logo-primary-light.png` | PNG 960×320, transparente. |
| `awa-logo-mark.svg` | Símbolo isolado, para espaços quadrados. |
| `awa-logo-mark.png` | PNG 512×512, transparente. |
| `awa-logo-app-icon.svg` | Ícone do app em tile de 512×512. |
| `awa-logo-app-icon.png` | PNG 1024×1024, transparente. |
| `awa-logo-tray-icon.svg` | Variante full-bleed para a bandeja, com trilhas inativas mais claras. |
| `awa-logo-tray-icon.png` | PNG 512×512, transparente. |
| `awa-logo-monochrome.svg` | Lockup monocromático branco, para fundos escuros. |
| `awa-logo-monochrome.png` | PNG 960×320, transparente. |
| `awa-logo-monochrome-ink.svg` | Lockup monocromático em tinta, para fundos claros. |
| `awa-logo-monochrome-ink.png` | PNG 960×320, transparente. |
| `awa-brand-board.png` | Prancha de apresentação 1920×1200. |
| `awa-brand-board@2x.png` | Prancha de apresentação 3840×2400. |
| `awa-brand-board.html` | Fonte editável da prancha. |
| `export.html` | Helper usado para exportar os SVGs em PNG. |
| `build-ico.mjs` | Empacota frames PNG em ICO (PNG dentro de ICO). |

Os SVGs são a fonte de verdade. Os PNGs existem para apresentação e uso rápido; não os edite à mão.

## Ícones do app

- `resources/app.ico` — executável, instalador, desinstalador e atalhos. 7 frames (16, 24, 32, 48, 64, 128, 256), PNG dentro de ICO.
- `resources/tray.ico` — bandeja. Variante full-bleed, com as trilhas inativas em `#6E7B88` para leitura em 16 px. 7 frames.
- `resources/tray.png` — fallback 512×512 do ícone de bandeja, copiado para o pacote.

O `electron-builder.yml` copia os três arquivos via `extraResources`. O ícone embutido em `AWA.exe` e no instalador só muda no próximo `pnpm package`; o pacote local deve ser regerado antes do smoke/release.

## Cores

| Token | Hex | Papel |
| --- | --- | --- |
| Page | `#0F141A` | Fundo principal |
| Surface | `#141B23` | Superfícies e tile do ícone |
| Focus | `#7CC7FF` | Trilha ativa, foco e links |
| Ink | `#F4F7FA` | Texto e traço |
| Task | `#F2C36B` | Ponto da task / timer |
| Meta | `#A7B2BE` | Texto secundário |
| Deep focus | `#2F5F7F` | Trilha ativa na versão para fundos claros |

O âmbar é o único acento quente. Não introduza uma segunda cor de destaque.

## Tipografia

O wordmark **AWA** foi desenhado em paths, com a mesma lógica monoline do símbolo; não depende de fonte instalada. A interface continua em **Inter**, com **JetBrains Mono** para números e metadados.

## Uso

- **Área de respiro:** no mínimo o diâmetro do ponto âmbar ao redor do lockup. O SVG principal já embute essa margem.
- **Tamanho mínimo:** lockup ≥ 160 px de largura no digital (≈ 40 mm na impressão); símbolo ≥ 24 px; ícone ≥ 16 px (32 px é o alvo).
- **Fundos:** principal em `#0F141A` / `#141B23`; versão light em `#F4F7FA` / branco. Evite fundos de tom médio, fotos ou gradientes fortes.
- **Não:** esticar, rotacionar, recolorir o ponto ou a trilha ativa, adicionar sombra/glow/contorno, reorganizar o lockup ou colocá-lo dentro de outra forma.

## Regeneração

Os PNGs da prancha saem do `awa-brand-board.html`; os ícones saem dos SVGs. Para regerar os `.ico`:

1. Renderize `awa-logo-app-icon.svg` e `awa-logo-tray-icon.svg` em PNG nos tamanhos 16, 24, 32, 48, 64, 128 e 256, com fundo transparente.
2. Rode o empacotador:

```sh
node build-ico.mjs --input <pasta-dos-pngs> --output <arquivo.ico>
```

3. Copie os resultados para `resources/app.ico`, `resources/tray.ico` e para `release/win-unpacked/resources/` quando quiser atualizar o pacote local sem rebuild.

## Histórico

- **03 — Uma de muitas:** escolhida em 21/11/2026; é a marca canônica.
- **01 — A + barra:** arquivada em [`archive/concept-01-a-bar/`](./archive/concept-01-a-bar/README.md).
- **02 — Pino:** arquivada em [`options/`](./options/README.md), junto com a prancha comparativa.
