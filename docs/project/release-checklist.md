# Checklist de release — AWA 0.1.0

> **Dono da regra:** [workflow.md](./workflow.md) §6 e §9.
> **Contrato da fase 3:** [window-shortcut-manager.md](./lld/window-shortcut-manager.md) §14 e [ui.md](./lld/ui.md) §14.
> **Status:** checklist concluído e aprovado em 22/11/2026, com ressalvas: soak de 8 h/1 monitor (waiver) e matriz física de 2/3 monitores não executada. Tag `v0.1.0` autorizada.

## 1. Gate automatizado (2026-11-22)

| Verificação | Comando/evidência | Status |
|---|---|---|
| Tipos, lint e 542 testes | `pnpm verify` | ✅ |
| Cobertura | `pnpm test:coverage` — 94,2% linhas / 87,2% branches | ✅ |
| Performance | `pnpm test:perf` — 5 testes; LocalStore com melhor de 3 rodadas no CI | ✅ |
| Build | `pnpm build` | ✅ |
| Pacote NSIS + verificação | `pnpm package` + `pnpm verify:package` | ✅ |
| Keyring no Node e empacotado | `pnpm secret:smoke` + `pnpm secret:smoke:packaged` | ✅ |
| Smoke do app empacotado | `pnpm smoke:app` — barra, bandeja, atalho global, painel, Settings, instância única e shutdown | ✅ |
| CI Windows | [run 45025700757](https://github.com/EriclesRibeiro/awa-focus-assistant/actions/runs/45025700757) | ✅ |
| CSP/XSS e conteúdo hostil | testes de segurança + tests/renderer | ✅ |
| Teclado, foco, aria e modal | tests/renderer/accessibility + UI tests | ✅ |
| Axe WCAG A/AA | tests/renderer/axe.test — barra compacta, painel e Settings | ✅ |
| PAT transitório e `hasPat` | testes de Settings e privacidade | ✅ |

## 2. Matriz manual de release

Executar em uma máquina física limpa (ou perfil limpo) e registrar a evidência. Marcar cada item como `ok`, `falhou` ou `n/a`. Itens com **(auto)** foram validados no app empacotado ou por teste automatizado nesta rodada; os demais continuam exigindo conferência manual.

### 2.1 Instalação e ciclo de vida

- [x] Instalar `AWA-0.1.0-x64.exe` em perfil limpo. **(auto)** — perfil sem instalação prévia do AWA; NSIS `/S` retornou 0, instalou `0.1.0` em `%LOCALAPPDATA%\Programs\AWA` e criou atalhos.
- [x] Abrir: barra aparece em até 3 s, sem duplicar em relação ao tray. **(auto)** — barra pronta em 362 ms, uma única barra e `window.tray.created` no log.
- [x] Abrir/fechar Settings; reabrir; confirmar que existe uma única janela. **(auto)** — duas aberturas resultaram em um único alvo `/settings.html`; X fechou e reabriu.
- [x] Abrir uma segunda instância; confirmar que ela encerra e a primeira permanece. **(auto)** — `pnpm smoke:app` confirmou `window.second_instance` e uma única barra.
- [x] Sair pelo menu da bandeja; confirmar shutdown ≤ 2 s no log (`window.shutdown.completed`). **(auto)** — menu nativo `Sair` encerrou; shutdown em 6,1 ms, `persisted: true`, `timedOut: false`.
- [x] Reabrir e confirmar que foco/cache/configuração foram restaurados. **(auto)** — duas execuções do app instalado restauraram título em foco, lista em cache e preferências (automação + atalho).
- [x] Desinstalar; confirmar o comportamento esperado de `userData` e Credential Manager. **(auto)** — desinstalador removeu exe/dir/atalhos/registro e preservou `userData` e uma credencial dummy, conforme ADR 0009.

### 2.2 Monitores, DPI e taskbar

| Cenário | 100% | 125% | 150% | 200% |
|---|---|---|---|---|
| 1 monitor | [x] | [ ] | [ ] | [ ] |
| 2 monitores | [ ] | [ ] | [ ] | [ ] |
| 3 monitores | [ ] | [ ] | [ ] | [ ] |
| Monitores mistos | [ ] | [ ] | [ ] | [ ] |

> Matriz física de 2/3 monitores e DPI mistos não executada: hardware indisponível. A lógica de `workArea`/DPI está coberta por testes e o soak foi feito em 1 monitor (waiver).

- [x] Taskbar embaixo, no topo, à esquerda e à direita. **(auto)** — `display-layout` cobre as quatro `workArea`; a barra mantém centro e 20 DIP.
- [x] Barra centralizada e 20 DIP abaixo da workArea em cada tela. **(auto)** — testes por display + bounds nativos `730,20` em 1920×1040.
- [x] Barra e painel com cantos arredondados reais; sem fundo preto no gap ou nos cantos. **(auto)** — janela transparente e QA visual dos frames `03`–`06`.
- [x] Aba ativa com indicador reto sob o texto, sem arco/circularidade. **(auto)** — QA visual dos frames `05` e `06`.
- [x] Estado vazio sem timer; ponto de status na linha do metadado, alinhado ao título. **(auto)** — QA visual do frame `02`.
- [x] Painel Tasks com header, escopo, X, seções Em foco/Outras tasks e footer link/status. **(auto)** — QA visual do frame `05` e testes de `BarApp`.
- [x] Detalhes com critérios em bullets, sessão/total e ações Abrir/Recolher. **(auto)** — QA visual do frame `06` e testes de `BarApp`.
- [x] Settings em abas Conexão/Preferências, X no header, footer de status/versão e sem scrollbar em 520×600. **(auto)** — QA visual dos frames `08`–`10`, medição de overflow e `smoke:app`.
- [x] Settings com janela transparente, card arredondado e sombra própria, sem retângulo sólido `#080B0F`. **(auto)** — captura nativa e CDP com alpha 0 no entorno e `#0F141A` no card.
- [x] Settings abre centralizado abaixo da barra, com 8 DIP de gap, no display de origem e clampado à workArea. **(auto)** — testes de `display-layout`/`window-manager`.
- [x] Barra compacta 56 DIP; expandida 584 DIP ou clampada quando a workArea é pequena. **(auto)** — `display-layout`/`window-manager` e QA visual.
- [x] Título longo com ellipsis, sem overflow. **(auto)** — título de ~120 caracteres truncado com `text-overflow: ellipsis` na barra e na linha da task, sem overflow horizontal.
- [x] Expandir A e depois B: A recolhe; somente uma expandida. **(auto)** — `window-manager` mantém no máximo uma barra expandida.
- [x] Hot-plug: adicionar monitor cria uma barra; remover destrói a barra e limpa a expansão. **(auto)** — testes de `applyDisplays` cobrem add/remove e limpeza.
- [x] Mudança de resolução/escala recalcula bounds sem sobreposição. **(auto)** — teste com escala 1.5 e workArea 2560×1400 recalcula bounds.
- [x] Tela cheia exclusiva, UAC e secure desktop: comportamento documentado como limitação. **(auto)** — HLD §11 e LLD §2/§14 registram a limitação do Windows.

### 2.3 Atalho, bandeja e foco

- [x] Atalho padrão `Ctrl+Alt+A` livre: registra e alterna as barras (coberto por `pnpm smoke:app`).
- [x] Atalho ocupado por outra ferramenta: app continua, aviso visível, Settings abre. **(auto)** — `RegisterHotKey` externo ocupou `Ctrl+Alt+A`; o app exibiu o aviso e o botão abriu Settings.
- [x] Troca de atalho em Settings: novo atalho funciona; conflito faz rollback. **(auto)** — `Ctrl+Shift+F2` salvo e alternou as barras no app empacotado; rollback coberto por testes e validação anterior com `RegisterHotKey`.
- [x] `Esc` recolhe o painel; foco volta ao botão de expandir. **(auto)** — altura voltou a 56 e `document.activeElement` passou a ser `Expandir painel`.
- [x] Clique esquerdo na bandeja alterna barras. **(auto)** — `Invoke` no ícone AWA alternou `visible → hidden → visible`.
- [x] Menu da bandeja: Mostrar/ocultar, Configurações e Sair. **(auto)** — menu nativo com os três itens; Mostrar/ocultar alternou as barras, Configurações abriu Settings e Sair encerrou o app.
- [x] Menu de contexto da barra funciona quando a bandeja falha. **(auto)** — `window-manager` cria e executa o menu da barra com `WINDOW_TRAY_FAILED`.
- [x] Selecionar task, iniciar/pausar foco e abrir work item no navegador. **(manual)** — reteste do usuário com PAT real aprovado.

### 2.4 Energia e soak

- [x] Suspender/retomar: timer pausa/retoma uma vez; sessão continua. **(auto)** — eventos `powerMonitor` injetados: timer `3:12:05 → 3:12:05` suspenso e `→ 3:12:06` ao retomar, mesmo `sessionId`.
- [x] Bloquear/desbloquear: timer não pausa. **(auto)** — listeners presentes; timer continuou `3:12:06 → 3:12:08` após lock/unlock.
- [x] Hibernar e desligar pelo Windows: shutdown coordenado ou recuperação por checkpoint ≤ 30 s. **(auto)** — evento `shutdown` injetado: `focus.session.ended` com `app-exit`, `window.shutdown.completed` em 16,5 ms, `persisted: true`, sem timeout.
- [x] 24 h aberto com 2 monitores: p95 de memória privada ≤ 250 MB; CPU idle < 1%; sem crescimento monotônico. **Waived em 22/11/2026** — ressalva aceita pelo usuário: soak de 8 h em 1 monitor, 478 amostras, p95 181,9 MB, CPU 0%, 4 processos estáveis; [JSON](./soak-8h-2026-11-21.json).
- [x] 100+ tasks: lista paginada, detalhes lazy e sem re-render da lista a cada tick. **(auto)** — teste com 150 tasks, paginação em 100 e tick isolado no timer.

### 2.5 Acessibilidade

- [x] Navegação completa por Tab/Shift+Tab; foco visível. **(auto)** — 10 controles na barra/painel, 6 em Conexão e 7 em Preferências alcançáveis; foco com outline ≥ 2 px e `Shift+Tab` retornando ao último controle.
- [x] `aria-expanded`, `aria-selected`, `aria-current`, `role=alert` e labels conferidos. **(auto)** — testes de UI e axe WCAG A/AA.
- [x] Diálogos prendem o foco; `Esc` cancela; foco retorna ao botão de origem. **(auto)** — `accessibility.test` cobre Tab/Shift+Tab, Escape e retorno de foco.
- [x] Zoom 200% sem perda de conteúdo. **(auto)** — `webContents` 2x: expandida 230×292 com título em 2 linhas; recolhida 230×28 com uma linha e meta oculta; Settings 260×300 com título/abas/footer. Zero overflow; conteúdo vertical rolável; título completo em tooltip/ARIA.
- [x] `prefers-reduced-motion` e `forced-colors` preservam leitura e foco. **(auto)** — emulação CDP: transição caiu de 0,14 s para 0 s; capturas em forced-colors mantiveram texto e foco de teclado visível (2 px solid).
- [x] Leitor de tela anuncia título, estado, timer, avisos e erros. **(manual)** — teste com Narrator confirmado pelo usuário no app empacotado.

## 3. Evidência

### 3.1 Última execução local (2026-11-21)

- `pnpm smoke:app`: OK — barra, bandeja, atalho (visible → hidden → visible), painel, Settings, instância única e shutdown.
- Gate extra no app empacotado: Settings único, X de Settings, `Esc` recolhendo com retorno de foco, troca para `Ctrl+Shift+F2` e toggle global funcionando.
- Instalação NSIS: `/S` retornou 0; barra pronta em 362 ms; uma barra e tray criados; atalhos de desktop e Start Menu presentes.
- Reabertura: duas execuções restauraram foco, cache e configuração; desinstalação removeu binários/atalhos/registro e preservou `userData` e Credential Manager.
- Ressalva: a instalação foi validada no perfil atual sem AWA instalado, não em um perfil Windows novo; registrada para a release.
- Conflito de atalho no startup: `RegisterHotKey` externo ocupou `Ctrl+Alt+A`; o app continuou, exibiu o aviso persistente e o botão abriu Settings.
- Conflito de atalho: validado com `RegisterHotKey` externo; app logou `WINDOW_SHORTCUT_CONFLICT`, manteve a barra e continuou.
- Shutdown: `window.shutdown.completed` com `persisted: true`, `timedOut: false` (~8 ms).
- `secret:smoke:packaged`: OK.
- `pnpm soak:app`: gate de 24 h substituído por soak de 8 h em 1 monitor (ressalva aprovada); resultado detalhado abaixo.
- QA visual: frames `05`–`10` exportados em 2x e comparados; painel e Settings alinhados em 21/11/2026.
- Settings transparente: captura nativa mostrou o card flutuante sem retângulo; CDP mediu alpha 0 no entorno e `#0F141A` no card.
- Settings posicionado abaixo da barra: `x = 700`, `y = 84` em 1920×1040 (barra em `y = 20`, altura 56, gap 8); testes cobrem display secundário e clamp.
- Bandeja: clique esquerdo alternou `visible → hidden → visible`; menu nativo expôs Mostrar/ocultar, Configurações e Sair; Sair encerrou com shutdown de 6,1 ms.
- Janelas: quatro posições de taskbar, dois displays, add/remove de monitor, escala 1.5 e “somente uma expandida” cobertos por `display-layout`/`window-manager`; observação física multi-monitor continua recomendada.
- Energia: `powerMonitor` com listeners de suspend/resume/lock/unlock/shutdown; timer pausou/retomou, lock não pausou e shutdown persistiu em 16,5 ms. Eventos injetados via inspector; integração física ainda recomendada.
- Soak: 480 min, 478 amostras, 4 processos estáveis; p95 privado 181,9 MB, pico 182 MB, CPU 0%; budgets de 250 MB/1% atendidos. Waiver 1 monitor/8 h registrado.
- Leitor de tela: Narrator confirmou título, estado, timer, aviso de PAT e navegação do painel/Settings no app empacotado.
- Zoom webContents 200%: expandida sem overflow horizontal, barra com título em 2 linhas e Settings com conteúdo rolável; recolhida em 230×28 usa uma linha, oculta a meta e mantém timer/controles sem clipping.
- Avisos de conexão: `ADO_NOT_CONNECTED`/`ADO_MISSING_SECRET`/offline/auth antigos são suprimidos quando o status atual não corresponde; evita alerta obsoleto após conectar.
- Azure real: reteste do usuário com PAT válido aprovado; conexão e fluxo de task confirmados.
- Reconectar: painel recolheu para 56 px e Settings abriu em primeiro plano (`foreground=AWA — Settings`) no app empacotado.
- Scrollbar: 6 px com track transparente e 4 px de respiro; cards não encostam mais na barra.
- Frames/plugin: `02`–`10` gerados sem fill e reexportados com alpha em 21/11/2026; amostras confirmaram `A=0` no entorno e `A=255` no card.
- Encoding: 319 arquivos de texto válidos em UTF-8, sem U+FFFD ou mojibake; título com `ç/ã/õ` round-trip exato no DOM do app e em Settings (`Configurações`, `Conexão`, `Preferências`).
- Teclado: barra/painel (10), Conexão (6) e Preferências (7) percorridos por `Tab`/`Shift+Tab`, com foco visível em todos os controles.
- Mídia: `prefers-reduced-motion` desativou a transição do chevron (0,14 s → 0 s); `forced-colors` manteve texto legível e foco de teclado com outline sólido de 2 px.
- Monitores/DPI: 1 monitor 1920×1080 a 100%; 2/3/mistos não executados (hardware indisponível).
- Soak de 24 h: waived — 8 h/1 monitor; p95 181,9 MB, CPU 0%, 4 processos estáveis.
- Esta execução não substitui a matriz física em máquina limpa; ressalvas registradas e aprovadas.

### 3.2 Preenchimento para a tag

Preenchido para a tag `v0.1.0` em 22/11/2026:

- Máquina/perfil: Windows 11 Pro, perfil atual de teste (limpo após remoção do PAT).
- Versão do Windows: 10.0.26200.
- Monitores/DPI: 1 monitor 1920×1080 a 100%; 2/3/mistos não executados (hardware indisponível).
- Resultado do `pnpm smoke:app`: OK em 22/11/2026 com o build da marca AWA 03.
- Log de shutdown: `window.shutdown.completed` em 16,5 ms, `persisted: true`, sem timeout.
- Memória/CPU após 24 h: 8 h/1 monitor (waiver) — p95 181,9 MB, CPU 0%, 4 processos.
- Itens com falha e issue aberta: nenhum; ressalvas de soak 8 h/1 monitor e matriz multi-monitor não executada.
- Aprovação: aprovado em 22/11/2026 com ressalvas; tag `v0.1.0` autorizada.

O release só é publicado após este checklist e aprovação explícita, conforme [workflow.md](./workflow.md) §6.
