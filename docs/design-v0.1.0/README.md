# Documentação de design — AWA Focus Assistant - Concept

> Conteúdo entre marcadores `fe:auto` é gerado e sobrescrito. Escreva análises em **Análise** e notas livres em **Anotações**.

<!-- fe:auto:start:scope -->
| Campo | Valor |
| --- | --- |
| Arquivo | AWA Focus Assistant - Concept |
| Fonte | https://www.figma.com/design/JXKXLDEZX6WEY1XGpxZglu/AWA-Focus-Assistant---Concept?node-id=23-34 |
| Escopo | Página "AWA — New Concept" |
| Versão Figma | 2424009238086679814 |
| Última alteração no Figma | 2026-11-20T17:39:42Z |
| Extraído em | 2026-11-20T17:39:56.694Z |
<!-- fe:auto:end:scope -->

<!-- fe:auto:start:index -->
| Arquivo | Conteúdo |
| --- | --- |
| `foundations.md` | Cores, tipografia, espaçamento, raios, sombras, grids, breakpoints |
| `tokens.md` | Tokens consolidados + mapeamento para CSS/Tailwind |
| `components.md` | Inventário de 12 componente(s) |
| `screens.md` | 5 tela(s) com seções e medidas |
| `assets.md` | Screenshots, exports e imagens |
| `behavior.md` | Protótipos, responsividade e acessibilidade |
| `tokens.css` | CSS variables geradas |
| `tailwind.config.js` | Tema Tailwind gerado |
| `_raw/` | JSON bruto do Figma + modelo normalizado |
| `_state.json` | Controle incremental (não editar) |
<!-- fe:auto:end:index -->

<!-- fe:auto:start:gaps -->
- Nenhum estilo publicado encontrado no arquivo; nomes de tokens são inferidos.
- Há textos menores que 12px (11, 10px).
- 7 elemento(s) ultrapassam os limites do frame (possível overflow): 01 / Components → "AWA/TaskRowFocused"; 01 / Components → "Accent"; 01 / Components → "TextBlock"; 01 / Components → "Meta"; 01 / Components → "Total"; 01 / Components → "AWA/Banner/Warning"…
<!-- fe:auto:end:gaps -->

## Análise

A direção **dark neutral com acento ice blue** foi aprovada para a V1. A página `AWA — New Concept` contém `00 / Foundations`, `01 / Components` e os três estados da barra (`02`–`04`). O plugin local em [`plugin/`](./plugin/README.md) cria os seis frames restantes — `05 / Panel — Tasks`, `06 / Panel — Details`, `07 / Panel — Warning`, `08 / Settings — Connection`, `09 / Settings — Connected` e `10 / Settings — Preferences` — e corrige os overflows apontados acima.

A extração numérica é um snapshot anterior ao plugin; depois que o Figma permitir nova leitura, rode `fetch`/`build` para atualizar contagens e screenshots. Os seis frames criados pelo plugin já foram exportados manualmente para `assets/screens/` em 2x. Os frames `02`–`10` foram reexportados com alpha em 21/11/2026, refletindo o entorno transparente do app.

A identidade visual aprovada é a **03 — Uma de muitas**, documentada em [`assets/brand/`](./assets/brand/README.md), com os ícones de app e bandeja em `resources/`. O comparativo histórico está em [`assets/brand/options/`](./assets/brand/options/README.md); o Conceito 01 fica arquivado.

## Anotações

_(livre — não é sobrescrito)_

## Como atualizar

```sh
node "<skill-dir>/scripts/figma.mjs" fetch --url "<link do Figma>" --out "<esta pasta>"
node "<skill-dir>/scripts/figma.mjs" status --out "<esta pasta>"
node "<skill-dir>/scripts/figma.mjs" build --out "<esta pasta>"
```

## Changelog

<!-- fe:auto:start:changelog -->
_Nenhuma alteração registrada ainda._
<!-- fe:auto:end:changelog -->
