# AWA — Reestruturação visual V2

> **Status:** implementado em `main` desde 02/12/2026; **não publicado**. A v0.1.0 continua sendo o
> instalador vigente até o release da v0.2.0.
> **Data:** 27/11/2026 · rev. 04/12/2026 · **Base:** v0.1.0 (design V1 em [`docs/design-v0.1.0`](../design-v0.1.0/README.md)).
>
> Esta pasta é a fonte de verdade da V2, e a V2 **já está no código**: F1 a F6b entregues e F7 parcial
> (cascata como revelação por recorte; burst e piscada descartados com registro na seção 8). O que falta
> é dogfood e release, não implementação. As três telas definitivas estão em [`boards/`](boards/); o
> caminho explorado até chegar nelas está em [`archive/`](archive/).
>
> **Pasta:** `docs/design-v0.2.0` é o design da versão em desenvolvimento. `docs/design-v0.1.0` permanece
> como design publicado — regra em [`workflow.md`](../project/workflow.md) §7.

---

## 1. Resumo

> O parágrafo abaixo descreve o **antes**: o produto como estava na v0.1.0. A V2 já substituiu esse
> desenho no código; o texto permanece como registro do problema que motivou a mudança.

A V2 não redesenha o produto: redesenha a **presença** dele na tela. Hoje a barra é um card de 460×56
flutuando 20 px abaixo do topo, com título e contador disputando atenção, e uma janela que captura
clique em toda a sua área — inclusive onde o pixel é transparente.

A V2 troca isso por um **sinal mínimo**: um ponto de luz e o fio que o prende à borda da tela. O
contador, o título e o painel existem, mas a um clique. A barra passa a ser **encostada na borda**,
com âncora configurável (topo, esquerda ou direita), e não reage ao ponteiro — só a intenção.

---

## 2. Problema

1. **A barra atrapalha.** Vive de 4 a 60 px do topo, centralizada — a faixa das abas do navegador, do
   título+abas do IDE, da toolbar do Figma e da busca do Slack.
2. **A área clicável é a janela, não a pílula.** `transparent: true` não é janela vazada: o retângulo
   inteiro recebe o mouse, e não existe `setIgnoreMouseEvents` no projeto. São **25.760 px²**
   bloqueados no topo central.
3. **`alwaysOnTop` em `screen-saver`** mantém a barra acima da taskbar, mas não existe política para app em tela cheia.
4. **A barra lê como toast.** Quatro cantos arredondados, sombra em 360°, flutuando.
5. **O contador compete com o título.** Ambos em 14 px; o número — o que se olha de relance — não domina.

---

## 3. Decisões

| ID | Decisão | Por quê | Consequência |
| --- | --- | --- | --- |
| D-01 | Repouso = sinal mínimo (ponto + fio), sem texto | A pergunta em repouso é "está em foco?", não "há quanto tempo?" | Contador a um clique; área cai de 25.760 para 1.792 px² |
| D-02 | Interação só por clique, arrasto e teclado | Hover no topo é ativação acidental; `mousemove` contínuo custa repintura e `setBounds` | Nenhum estado depende da posição do cursor |
| D-03 | Barra encostada na borda, raio só no lado interno | Topo reto lê como chrome do sistema; card solto lê como notificação | `topOffset` 4; sombra descendente |
| D-04 | Âncora configurável: topo (padrão) e esquerda | Nenhuma borda é livre; navegador e IDE pedem lados opostos | Campo em Preferências; `anchor` na geometria |
| D-05 | Direita disponível, com aviso no texto de apoio | Scrollbar é o alvo mais usado da tela; esconder é pior que avisar | Recuo de 18 px quando `anchor = right` |
| D-06 | Superfície única (barra + painel) | Elimina a leitura de "dois objetos empilhados" | Gap 0, raio só nas pontas |
| D-07 | Contador herói quando visível | Mono tabular 22 px contra título 14 px | Só no painel |
| D-08 | Cor = estado; âmbar é o único acento quente de marca | Regra da marca em [`brand/README`](../design-v0.1.0/assets/brand/README.md) | Cores frias entram só como luz; vermelho de erro é exceção semântica, não acento |
| D-09 | Uma barra por monitor, âncora global | ADR 0002 já fixa barra por monitor; exceção por tela é custo sem demanda | Mudar a âncora move todas as barras |
| D-10 | O estado "compacto" foi eliminado | Ele existia para mostrar o contador no hover; sem hover, o clique já leva ao painel, onde o contador é herói | Dois estados interativos: sinal ↔ painel |
| D-11 | Aba Tasks = só a lista; contexto vai para Detalhes | A coluna lateral respondia a três perguntas ao mesmo tempo e metade era inventada | Lista em largura total; descrição, critérios e sessão em Detalhes |
| D-12 | Sem "meta" de tempo e sem dock de ícones | `FocusView` não tem `targetMs`; o dock duplicava as abas | Nenhum dos dois volta sem dado que os sustente |
| D-13 | Sem sessão, a janela se esconde | Um estado que comunica "nada" ocupa 2.184 px² e ainda era maior que o sinal ativo | `dorme` sai da geometria; restam `signal` e `panel` |
| D-14 | O hold de 900 ms sai | Conflita com o clique no mesmo alvo de 28 px e é indescobrível | Pausa vira botão no painel; abrir o painel é o preço de pausar |
| D-15 | O painel mostra o estado em texto | "Cor nunca é o único canal" e a matriz citava um rótulo que o desenho não tinha | Rótulo 9 px caps acima do título (`EM FOCO`) |
| D-16 | `alwaysOnTop` fica em `screen-saver` | No Windows, `floating`..`status` ficam **abaixo** da taskbar; `screen-saver` fica acima | Fullscreen vira limitação conhecida, não mitigação |
| D-17 | Altura do painel fixa em 588 | Altura dinâmica entra no cálculo de bounds e multiplica a matriz de teste | Rolagem interna para listas longas |
| D-18 | Sem sessão, atalho e bandeja abrem o painel | É a única superfície que ainda diz "escolha uma task" | `toggleBars` ganha um destino por contexto |

