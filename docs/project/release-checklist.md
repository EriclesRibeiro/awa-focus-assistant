# Checklist de release â€” AWA 0.1.0

> **Dono da regra:** [workflow.md](./workflow.md) Â§6 e Â§9.
> **Contrato da fase 3:** [window-shortcut-manager.md](./lld/window-shortcut-manager.md) Â§14 e [ui.md](./lld/ui.md) Â§14.
> **Status:** implementaÃ§Ã£o e gate automatizado concluÃ­dos; restam monitores/DPI, bandeja, energia/soak, Azure real e leitor de tela na matriz manual.

## 1. Gate automatizado (2026-11-20)

| VerificaÃ§Ã£o | Comando/evidÃªncia | Status |
|---|---|---|
| Tipos, lint e 539 testes | `pnpm verify` | âœ… |
| Cobertura | `pnpm test:coverage` â€” 94,2% linhas / 87,2% branches | âœ… |
| Performance | `pnpm test:perf` â€” 5 testes; LocalStore com melhor de 3 rodadas no CI | âœ… |
| Build | `pnpm build` | âœ… |
| Pacote NSIS + verificaÃ§Ã£o | `pnpm package` + `pnpm verify:package` | âœ… |
| Keyring no Node e empacotado | `pnpm secret:smoke` + `pnpm secret:smoke:packaged` | âœ… |
| Smoke do app empacotado | `pnpm smoke:app` â€” barra, bandeja, atalho global, painel, Settings, instÃ¢ncia Ãºnica e shutdown | âœ… |
| CI Windows | [run 44926376454](https://github.com/EriclesRibeiro/awa-focus-assistant/actions/runs/44926376454) | âœ… |
| CSP/XSS e conteÃºdo hostil | testes de seguranÃ§a + tests/renderer | âœ… |
| Teclado, foco, aria e modal | tests/renderer/accessibility + UI tests | âœ… |
| Axe WCAG A/AA | tests/renderer/axe.test â€” barra compacta, painel e Settings | âœ… |
| PAT transitÃ³rio e `hasPat` | testes de Settings e privacidade | âœ… |

## 2. Matriz manual pendente

Executar em uma mÃ¡quina fÃ­sica limpa (ou perfil limpo) e registrar a evidÃªncia. Marcar cada item como `ok`, `falhou` ou `n/a`. Itens com **(auto)** foram validados no app empacotado ou por teste automatizado nesta rodada; os demais continuam exigindo conferÃªncia manual.

### 2.1 InstalaÃ§Ã£o e ciclo de vida

- [x] Instalar `AWA-0.1.0-x64.exe` em perfil limpo. **(auto)** â€” perfil sem instalaÃ§Ã£o prÃ©via do AWA; NSIS `/S` retornou 0, instalou `0.1.0` em `%LOCALAPPDATA%\Programs\AWA` e criou atalhos.
- [x] Abrir: barra aparece em atÃ© 3 s, sem duplicar em relaÃ§Ã£o ao tray. **(auto)** â€” barra pronta em 362 ms, uma Ãºnica barra e `window.tray.created` no log.
- [x] Abrir/fechar Settings; reabrir; confirmar que existe uma Ãºnica janela. **(auto)** â€” duas aberturas resultaram em um Ãºnico alvo `/settings.html`; X fechou e reabriu.
- [x] Abrir uma segunda instÃ¢ncia; confirmar que ela encerra e a primeira permanece. **(auto)** â€” `pnpm smoke:app` confirmou `window.second_instance` e uma Ãºnica barra.
- [ ] Sair pelo menu da bandeja; confirmar shutdown â‰¤ 2 s no log (`window.shutdown.completed`).
- [x] Reabrir e confirmar que foco/cache/configuraÃ§Ã£o foram restaurados. **(auto)** â€” duas execuÃ§Ãµes do app instalado restauraram tÃ­tulo em foco, lista em cache e preferÃªncias (automaÃ§Ã£o + atalho).
- [x] Desinstalar; confirmar o comportamento esperado de `userData` e Credential Manager. **(auto)** â€” desinstalador removeu exe/dir/atalhos/registro e preservou `userData` e uma credencial dummy, conforme ADR 0009.

### 2.2 Monitores, DPI e taskbar

| CenÃ¡rio | 100% | 125% | 150% | 200% |
|---|---|---|---|---|
| 1 monitor | [ ] | [ ] | [ ] | [ ] |
| 2 monitores | [ ] | [ ] | [ ] | [ ] |
| 3 monitores | [ ] | [ ] | [ ] | [ ] |
| Monitores mistos | [ ] | [ ] | [ ] | [ ] |

- [ ] Taskbar embaixo, no topo, Ã  esquerda e Ã  direita.
- [ ] Barra centralizada e 20 DIP abaixo da workArea em cada tela.
- [x] Barra e painel com cantos arredondados reais; sem fundo preto no gap ou nos cantos. **(auto)** â€” janela transparente e QA visual dos frames `03`â€“`06`.
- [x] Aba ativa com indicador reto sob o texto, sem arco/circularidade. **(auto)** â€” QA visual dos frames `05` e `06`.
- [x] Estado vazio sem timer; ponto de status na linha do metadado, alinhado ao tÃ­tulo. **(auto)** â€” QA visual do frame `02`.
- [x] Painel Tasks com header, escopo, X, seÃ§Ãµes Em foco/Outras tasks e footer link/status. **(auto)** â€” QA visual do frame `05` e testes de `BarApp`.
- [x] Detalhes com critÃ©rios em bullets, sessÃ£o/total e aÃ§Ãµes Abrir/Recolher. **(auto)** â€” QA visual do frame `06` e testes de `BarApp`.
- [x] Settings em abas ConexÃ£o/PreferÃªncias, X no header, footer de status/versÃ£o e sem scrollbar em 520Ã—600. **(auto)** â€” QA visual dos frames `08`â€“`10`, mediÃ§Ã£o de overflow e `smoke:app`.
- [x] Settings com janela transparente, card arredondado e sombra prÃ³pria, sem retÃ¢ngulo sÃ³lido `#080B0F`. **(auto)** â€” captura nativa e CDP com alpha 0 no entorno e `#0F141A` no card.
- [x] Settings abre centralizado abaixo da barra, com 8 DIP de gap, no display de origem e clampado Ã  workArea. **(auto)** â€” testes de `display-layout`/`window-manager`.
- [x] Barra compacta 56 DIP; expandida 584 DIP ou clampada quando a workArea Ã© pequena. **(auto)** â€” `display-layout`/`window-manager` e QA visual.
- [x] TÃ­tulo longo com ellipsis, sem overflow. **(auto)** â€” tÃ­tulo de ~120 caracteres truncado com `text-overflow: ellipsis` na barra e na linha da task, sem overflow horizontal.
- [ ] Expandir A e depois B: A recolhe; somente uma expandida.
- [ ] Hot-plug: adicionar monitor cria uma barra; remover destrÃ³i a barra e limpa a expansÃ£o.
- [ ] MudanÃ§a de resoluÃ§Ã£o/escala recalcula bounds sem sobreposiÃ§Ã£o.
- [ ] Tela cheia exclusiva, UAC e secure desktop: comportamento documentado como limitaÃ§Ã£o.

### 2.3 Atalho, bandeja e foco

- [x] Atalho padrÃ£o `Ctrl+Alt+A` livre: registra e alterna as barras (coberto por `pnpm smoke:app`).
- [x] Atalho ocupado por outra ferramenta: app continua, aviso visÃ­vel, Settings abre. **(auto)** â€” `RegisterHotKey` externo ocupou `Ctrl+Alt+A`; o app exibiu o aviso e o botÃ£o abriu Settings.
- [x] Troca de atalho em Settings: novo atalho funciona; conflito faz rollback. **(auto)** â€” `Ctrl+Shift+F2` salvo e alternou as barras no app empacotado; rollback coberto por testes e validaÃ§Ã£o anterior com `RegisterHotKey`.
- [x] `Esc` recolhe o painel; foco volta ao botÃ£o de expandir. **(auto)** â€” altura voltou a 56 e `document.activeElement` passou a ser `Expandir painel`.
- [ ] Clique esquerdo na bandeja alterna barras.
- [ ] Menu da bandeja: Mostrar/ocultar, ConfiguraÃ§Ãµes e Sair.
- [x] Menu de contexto da barra funciona quando a bandeja falha. **(auto)** â€” `window-manager` cria e executa o menu da barra com `WINDOW_TRAY_FAILED`.
- [ ] Selecionar task, iniciar/pausar foco e abrir work item no navegador.

### 2.4 Energia e soak

- [ ] Suspender/retomar: timer pausa/retoma uma vez; sessÃ£o continua.
- [ ] Bloquear/desbloquear: timer nÃ£o pausa.
- [ ] Hibernar e desligar pelo Windows: shutdown coordenado ou recuperaÃ§Ã£o por checkpoint â‰¤ 30 s.
- [ ] 24 h aberto com 2 monitores: p95 de memÃ³ria privada â‰¤ 250 MB; CPU idle < 1%; sem crescimento monotÃ´nico. Executar com `pnpm soak:app` e anexar o JSON.
- [x] 100+ tasks: lista paginada, detalhes lazy e sem re-render da lista a cada tick. **(auto)** â€” teste com 150 tasks, paginaÃ§Ã£o em 100 e tick isolado no timer.

### 2.5 Acessibilidade

- [x] NavegaÃ§Ã£o completa por Tab/Shift+Tab; foco visÃ­vel. **(auto)** â€” 10 controles na barra/painel, 6 em ConexÃ£o e 7 em PreferÃªncias alcanÃ§Ã¡veis; foco com outline â‰¥ 2 px e `Shift+Tab` retornando ao Ãºltimo controle.
- [x] `aria-expanded`, `aria-selected`, `aria-current`, `role=alert` e labels conferidos. **(auto)** â€” testes de UI e axe WCAG A/AA.
- [x] DiÃ¡logos prendem o foco; `Esc` cancela; foco retorna ao botÃ£o de origem. **(auto)** â€” `accessibility.test` cobre Tab/Shift+Tab, Escape e retorno de foco.
- [ ] Zoom 200% sem perda de conteÃºdo.
- [x] `prefers-reduced-motion` e `forced-colors` preservam leitura e foco. **(auto)** â€” emulaÃ§Ã£o CDP: transiÃ§Ã£o caiu de 0,14 s para 0 s; capturas em forced-colors mantiveram texto e foco de teclado visÃ­vel (2 px solid).
- [ ] Leitor de tela anuncia tÃ­tulo, estado, timer, avisos e erros.

## 3. EvidÃªncia

### 3.1 Ãšltima execuÃ§Ã£o local (2026-11-21)

- `pnpm smoke:app`: OK â€” barra, bandeja, atalho (visible â†’ hidden â†’ visible), painel, Settings, instÃ¢ncia Ãºnica e shutdown.
- Gate extra no app empacotado: Settings Ãºnico, X de Settings, `Esc` recolhendo com retorno de foco, troca para `Ctrl+Shift+F2` e toggle global funcionando.
- InstalaÃ§Ã£o NSIS: `/S` retornou 0; barra pronta em 362 ms; uma barra e tray criados; atalhos de desktop e Start Menu presentes.
- Reabertura: duas execuÃ§Ãµes restauraram foco, cache e configuraÃ§Ã£o; desinstalaÃ§Ã£o removeu binÃ¡rios/atalhos/registro e preservou `userData` e Credential Manager.
- Ressalva: a instalaÃ§Ã£o foi validada no perfil atual sem AWA instalado, nÃ£o em um perfil Windows novo; repetir em mÃ¡quina limpa antes da tag.
- Conflito de atalho no startup: `RegisterHotKey` externo ocupou `Ctrl+Alt+A`; o app continuou, exibiu o aviso persistente e o botÃ£o abriu Settings.
- Conflito de atalho: validado com `RegisterHotKey` externo; app logou `WINDOW_SHORTCUT_CONFLICT`, manteve a barra e continuou.
- Shutdown: `window.shutdown.completed` com `persisted: true`, `timedOut: false` (~8 ms).
- `secret:smoke:packaged`: OK.
- `pnpm soak:app`: script validado em execuÃ§Ã£o de 2 min (p95 ~214 MB privados, CPU ~0%, 5 processos); o soak de 24 h continua pendente.
- QA visual: frames `05`â€“`10` exportados em 2x e comparados; painel e Settings alinhados em 21/11/2026.
- Settings transparente: captura nativa mostrou o card flutuante sem retÃ¢ngulo; CDP mediu alpha 0 no entorno e `#0F141A` no card.
- Settings posicionado abaixo da barra: `x = 700`, `y = 84` em 1920Ã—1040 (barra em `y = 20`, altura 56, gap 8); testes cobrem display secundÃ¡rio e clamp.
- Frames/plugin: `02`â€“`10` agora sÃ£o gerados sem fill; os PNGs em `assets/screens` ainda sÃ£o da exportaÃ§Ã£o anterior e precisam ser reexportados com alpha.
- Encoding: 319 arquivos de texto vÃ¡lidos em UTF-8, sem U+FFFD ou mojibake; tÃ­tulo com `Ã§/Ã£/Ãµ` round-trip exato no DOM do app e em Settings (`ConfiguraÃ§Ãµes`, `ConexÃ£o`, `PreferÃªncias`).
- Teclado: barra/painel (10), ConexÃ£o (6) e PreferÃªncias (7) percorridos por `Tab`/`Shift+Tab`, com foco visÃ­vel em todos os controles.
- MÃ­dia: `prefers-reduced-motion` desativou a transiÃ§Ã£o do chevron (0,14 s â†’ 0 s); `forced-colors` manteve texto legÃ­vel e foco de teclado com outline sÃ³lido de 2 px.
- Monitores/DPI: nÃ£o executado â€” apenas 1 monitor em 100%.
- Soak de 24 h: pendente.
- Esta execuÃ§Ã£o nÃ£o substitui a matriz em mÃ¡quina limpa.

### 3.2 Preenchimento para a tag

Preencher no PR/tag de release:

- MÃ¡quina/perfil:
- VersÃ£o do Windows:
- Monitores/DPI:
- Resultado do `pnpm smoke:app`:
- Log de shutdown:
- MemÃ³ria/CPU apÃ³s 24 h:
- Itens com falha e issue aberta:
- AprovaÃ§Ã£o:

O release sÃ³ Ã© publicado apÃ³s este checklist e aprovaÃ§Ã£o explÃ­cita, conforme [workflow.md](./workflow.md) Â§6.
