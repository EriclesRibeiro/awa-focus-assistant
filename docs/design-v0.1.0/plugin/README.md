# Plugin local — AWA New Concept Builder

Plugin de desenvolvimento para terminar o novo conceito **sem consumir o limite do Figma MCP** e sem precisar de assinatura paga.

## O que ele faz

Na página **`AWA — New Concept`** do arquivo `AWA Focus Assistant - Concept`:

- corrige a largura do total nas linhas de task (evita `3:12` / `:04` em duas linhas);
- corrige a largura da mensagem/ação dos banners (evita o texto estourar à direita);
- reconstrói o board `01 / Components` com o alinhamento certo e o ícone de aviso na barra offline;
- recria as três barras (`02`–`04`);
- cria os seis frames restantes:
  - `05 / Panel — Tasks`
  - `06 / Panel — Details`
  - `07 / Panel — Warning`
  - `08 / Settings — Connection`
  - `09 / Settings — Connected`
  - `10 / Settings — Preferences`.

Ele **não toca** em `00 / Foundations` nem no título da página. É idempotente: pode ser rodado de novo; ele remove e recria apenas os frames que ele mesmo gerencia.

## Como rodar

1. Abra o **Figma desktop** (o plugin de desenvolvimento não roda no navegador).
2. Abra o arquivo `AWA Focus Assistant - Concept`.
3. Menu **Plugins → Development → Import plugin from manifest…**
4. Selecione `docs/design-v0.1.0/plugin/manifest.json`.
5. Rode **Plugins → Development → AWA New Concept Builder**.
6. Ao terminar, a viewport vai para `05 / Panel — Tasks`.

Não há acesso à rede, não há dependências e não há custo de MCP.

## Exportar os frames para a documentação

Depois de rodar o plugin, exporte os seis frames para `docs/design-v0.1.0/assets/screens/` em **PNG 2x**. Selecione o **frame** (não o grupo interno) e mantenha o fundo/margens do frame. Os frames `02`–`10` são criados **sem fill de fundo** (xadrez no Figma); exporte com transparência (PNG-24/alpha), mantendo apenas o card/barra e a sombra.

| Frame | Arquivo esperado |
|---|---|
| `05 / Panel — Tasks` | `05-panel-tasks--<node-id>.png` |
| `06 / Panel — Details` | `06-panel-details--<node-id>.png` |
| `07 / Panel — Warning` | `07-panel-warning--<node-id>.png` |
| `08 / Settings — Connection` | `08-settings-connection--<node-id>.png` |
| `09 / Settings — Connected` | `09-settings-connected--<node-id>.png` |
| `10 / Settings — Preferences` | `10-settings-preferences--<node-id>.png` |

O sufixo `--<node-id>` é opcional. Para obtê-lo, use **Copy link to selection** e troque `:` por `-` no nome. Os frames de painel têm 480×620 e os de Settings 520×600; em 2x, os PNGs ficam com 960×1240 e 1040×1200. Como os frames não têm fill, o PNG deve ter alpha 0 no entorno; o card/barra permanece opaco.

## Se o Figma reclamar do `id`

O `manifest.json` usa um `id` local. Se a sua versão do Figma recusar, crie um plugin em branco em **Plugins → Development → New Plugin**, substitua o `code.js` gerado pelo arquivo desta pasta e rode. O código não depende do id.

## O que conferir depois

- A barra offline deve mostrar o triângulo âmbar antes do timer.
- O banner “Sem conexão…” deve caber em uma linha de ação (“Tentar novamente”) sem cortar.
- As linhas de task devem mostrar o total completo (`1:24:10`, `3:12:04`).
- O board `01 / Components` não deve ter nada cortado na borda inferior/direita.
- Os painéis devem abrir com a barra em cima e o painel abaixo, sem sobreposição.
- O header do painel deve mostrar título, escopo e X; a aba ativa usa uma linha reta.
- O footer do painel deve mostrar link e status; Details mostra sessão/total e ações.
- Settings deve abrir em Conexão com abas, formulário, footer `AWA … · Windows` e sem barra de rolagem em 520×600.
- O entorno da barra/painel e do Settings deve ser transparente (xadrez no Figma), sem retângulo `#080B0F`; o card mantém `#0F141A`, borda e sombra.

Se algo falhar, o plugin mostra a mensagem no canto inferior direito; copie a mensagem e me envie.
