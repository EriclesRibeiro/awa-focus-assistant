# Checklist de release — AWA 0.1.0

> **Dono da regra:** [workflow.md](./workflow.md) §6 e §9.
> **Contrato da fase 3:** [window-shortcut-manager.md](./lld/window-shortcut-manager.md) §14 e [ui.md](./lld/ui.md) §14.
> **Status:** implementação e gate automatizado concluídos; matriz manual pendente.

## 1. Gate automatizado (2026-11-20)

| Verificação | Comando/evidência | Status |
|---|---|---|
| Tipos, lint e 532 testes | `pnpm verify` | ✅ |
| Cobertura | `pnpm test:coverage` — 94,0% linhas / 87,1% branches | ✅ |
| Performance | `pnpm test:perf` — 5 testes; LocalStore com melhor de 3 rodadas no CI | ✅ |
| Build | `pnpm build` | ✅ |
| Pacote NSIS + verificação | `pnpm package` + `pnpm verify:package` | ✅ |
| Keyring no Node e empacotado | `pnpm secret:smoke` + `pnpm secret:smoke:packaged` | ✅ |
| Smoke do app empacotado | `pnpm smoke:app` — barra, bandeja, atalho global, painel, Settings, instância única e shutdown | ✅ |
| CI Windows | [run 44836621437](https://github.com/EriclesRibeiro/awa-focus-assistant/actions/runs/44836621437) | ✅ |
| CSP/XSS e conteúdo hostil | testes de segurança + tests/renderer | ✅ |
| Teclado, foco, aria e modal | tests/renderer/accessibility + UI tests | ✅ |
| Axe WCAG A/AA | tests/renderer/axe.test — barra compacta, painel e Settings | ✅ |
| PAT transitório e `hasPat` | testes de Settings e privacidade | ✅ |

## 2. Matriz manual pendente

Executar em uma máquina física limpa (ou perfil limpo) e registrar a evidência. Marcar cada item como `ok`, `falhou` ou `n/a`.

### 2.1 Instalação e ciclo de vida

- [ ] Instalar `AWA-0.1.0-x64.exe` em perfil limpo.
- [ ] Abrir: barra aparece em até 3 s, sem duplicar em relação ao tray.
- [ ] Abrir/fechar Settings; reabrir; confirmar que existe uma única janela.
- [ ] Abrir uma segunda instância; confirmar que ela encerra e a primeira permanece.
- [ ] Sair pelo menu da bandeja; confirmar shutdown ≤ 2 s no log (`window.shutdown.completed`).
- [ ] Reabrir e confirmar que foco/cache/configuração foram restaurados.
- [ ] Desinstalar; confirmar o comportamento esperado de `userData` e Credential Manager.

### 2.2 Monitores, DPI e taskbar

| Cenário | 100% | 125% | 150% | 200% |
|---|---|---|---|---|
| 1 monitor | [ ] | [ ] | [ ] | [ ] |
| 2 monitores | [ ] | [ ] | [ ] | [ ] |
| 3 monitores | [ ] | [ ] | [ ] | [ ] |
| Monitores mistos | [ ] | [ ] | [ ] | [ ] |

- [ ] Taskbar embaixo, no topo, à esquerda e à direita.
- [ ] Barra centralizada e 20 DIP abaixo da workArea em cada tela.
- [ ] Barra e painel com cantos arredondados reais; sem fundo preto no gap ou nos cantos.
- [ ] Aba ativa com indicador reto sob o texto, sem arco/circularidade.
- [ ] Estado vazio sem timer; ponto de status na linha do metadado, alinhado ao título.
- [ ] Painel Tasks com header, escopo, X, seções Em foco/Outras tasks e footer link/status.
- [ ] Detalhes com critérios em bullets, sessão/total e ações Abrir/Recolher.
- [ ] Settings em abas Conexão/Preferências, X no header, footer de status/versão e sem scrollbar em 520×600.
- [ ] Barra compacta 56 DIP; expandida 584 DIP ou clampada quando a workArea é pequena.
- [ ] Título longo com ellipsis, sem overflow.
- [ ] Expandir A e depois B: A recolhe; somente uma expandida.
- [ ] Hot-plug: adicionar monitor cria uma barra; remover destrói a barra e limpa a expansão.
- [ ] Mudança de resolução/escala recalcula bounds sem sobreposição.
- [ ] Tela cheia exclusiva, UAC e secure desktop: comportamento documentado como limitação.

### 2.3 Atalho, bandeja e foco

- [x] Atalho padrão `Ctrl+Alt+A` livre: registra e alterna as barras (coberto por `pnpm smoke:app`).
- [ ] Atalho ocupado por outra ferramenta: app continua, aviso visível, Settings abre.
- [ ] Troca de atalho em Settings: novo atalho funciona; conflito faz rollback.
- [ ] `Esc` recolhe o painel; foco volta ao botão de expandir.
- [ ] Clique esquerdo na bandeja alterna barras.
- [ ] Menu da bandeja: Mostrar/ocultar, Configurações e Sair.
- [ ] Menu de contexto da barra funciona quando a bandeja falha.
- [ ] Selecionar task, iniciar/pausar foco e abrir work item no navegador.

### 2.4 Energia e soak

- [ ] Suspender/retomar: timer pausa/retoma uma vez; sessão continua.
- [ ] Bloquear/desbloquear: timer não pausa.
- [ ] Hibernar e desligar pelo Windows: shutdown coordenado ou recuperação por checkpoint ≤ 30 s.
- [ ] 24 h aberto com 2 monitores: p95 de memória privada ≤ 250 MB; CPU idle < 1%; sem crescimento monotônico. Executar com `pnpm soak:app` e anexar o JSON.
- [ ] 100+ tasks: lista paginada, detalhes lazy e sem re-render da lista a cada tick.

### 2.5 Acessibilidade

- [ ] Navegação completa por Tab/Shift+Tab; foco visível.
- [ ] `aria-expanded`, `aria-selected`, `aria-current`, `role=alert` e labels conferidos.
- [ ] Diálogos prendem o foco; `Esc` cancela; foco retorna ao botão de origem.
- [ ] Zoom 200% sem perda de conteúdo.
- [ ] `prefers-reduced-motion` e `forced-colors` preservam leitura e foco.
- [ ] Leitor de tela anuncia título, estado, timer, avisos e erros.

## 3. Evidência

### 3.1 Última execução local (2026-11-21)

- `pnpm smoke:app`: OK — barra, bandeja, atalho (visible → hidden → visible), painel, Settings, instância única e shutdown.
- Conflito de atalho: validado com `RegisterHotKey` externo; app logou `WINDOW_SHORTCUT_CONFLICT`, manteve a barra e continuou.
- Shutdown: `window.shutdown.completed` com `persisted: true`, `timedOut: false` (~8 ms).
- `secret:smoke:packaged`: OK.
- `pnpm soak:app`: script validado em execução de 2 min (p95 ~214 MB privados, CPU ~0%, 5 processos); o soak de 24 h continua pendente.
- QA visual: frames `05`–`10` exportados em 2x e comparados; painel e Settings alinhados em 21/11/2026.
- Monitores/DPI: não executado — apenas 1 monitor em 100%.
- Soak de 24 h: pendente.
- Esta execução não substitui a matriz em máquina limpa.

### 3.2 Preenchimento para a tag

Preencher no PR/tag de release:

- Máquina/perfil:
- Versão do Windows:
- Monitores/DPI:
- Resultado do `pnpm smoke:app`:
- Log de shutdown:
- Memória/CPU após 24 h:
- Itens com falha e issue aberta:
- Aprovação:

O release só é publicado após este checklist e aprovação explícita, conforme [workflow.md](./workflow.md) §6.
