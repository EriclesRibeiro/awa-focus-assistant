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

Ele **não toca** em `00 / Foundations`, no título da página nem na `Page 1` do modelo antigo. É idempotente: pode ser rodado de novo; ele remove e recria apenas os frames que ele mesmo gerencia.

## Como rodar

1. Abra o **Figma desktop** (o plugin de desenvolvimento não roda no navegador).
2. Abra o arquivo `AWA Focus Assistant - Concept`.
3. Menu **Plugins → Development → Import plugin from manifest…**
4. Selecione `docs/design-new/plugin/manifest.json`.
5. Rode **Plugins → Development → AWA New Concept Builder**.
6. Ao terminar, a viewport vai para `05 / Panel — Tasks`.

Não há acesso à rede, não há dependências e não há custo de MCP.

## Se o Figma reclamar do `id`

O `manifest.json` usa um `id` local. Se a sua versão do Figma recusar, crie um plugin em branco em **Plugins → Development → New Plugin**, substitua o `code.js` gerado pelo arquivo desta pasta e rode. O código não depende do id.

## O que conferir depois

- A barra offline deve mostrar o triângulo âmbar antes do timer.
- O banner “Sem conexão…” deve caber em uma linha de ação (“Tentar novamente”) sem cortar.
- As linhas de task devem mostrar o total completo (`1:24:10`, `3:12:04`).
- O board `01 / Components` não deve ter nada cortado na borda inferior/direita.
- Os painéis devem abrir com a barra em cima e o painel abaixo, sem sobreposição.

Se algo falhar, o plugin mostra a mensagem no canto inferior direito; copie a mensagem e me envie.
