# Método — engenharia de software assistida por IA

> **Status:** registro de prática, não paper. Números medidos em 06/12/2026.
> **Objeto de estudo:** o processo. O aplicativo é o veículo.

Este documento descreve como o AWA foi construído: quem decidiu o quê, quais artefatos cada etapa
produziu, quais guardrails impediram o caos e — a parte mais importante — o que deu errado e como cada
falha foi encontrada.

## 1. Tese e não-tese

**Tese.** É possível levar uma aplicação desktop do problema ao release usando agentes de código como
executores, desde que o humano permaneça dono do produto, da revisão e da validação, e que exista um
harness que transforme acordo em verificação executável.

**Não-tese.** Este estudo não afirma que:

- a IA trabalhou sozinha — ela não decide produto, não valida no sistema operacional e não assina release;
- o código está livre de erro — a seção 7 lista falhas reais que chegaram ao build;
- houve ganho de produtividade medido — a seção 9 declara o que não foi instrumentado;
- um modelo específico é melhor que outro — não houve benchmark.

## 2. Escopo e unidade de análise

| Item | Valor |
| --- | --- |
| Período | 20/11/2026 a 05/12/2026 |
| Produto | aplicativo Windows, Electron + React + TypeScript |
| Harness | OpenCode, com agentes de código e modelos distintos ao longo das fases |
| Unidade de análise | o processo de engenharia, não a aplicação |

O produto é real e está publicado: a v0.1.0 saiu em 22/11/2026 e a v0.2.0 está em `main`. Mas o que este
documento examina é **como** ele foi produzido.

## 3. Papéis

| Decisão | Humano | Agente |
| --- | --- | --- |
| Problema, escopo e critérios de sucesso | decide | pergunta e registra |
| Trade-offs de arquitetura | aprova | propõe e documenta em ADR |
| Design e identidade visual | escolhe entre opções | gera alternativas e pranchas |
| Brief, HLD, LLD, ADRs | revisa | escreve |
| Código e testes | revisa | escreve |
| Rodar typecheck, lint, testes, build | confia no gate | executa |
| Validar no Windows, no GitHub e no olho | **exclusivo** | não consegue |
| Release, versão e assinatura | decide | prepara o pacote |

A linha que separa os dois é constante: **o agente produz artefato; o humano produz julgamento.** Toda
falha da seção 7 nasceu de um julgamento que o agente não tinha como fazer.

## 4. O fluxo

Cada etapa tem entrada, artefato e gate. Nenhuma etapa é opcional porque "é só um detalhe".

| Etapa | Entrada | Artefato | Gate |
| --- | --- | --- | --- |
| Problema | ideia | [`brief.md`](brief.md) | revisão humana |
| Arquitetura | brief | [`hld.md`](hld.md) | revisão humana |
| Decisões duráveis | HLD | [`adr/`](../adr/README.md) | revisão humana |
| Design | brief + HLD | [`design-v0.2.0/`](../design-v0.2.0/README.md) | validação visual |
| Detalhe | HLD + ADRs | [`lld/`](lld/README.md) | revisão humana |
| Fatia | LLD + design | um PR | `Verify` no CI |
| Release | `main` | instalador | [`release-checklist.md`](release-checklist.md) |

Duas regras fizeram diferença:

1. **Um PR por intenção.** Nunca misturar correção com formatação, feature com refactor.
2. **Fatia pequena o bastante para caber num PR revisável** — a V2 foi fatiada em F1–F7 antes de qualquer
   linha de código.

Dos 19 PRs mergeados: **11 de feature, 4 de correção, 3 de documentação e 1 de CI**.

## 5. O harness

O que impediu o agente de "melhorar" o projeto por conta própria:

| Peça | Papel |
| --- | --- |
| [`AGENTS.md`](../../AGENTS.md) | contrato de entrada: ordem de leitura, invariantes, comandos |
| `.opencode/skills/` | fluxos operacionais: `/feature`, `/fix`, `/refactor`, `/review`, `/plan`, `/release`, `/commit` |
| Invariantes | main dono do estado; PAT só no keyring; conteúdo não confiável; sessões como fonte do tempo |
| `pnpm verify` | typecheck + lint + testes, sem warnings |
| `pnpm format:check` | formatação como gate, não como preferência |
| Branch protection | PR obrigatório, `Verify` obrigatório, sem bypass, force-push bloqueado |
| Secret scanning | push protection contra credencial acidental |
| Conventional Commits | histórico legível por humanos e por ferramentas |

Sem o harness, o agente produz código plausível. Com o harness, produz código **verificável** — e é essa
diferença que este estudo defende.

## 6. Evidências

| Métrica | Valor | O que prova |
| --- | --- | --- |
| Commits | 116 | trabalho incremental, não um dump |
| PRs mergeados | 19 | cada intenção passou por revisão e CI |
| Testes | 559 em 73 arquivos | verificação executável |
| Cobertura | 93,7% statements · 86,9% branches | comportamento exercitado, inclusive ramos |
| ADRs | 11 | decisão durável tem registro e contexto |
| Documentos | 39 arquivos `.md` em `docs/` | documentação como artefato de primeira classe |
| Código | ~15.984 linhas em 156 arquivos | escala de aplicação real, não protótipo |
| Design | 3 boards definitivos + 8 de exploração | o caminho descartado também foi preservado |

Números crescem; o valor está na ordem de grandeza, não na casa decimal.

## 7. Registro de falhas

Cada linha abaixo é um defeito que **chegou ao build** e foi encontrado por uso humano, não por teste
automático. É a seção que dá sentido ao resto do documento.