**Descartado:**

| Item | Motivo |
| --- | --- |
| Linha de progresso no contador | `FocusView` não tem `targetMs`; sem denominador é decoração |
| Hover para expandir / proximidade com física | Ativação acidental + `mousemove` + `setBounds` contínuos |
| Ponto seguindo o cursor | Repintura por evento em janela transparente |
| Geometria de notch | Não existe notch no Windows |
| Glass / blur | Artefato com janela transparente e `screen-saver` |
| Carinha antropomórfica | Envelhece rápido; marca sóbria |
| Segmentos de fila (3 de 7) | Mede tasks, não tempo; pergunta de retrospectiva |
| AppBar (`SHAppBarMessage`) | Quebra o "zero dependência nativa"; só se o dogfood pedir |

---

## 4. Estados e geometria

| Estado | Topo | Esquerda | Raio | Entrada |
| --- | --- | --- | --- | --- |
| Sinal | 64×28 | 28×88 | `0 0 10 10` / `0 10 10 0` | padrão, com sessão |
| Painel | 460×588 | 460×588 | `0 0 14 14` / `0 14 14 0` | clique ou arrasto |
| Aviso | painel + banner no topo | idem | idem | `hasWarnings` |

Sem sessão **não há estado de barra**: a janela fica oculta e o atalho/bandeja abre o painel (D-13,
D-18). O painel **não gira**: 460×588 cabe nas duas âncoras com o mesmo layout interno; só muda qual
borda é reta. Aviso deixou de ser uma barra âmbar de 56 px — virou banner dentro do painel, com o sinal
em vermelho.

`computeBarBounds` já centraliza pela largura; cada estado é um par de valores. Não há matemática nova
de posicionamento — só ramos por âncora.

---

## 5. Interação

| Entrada | Resultado | Regra |
| --- | --- | --- |
| Clique no sinal | sinal → painel | alvo mínimo 24×24 (sinal vertical tem 28×88) |
| Clique no X | painel → sinal | mesma transição, alvo explícito |
| Arrasto para dentro | expande proporcional ao curso | soltar antes da metade fecha |
| Esc | painel → sinal | devolve foco ao app anterior |
| Clique fora | painel → sinal | janela perde foco e recolhe |
| Enter/Espaço com foco | alterna | equivalente de teclado obrigatório |
| Botão de pausa no painel | pausa/retoma | D-14: é o único caminho para pausar |
| Atalho/bandeja sem sessão | abre o painel | D-18: não há sinal para clicar |

**Acessibilidade.** O sinal não carrega texto: `aria-label` completo ("AWA, em foco, #1234, 24:56") é
obrigatório, e o estado nunca pode depender só de cor. Primeira execução: uma pulsação única de 300 ms
ensina o alvo.

