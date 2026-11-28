# Identidade visual — AWA

> **Arquivado em 21/11/2026.** Esta é a proposta 01 (A + barra), mantida apenas para histórico. A marca em uso é a **03 — Uma de muitas**, em [`../../`](../../README.md).

## A ideia

O AWA existe para manter **uma** task em foco numa barra fina, sempre visível. A marca parte dessa mecânica em vez de ilustrar “Azure” ou “nuvem”:

- a **barra always-on-top** vira a travessa do **A**;
- o **ponto âmbar** é a única task em foco — o resto do dia fica em silêncio;
- o contraforma do **A** emoldura o ponto, sem precisar desenhar um alvo ou um olho;
- o **wordmark monoline** e o tracking amplo mantêm o tom calmo e preciso do produto.

Não há nuvem, quadro de quatro cores, check, cérebro, engrenagem ou qualquer referência ao logo do Azure. A marca não depende de metáfora de nuvem para existir.

## Arquivos

| Arquivo | Uso |
| --- | --- |
| `awa-logo-primary.svg` | Lockup principal para fundos escuros. **Fonte de verdade.** |
| `awa-logo-primary.png` | PNG 960×320, transparente. |
| `awa-logo-primary-light.svg` | Lockup para fundos claros (tinta escura + azul profundo). |
| `awa-logo-primary-light.png` | PNG 960×320, transparente. |
| `awa-logo-mark.svg` | Símbolo isolado, para espaços quadrados. |
| `awa-logo-mark.png` | PNG 512×512, transparente. |
| `awa-logo-app-icon.svg` | Ícone do app em tile de 512×512. |
| `awa-logo-app-icon.png` | PNG 1024×1024, transparente. |
| `awa-logo-monochrome.svg` | Lockup monocromático branco, para fundos escuros. |
| `awa-logo-monochrome.png` | PNG 960×320, transparente. |
| `awa-logo-monochrome-ink.svg` | Lockup monocromático em tinta, para fundos claros. |
| `awa-logo-monochrome-ink.png` | PNG 960×320, transparente. |
| `awa-brand-board.png` | Prancha de apresentação 1920×1200. |
| `awa-brand-board@2x.png` | Prancha de apresentação 3840×2400. |
| `awa-brand-board.html` | Fonte editável da prancha. |
| `../../export.html` | Helper usado para exportar os SVGs em PNG. |

Os SVGs são a fonte de verdade. Os PNGs existem para apresentação e uso rápido; não os edite à mão.

## Comparativo

O comparativo com as alternativas **02 — Pino** e **03 — Uma de muitas** está em [`options/`](../../options/README.md). A 03 foi a escolhida; esta pasta fica como registro da proposta 01.

## Cores

| Token | Hex | Papel |
| --- | --- | --- |
| Page | `#0F141A` | Fundo principal |
| Surface | `#141B23` | Superfícies e tile do ícone |
| Focus | `#7CC7FF` | Barra, foco e links |
| Ink | `#F4F7FA` | Texto e traço do A |
| Task | `#F2C36B` | Única task em foco |
| Meta | `#A7B2BE` | Texto secundário |
| Deep focus | `#2F5F7F` | Barra na versão para fundos claros |

O âmbar é o único acento quente. Não introduza uma segunda cor de destaque.

## Tipografia

O wordmark **AWA** foi desenhado em paths, com a mesma lógica monoline do símbolo; não depende de fonte instalada. A interface continua em **Inter**, com **JetBrains Mono** para números e metadados.

## Uso

- **Área de respiro:** no mínimo o diâmetro do ponto âmbar ao redor do lockup. O SVG principal já embute essa margem.
- **Tamanho mínimo:** lockup ≥ 160 px de largura no digital (≈ 40 mm na impressão); símbolo ≥ 24 px; ícone ≥ 16 px (32 px é o alvo).
- **Fundos:** principal em `#0F141A` / `#141B23`; versão light em `#F4F7FA` / branco. Evite fundos de tom médio, fotos ou gradientes fortes.
- **Não:** esticar, rotacionar, recolorir o ponto ou a barra, adicionar sombra/glow/contorno, reorganizar o lockup ou colocá-lo dentro de outra forma.

## Regeneração

Os PNGs foram exportados com o Edge em modo headless, a partir dos SVGs e de `awa-brand-board.html`. Exemplo da prancha em 2×:

```powershell
& 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' `
  --headless=new --disable-gpu --hide-scrollbars `
  --window-size=1920,1200 --force-device-scale-factor=2 `
  --screenshot="awa-brand-board@2x.png" `
  "file:///.../awa-brand-board.html"
```

Para os PNGs transparentes, use `export.html?asset=awa-logo-primary.svg&w=960&h=320` e `--default-background-color=00000000`.

## Status

Arquivado em 21/11/2026. Não há próximos passos para esta proposta; a **03 — Uma de muitas** foi a escolhida e está documentada em [`../../README.md`](../../README.md).