| Falha | Como apareceu | Causa raiz | Correção | Mudança de processo |
| --- | --- | --- | --- | --- |
| Painel abria com 28 px | uso real, com movimento reduzido e âncora lateral | regra de âncora tinha especificidade maior que o reset de `prefers-reduced-motion` | repetir os seletores de âncora no reset | matriz de estados visuais por âncora × preferência |
| Linha azul entre badges | leitura do README no GitHub | o espaço em branco dentro do `<a>` ganhava o sublinhado do link | `<a><img></a>` colado | validar no renderizador de destino, não em preview local |
| Ícone antigo na barra de tarefas | uso real no Windows | shell guarda ícone por caminho do executável; AUMID de dev igual ao da instalação | ícone explícito na janela, `SHChangeNotify` no instalador, AUMID `.dev` | validar no build empacotado, não no dev |
| Preview "arredondado" que era quadrado | comparação com o GitHub | o CSS da prévia local não existe no GitHub; o badge era `flat-square` | trocar para `flat` | preview local não é evidência |

### Decisões validadas com teste, não com opinião

Nem tudo foi erro. Três decisões só fecharam porque foram testadas:

- **Tom da bandeja:** branco sumia na barra clara, tinta sumia na escura. Cinza médio foi o único que
  sobreviveu aos dois fundos.
- **Densidade ótica da marca:** seis pontos a partir de 64 px, três até 48 px — abaixo disso o ponto menor
  cai para menos de um pixel.
- **Personagem da V2:** burst de conclusão e piscada ociosa foram descartados com registro, não por
  preferência.

## 8. Limites observados

O agente não consegue:

- **ver o sistema operacional** — ícone de bandeja, barra de tarefas, DPI real;
- **ver o renderizador de destino** — GitHub, SmartScreen, instalador;
- **julgar gosto** — a escolha da marca passou por cinco rodadas de opções até o humano decidir;
- **decidir produto** — o que entra, o que sai e o que é sucesso;
- **assumir responsabilidade** — release, credencial e suporte.

Cada limite virou um **loop humano obrigatório**. O método não elimina esses loops; ele os torna
explícitos.

## 9. Custo

O que **não** foi instrumentado: tokens, tempo por tarefa, custo por PR, número de iterações por artefato.
Essa é uma limitação declarada do estudo — sem ela, qualquer comparação de produtividade seria opinião.

O que é observável:

- 4 dos 19 PRs foram correções; **2 delas nasceram de uso real**, não de revisão de código;
- o design passou por 8 boards de exploração antes dos 3 definitivos;
- a marca passou por 5 opções abstratas, 4 derivadas do app e 4 refinamentos antes da escolha;
- a V2 foi fatiada em 7 grupos de features, com 1 fatia entregue parcialmente e registrada como tal.

## 10. Como reproduzir

O mínimo para outra pessoa repetir o método:

1. **Contrato de agente** — um `AGENTS.md` com ordem de leitura, invariantes e comandos.
2. **Artefatos antes do código** — brief, arquitetura e decisões existem antes da primeira linha.
3. **Gate único e obrigatório** — um comando que roda typecheck, lint e testes, e que o CI exige.
4. **Um PR por intenção** — com mensagem que explica o porquê, não o quê.
5. **Branch protection sem bypass** — inclusive para o dono.
6. **Registro de falhas desde o primeiro dia** — sem ele, o estudo vira marketing.
7. **Loop humano declarado** — saber o que o agente não pode validar e onde você precisa olhar.

## 11. O que eu faria diferente

- **Validar no build empacotado desde a primeira fatia.** Ícone, instalador e SmartScreen só aparecem no
  pacote; o dev esconde esses problemas.
- **Capturar demo e screenshot antes do release.** O produto descreve a interface e não a mostra.
- **Harness visual para âncoras e `prefers-reduced-motion`.** O bug do painel era previsível por matriz.
- **Instrumentar custo desde o início.** Sem número, a seção 9 fica qualitativa.
- **Escrever o registro de falhas durante o projeto**, não no fim — a memória do "como descobri" se perde.

---

## Anexo — os 19 PRs até 05/12/2026

| # | Título |
| --- | --- |
| 1 | `docs(design): name design folders after the version` |
| 2 | `feat(windows): compute bar bounds per mode and anchor` |
| 3 | `feat(ipc): replace setExpanded with setMode` |
| 4 | `feat(windows): hide the bar when there is no session` |
| 5 | `feat(ui): render the bar as a light point and thread` |
| 6 | `fix(ui): drop the shadow the signal window clips` |
| 7 | `feat(ui): restyle the panel with state, timer and docked edge` |
| 8 | `feat(windows): make the bar anchor configurable` |
| 9 | `feat(settings): let the user pick the bar anchor` |
| 10 | `ci(harness): run performance only on manual and tags` |
| 11 | `fix(ui): round the inner edge for side anchors and drop the tab hover` |
| 12 | `feat(focus): pause and resume the session from the panel` |
| 13 | `feat(ui): animate the lane swap when the task changes` |
| 14 | `feat(ui): keep the lane swap across the panel open and close` |
| 15 | `feat(ui): reveal the panel by clipping from the signal edge` |
| 16 | `docs(design): mark V2 as implemented but not released` |
| 17 | `docs(brand): constellation as V2 mark and README restructured` |
| 18 | `fix(bar): keep the panel open with reduced motion on side anchors` |
| 19 | `fix(windows): window icon from app.ico and shell refresh on install` |