---

## 6. Posição

| Borda | Navegador | IDE | Figma | Veredito |
| --- | --- | --- | --- | --- |
| Topo | abas 40 px | título + abas 70 px | toolbar 48 px | padrão |
| Esquerda | livre | activity bar 48 px | layers 240 px | 2ª opção |
| Direita | scrollbar 17 px | minimapa + scroll | properties 240 px | com aviso |
| Base | status bar | status bar 22 px | zoom | fora (composer do Slack) |

Ver [`boards/03-configuracoes/board.png`](boards/03-configuracoes/board.png) para o controle em Preferências.

---

## 7. Telas

Três telas definitivas. O resto é histórico em [`archive/`](archive/).

| Tela | Arquivo | O que define |
| --- | --- | --- |
| Barra | [`boards/01-barra/board.png`](boards/01-barra/board.png) | sinal e painel nas duas âncoras; aba Tasks (lista + contador) e aba Detalhes (descrição, critérios, sessão) |
| Estados | [`boards/02-estados/board.png`](boards/02-estados/board.png) | foco, pausa, aviso, erro e concluído; matriz estado → sinal → painel |
| Configurações | [`boards/03-configuracoes/board.png`](boards/03-configuracoes/board.png) | Conexão e Preferências, com o bloco novo de posição |

---

## 8. Fatiamento em features

Cada fatia é um item de trabalho independente, na ordem abaixo. O estado de entrega está logo depois da
tabela.

| # | Fatia | Objetivo | Toca | Aceite | Risco |
| --- | --- | --- | --- | --- | --- |
| F1 | Geometria com modos | `signal`/`panel` e `anchor` em `computeBarBounds`; sem sessão, janela oculta | `windows/display-layout.ts`, `windows/config.ts` | testes unitários das 3 âncoras × 2 modos; nenhuma mudança visual | baixo |
| F2 | Contrato de modo | `setMode` substitui `setExpanded`; clique, Esc, clique-fora | `shared/contracts/awa-api.ts`, `main/ipc/*`, `bar-window.ts` | contrato testado; nenhum evento de mouse cruza o IPC; política de IPC inalterada | médio |
| F3 | Sinal mínimo | ponto + fio, respiração, cores de estado | `renderer/bar/components/*`, `bar.module.css` | `transform` só; `prefers-reduced-motion`; axe limpo | baixo |
| F4 | Hit-test por forma | **Resolvido pela geometria**: a janela é a forma visível, então não há área transparente capturando clique | — | `computeBarBounds('signal')` = 64×28 = bounds da janela; teste em `windows.test` | fechado |
| F5 | Superfície única | painel contínuo, contador 22 px, halo, pausa, banner; lista em largura total e detalhes em aba própria | `bar.module.css`, `compact-bar.tsx`, `expanded-panel.tsx`, `task-details.tsx` | sem mudança de contrato; screenshots antes/depois | baixo |
| F6 | Âncora + Preferências | campo `barAnchor`, validação, persistência, seletor | `shared/contracts/settings.ts`, `main/persistence/*`, `renderer/settings/*` | migração de schema; teste de persistência; troca sem reiniciar | médio |
| F7 | Personagem (parcial) | Cascata de troca de task como wipe + pop; burst de conclusão e piscada ociosa descartados | `renderer/bar/components/signal-bar.tsx`, CSS | animação one-shot de 420 ms; `prefers-reduced-motion` desliga; sem loop contínuo | baixo |

**Entrega em 02/12/2026:**

| Fatia | Estado |
| --- | --- |
| F1 geometria | ✅ PR #2 |
| F2a contrato de modo | ✅ PR #3 |
| F2b visibilidade por sessão | ✅ PR #4 |
| F3 sinal | ✅ PR #5 |
| F4 hit-test | ✅ fechada por geometria (PR #6): a janela é a forma, não há área transparente |
| F5 painel | ✅ PR #7 |
| F6a âncora de janela | ✅ PR #8 |
| F6b âncora em Preferências | ✅ PR #9 |
| F7 personagem | ⚠️ parcial — revelação por recorte; burst e piscada descartados |

O que falta não é implementação: é **dogfood** e **release da v0.2.0**.

**Dependências:** F1 → F2 → F3; F4 depende de F1 (precisa saber a forma); F5 posterior a F3; F6
independente de F4; F7 só depois do dogfood de F3–F6.

**Fora de escopo da V2:** AppBar, reação a tela cheia, âncora por monitor, som, temas claros.

**Personagem, decisão de 28/11:** a cascata de trilhas do símbolo não cabe numa janela de 64×28 —
qualquer movimento vertical é recortado. Ela virou um wipe do fio com pop do ponto, em 420 ms. O burst
de conclusão ficou de fora por custo/benefício e a piscada ociosa morreu com a D-13: sem sessão a janela
está oculta, então não há ponto na tela para piscar.

---

## 9. ADRs necessários

Dois registros precisam existir **antes** do código correspondente:

- **ADR-0010 — Modo de janela da barra.** Substitui `setExpanded(boolean)` por um modo de dois estados
  (`signal`, `panel`) mais a janela oculta sem sessão, define quem calcula bounds e por que o renderer
  não envia eventos de ponteiro.
- **ADR-0011 — Âncora e hit-test da barra.** Fixa a âncora configurável, o recuo da borda direita e a
  estratégia de `setIgnoreMouseEvents`, além de registrar por que AppBar foi rejeitado. Com a janela do
  tamanho da forma visível, a estratégia virou desnecessária e fica registrada como não usada.

A decisão D-01 (repouso sem contador) é de produto: cabe em [`brief.md`](../project/brief.md) ou num ADR
de UX, se o time quiser rastreabilidade.

---

## 10. Riscos e armadilhas

| Risco | Mitigação |
| --- | --- |
| O painel cobre 460×588 ao abrir | Sobreposição consentida: abre por clique, fecha com Esc/clique fora |
| Hover no topo ativa por acidente | Não existe hover; tudo é clique |
| Loop de animação a 120 Hz | Teto de 30 fps, pausa com janela oculta, só `transform` |
| `screen-saver` e tela cheia | O nível garante acima da taskbar, não acima de fullscreen exclusivo. Limitação conhecida; política de ocultar fica para a V2.1 |
| Multi-monitor com `topOffset` global | Aplicar sobre a *work area* do display escolhido, não da primária |
| Barra "desaparece" ao trocar de borda | Reposicionar na hora e manter o sinal visível durante a transição |

---

## 11. Anexos

**Telas definitivas** em [`boards/`](boards/):

| Board | Tema |
| --- | --- |
| [`01-barra`](boards/01-barra/board.png) | sinal e painel nas duas âncoras, fluxo, geometria |
| [`02-estados`](boards/02-estados/board.png) | os seis estados e a matriz de decisão |
| [`03-configuracoes`](boards/03-configuracoes/board.png) | Conexão e Preferências |

**Marca** em [`assets/brand/`](assets/brand/README.md) — a constelação, com duas densidades óticas (seis
pontos a partir de 64 px, três até 48 px), o tile do app e o glifo da bandeja. Prancha em
[`assets/brand/board.png`](assets/brand/board.png).

**Histórico** em [`archive/`](archive/) — oito boards de exploração, mantidos como registro do caminho,
não como referência de implementação:

`01-superficie-unica` · `02-encostada-no-topo` · `03-clique-e-repouso` · `04-pilula-de-repouso` ·
`05-o-ponto-que-anda` · `06-posicionamento` · `07-vertical` · `08-sinal-minimo`

Cada pasta tem `board.png` e `board.html`; o HTML é autocontido e regenera o PNG sem dependências, com
Edge headless:

```powershell
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
& $edge --headless=new --disable-gpu --hide-scrollbars --no-first-run `
  --force-device-scale-factor=2 --window-size=<largura>,<altura> `
  --user-data-dir="$env:TEMP\awa-shot" `
  --screenshot="board.png" "file:///<caminho>/board.html"
```

`--window-size` é em px CSS; o PNG sai ao dobro. A fonte usa Inter e JetBrains Mono quando instaladas,
com queda para Segoe UI e Cascadia Mono.

---

## 12. Como isso entra no fluxo

Cada fatia da seção 8 vira uma feature pelo fluxo de [`workflow.md`](../project/workflow.md): branch,
brief quando houver mudança de comportamento, ADR quando a decisão for durável, implementação, testes,
atualização do LLD dono e verificação. Este documento não substitui o LLD: F1 e F2 mexem em
[`lld/window-shortcut-manager.md`](../project/lld/window-shortcut-manager.md) e
[`lld/ipc-bridge.md`](../project/lld/ipc-bridge.md).
