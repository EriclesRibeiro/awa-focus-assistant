# LOW-LEVEL DESIGN (LLD): Window & Shortcut Manager

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Baseline compartilhado:** [README](./README.md)
> **Depende de:** [Focus & Timer Engine](./focus-timer-engine.md), [Persistence](./persistence.md), [IPC Bridge](./ipc-bridge.md), [Logger](./logging.md)

## 1. Escopo e baseline

Este documento cobre o **Window & Shortcut Manager**: criação e posicionamento das barras por monitor, always-on-top, expansão, mostrar/ocultar, atalho global, bandeja, janela de Settings, instância única, eventos de display e ciclo de vida do app (incluindo suspensão e encerramento).

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| FR-2 | Uma barra always-on-top por monitor; atalho global para mostrar/ocultar todas |
| FR-9 | Instância única; foco e janelas não duplicam |
| FR-10 | Bandeja, menu, janela de Settings e reconfiguração do atalho |
| NFR-1 | Janelas pré-criadas; mostrar/ocultar sem recriar; alvo ≤ 150 ms p95 |
| NFR-2 | Um renderer leve por display; Settings sob demanda; sem polling; ticks suspensos quando oculto |
| NFR-3 | Barras visíveis ≤ 3 s com cache; rede nunca bloqueia a exibição |
| NFR-8 | Bounds em DIP; recriação em hot-plug; matriz de DPI |
| NFR-5 | `contextIsolation`, `sandbox`, CSP, navegação bloqueada e permissões negadas |
| ADR-0002 | Uma janela de barra por monitor |
| ADR-0008 | Suspensão/retomada repassadas ao Focus |

**Critérios de aceite:**

1. Há exatamente uma barra por display no startup e após hot-plug.
2. Nenhuma barra rouba foco ao ser exibida; `showInactive` é usado.
3. Mostrar/ocultar não recria janelas e ocorre em ≤ 150 ms p95.
4. O atalho global alterna todas as barras; se o registro falhar, o app continua e mostra um aviso explícito.
5. Expandir uma barra não replica o painel nas outras; no máximo uma barra fica expandida.
6. A janela de Settings é única; abrir de novo foca a existente.
7. Uma segunda instância encerra sem tocar no store nem criar janelas.
8. Fechar pelo menu/botão encerra a sessão do Focus, faz flush e libera o atalho.
9. Suspender/retomar o Windows chega ao Focus exatamente uma vez; lock não pausa.
10. Um crash de renderer de barra não derruba o app; a janela é recriada.
11. Nenhum log contém título, descrição, PAT ou caminho completo.
12. O app inicia e mostra a barra com cache mesmo sem rede.

**Fora do escopo:**

- Componentes React, layout da barra e formulários (`ui.md`).
- Regras de negócio do timer, cache, transição e autenticação (fases 1 e 2).
- Autostart com o Windows (fora da v1).
- Assinatura, auto-update e instalador (ADR-0009).

**Limitações conhecidas e aceitas:**

- Barra não aparece sobre jogos em tela cheia exclusiva, UAC/secure desktop ou telas bloqueadas pelo Windows (HLD §11).
- Em desktops virtuais do Windows, a janela pertence ao desktop em que foi criada; o Electron não oferece fixação nativa em todos os desktops. A barra é recuperável pelo atalho/bandeja no desktop atual. Testar e documentar; não é requisito da v1.
- Não há pausa por inatividade; lock de tela não pausa o timer ([ADR-0008](../../adr/0008-semantica-do-timer-de-foco.md)).

## 2. Convenções

- `src/main/windows` não importa React; usa `BrowserWindow`, `screen`, `globalShortcut`, `Tray` e `powerMonitor` por portas finas.
- Todas as medidas de janela são em **DIP**. Nunca usar pixels físicos manualmente.
- Barras são pré-criadas, `show: false`, e exibidas com `showInactive()`.
- A barra é frameless, centralizada no topo da **workArea**, com **460 DIP** de largura e **56 DIP** de altura compacta; o painel expandido mantém 460 DIP e soma 520 DIP abaixo da barra (total 584 DIP).
- No máximo uma barra expandida por vez; expandir outra recolhe a anterior.
- O estado de visibilidade/expansão é efêmero e não persiste.
- O atalho global é registrado no main; a UI de Settings só envia a combinação.
- Instância única é adquirida antes de abrir o store; o `LocalStore` recebe `exclusive: true`.
- Nenhuma janela carrega conteúdo remoto; a política de segurança da IPC é aplicada a cada uma.
- O app não encerra quando todas as janelas são fechadas; ele vive na bandeja até “Sair”.
- O encerramento tem orçamento de 2 s; se estourar, `app.exit(0)` e o próximo início recupera do checkpoint.

## 3. Estrutura de módulos

```text
src/main/windows/
├── window-manager.ts        # fachada: start, toggle, expand, settings, shutdown
├── bar-window.ts            # uma janela de barra e seu ciclo de vida
├── settings-window.ts       # janela única de Settings
├── display-layout.ts        # bounds, workArea, DPI e hot-plug
├── shortcut-manager.ts      # registro, validação e troca do atalho
├── tray-manager.ts          # ícone, menu e fallback
├── app-menu.ts              # menu de contexto da barra e menu da aplicação
├── single-instance.ts       # requestSingleInstanceLock e second-instance
├── lifecycle.ts             # startup, powerMonitor e shutdown coordenado
├── ports.ts                 # WindowFactory, ScreenPort, ShortcutPort, TrayPort, AppPort
└── errors.ts                # WindowError e códigos
src/shared/domain/window.ts  # tipos de display, bounds e atalho
```

| Módulo | Propósito |
|---|---|
| `window-manager.ts` | Orquestra barras, Settings, bandeja e atalho; porta de entrada do bootstrap/IPC |
| `bar-window.ts` | Encapsula `BrowserWindow`, bounds, show/hide, expand/collapse e crash de renderer |
| `settings-window.ts` | Cria/foca/fecha a janela de Settings, registrada como papel `settings` |
| `display-layout.ts` | Calcula bounds por display e reage a add/remove/metrics |
| `shortcut-manager.ts` | Valida, registra, troca e libera o atalho global |
| `tray-manager.ts` | Cria o ícone e o menu; fallback se a bandeja falhar |
| `app-menu.ts` | Menu de contexto da barra e remoção do menu padrão |
| `single-instance.ts` | Garante uma única instância antes do store |
| `lifecycle.ts` | Ordem de startup, eventos de energia e shutdown |
| `ports.ts` | Isola Electron e permite testes sem janelas reais |

## 4. Classes e módulos

```mermaid
classDiagram
  class WindowManager {
    -bars: Map~string, BarWindow~
    -settings: SettingsWindow | null
    -expandedDisplayId: string | null
    -barsVisible: boolean
    +start(configuredShortcut) Promise~void~
    +toggleBars() void
    +setExpanded(displayId, expanded) void
    +changeShortcut(accelerator) Promise~void~
    +openSettings() void
    +onSecondInstance() void
    +applyDisplays(displays) void
    +shutdown() Promise~void~
  }
  class BarWindow {
    -displayId: string
    -window: BrowserWindow
    -expanded: boolean
    +create() Promise~void~
    +showInactive() void
    +hide() void
    +setExpanded(expanded, bounds) void
    +setBounds(bounds) void
    +destroy() void
    +isDestroyed() boolean
  }
  class SettingsWindow {
    +openOrFocus() void
    +close() void
    +destroy() void
  }
  class DisplayLayout {
    +compute(display, expanded) WindowBounds
    +sort(displays) DisplayInfo[]
    +diff(current, next) DisplayDiff
  }
  class ShortcutManager {
    -current: string | null
    +register(accelerator) void
    +change(next) Promise~void~
    +unregister() void
    +validate(accelerator) boolean
  }
  class TrayManager {
    +create() void
    +updateMenu() void
    +destroy() void
  }
  class ShutdownCoordinator {
    -running: boolean
    +run() Promise~void~
  }
  class WindowFactory {
    <<interface>>
    +createBar(options) BrowserWindow
    +createSettings(options) BrowserWindow
  }
  class ScreenPort {
    <<interface>>
    +getAllDisplays() DisplayInfo[]
    +getPrimaryDisplay() DisplayInfo
    +on(event, cb) void
  }
  class ShortcutPort {
    <<interface>>
    +register(accelerator, cb) boolean
    +unregister(accelerator) void
    +unregisterAll() void
  }
  class TrayPort {
    <<interface>>
    +create(icon) Tray
  }
  WindowManager --> BarWindow
  WindowManager --> SettingsWindow
  WindowManager --> DisplayLayout
  WindowManager --> ShortcutManager
  WindowManager --> TrayManager
  WindowManager --> ShutdownCoordinator
  WindowManager --> WindowFactory
  WindowManager --> ScreenPort
  ShortcutManager --> ShortcutPort
  TrayManager --> TrayPort
  BarWindow --> WindowFactory
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `WindowManager` | Fachada das janelas e do atalho | Facade/Mediator | FR-2, FR-10, NFR-1, NFR-8 |
| `BarWindow` | Ciclo de uma barra | Adapter | FR-2, NFR-1, NFR-2 |
| `SettingsWindow` | Janela única de Settings | Singleton | FR-10 |
| `DisplayLayout` | Geometria por display | Policy | NFR-8 |
| `ShortcutManager` | Atalho global e conflito | State | FR-2, FR-10 |
| `TrayManager` | Bandeja e menu | Facade | FR-10 |
| `ShutdownCoordinator` | Encerramento ordenado | Coordinator | NFR-7, FR-4 |
| `WindowFactory` | Criação de janelas | Factory | NFR-9 |
| `ScreenPort`/`ShortcutPort`/`TrayPort` | Portas Electron | Port | NFR-9 |

### 4.1 Decisões de janela

| Item | Decisão | Motivo |
|---|---|---|
| Barra | `frame: false`, `transparent: true`, `resizable: false`, `movable: false`, `skipTaskbar: true`, `alwaysOnTop: true`, `hasShadow: true`, `thickFrame: false` | Barra flutuante com cantos arredondados reais; `backgroundColor: '#00000000'` e body transparente deixam a workArea aparecer nos cantos e no gap do painel |
| Sempre no topo | `setAlwaysOnTop(true, 'screen-saver')` | Fica acima da maioria das janelas; limitação em fullscreen exclusivo documentada |
| Exibição | `showInactive()` | Não rouba foco do editor |
| Altura compacta | `56` DIP | Título, estado, timer e botões do design aprovado |
| Altura expandida | `584` DIP (barra 56 + gap 8 + painel 520), clamp `[264, workArea.height − 20]` | Painel de lista/detalhes sem cobrir a tela inteira |
| Largura | `460` DIP, centralizada | Barra flutuante discreta; não ocupa a largura do monitor |
| Posição | `x = workArea.x + (workArea.width − 460) / 2`, `y = workArea.y + 20` | Centralizada, com respiro de 20 DIP no topo; respeita a taskbar |
| Settings | `520 × 600`, `frame: false`, `transparent: true`, `backgroundColor: '#00000000'`, `hasShadow: false`, frame próprio sem barra nativa, header arrastável e X de fechar, `resizable: false` | Card arredondado com sombra CSS; o entorno de 20 px é transparente, como a barra, sem retângulo sólido |
| Posição do Settings | Centralizado abaixo da barra do display de origem, com `8` DIP de gap e clamp na `workArea` | Mantém o Settings próximo da barra, como o painel expandido; abre no monitor correto |
| Renderer | `bar.html` e `settings.html`; `preload/index.js`; partição `awa-ui` | Dois bundles; Settings fora do renderer da barra |
| Tema | Dark-only (`#080B0F` / `#0F141A` / `#141B23`, acento `#7CC7FF`) | Design aprovado para a V1; sem tema claro |
| Partição | `awa-ui` (não persistente) | Sem cookies/cache remoto; isolamento do renderer |
| DevTools | Apenas em dev | Reduz superfície em produção |

## 5. Contratos de API

### 5.1 `WindowManager` — contrato interno

```ts
export interface WindowManager {
  /** Cria barras, bandeja e atalho; assume IPC e store já prontos. */
  start(configuredShortcut: string | null): Promise<void>;
  /** Alterna todas as barras; não recria janelas. */
  toggleBars(): void;
  /** Expande/recolhe a barra do display; no máximo uma expandida. */
  setExpanded(displayId: string, expanded: boolean): void;
  /** Valida e registra o novo atalho com rollback; a persistência é do IPC/store. */
  changeShortcut(accelerator: string): Promise<void>;
  /** Abre ou foca a janela de Settings. */
  openSettings(): void;
  /** Segunda instância: mostra barras e foca Settings se já estiver aberta. */
  onSecondInstance(): void;
  /** Aplica um novo conjunto de displays (hot-plug/DPI). */
  applyDisplays(displays: readonly DisplayInfo[]): void;
  /** Encerra janelas, bandeja e atalho. */
  shutdown(): Promise<void>;
}
```

- **Auth:** apenas o main. A IPC chama `setExpanded`/`openSettings` via portas; o renderer não cria janelas.
- **Idempotência:** `toggleBars` alterna; `setExpanded` com o mesmo estado é no-op; `openSettings` foca a existente; `shutdown` é idempotente.
- **Erros:** `WindowError` com `WINDOW_*`; falha de uma barra não derruba as outras.
- **Paginação/rate limit:** não se aplica. Eventos de display são debounced (250 ms).

### 5.2 `BarWindow` — geometria e estados

```ts
export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayInfo {
  id: string;
  workArea: WindowBounds;
  scaleFactor: number;
  primary: boolean;
}

export interface BarEntry {
  displayId: string;
  windowId: number;       // webContents.id
  expanded: boolean;
  visible: boolean;
}
```

- **Bounds:** `x = workArea.x + (workArea.width − 460) / 2`, `y = workArea.y + 20`, `width = 460`, `height = 56 | expandedHeight`.
- **Expandido:** `expandedHeight = clamp(584, 264, workArea.height − 20)`; se `workArea.height < 284`, a barra expandida usa o espaço disponível e o conteúdo rola.
- **DIP:** todos os valores em DIP; `scaleFactor` só para log/diagnóstico.
- **Idempotência:** `setBounds` com os mesmos valores é seguro.
- **Erros:** se `setBounds` falhar (display removido no meio), ignora e agenda reconciliação.

### 5.3 `ShortcutManager` (atalho global)

```ts
export interface ShortcutManager {
  /** Registra o atalho inicial; falha vira WINDOW_SHORTCUT_CONFLICT, não exceção fatal. */
  register(accelerator: string): void;
  /** Troca com rollback para o anterior se o novo estiver ocupado. */
  change(next: string): Promise<void>;
  unregister(): void;
  validate(accelerator: string): boolean;
}
```

- **Default:** `CommandOrControl+Alt+A` (`Ctrl+Alt+A` no Windows).
- **Validação:** 2–5 partes separadas por `+`; pelo menos um modificador; uma tecla não modificadora; 1–64 caracteres; rejeita reservados (`Alt+F4`, `CommandOrControl+Alt+Delete`, `Super+L`) e strings vazias.
- **Conflito:** `globalShortcut.register` devolve `false` ou lança; o `change` restaura o atalho anterior e devolve `WINDOW_SHORTCUT_CONFLICT`.
- **Persistência:** o atalho efetivo é gravado em `config.globalShortcut` pelo `settings:save`; `null` usa o default.
- **Falha no startup:** mantém as barras visíveis, registra `window.shortcut.failed` e publica um aviso persistente com ação de abrir Settings.
- **Rate limit:** uma troca por vez (in-flight); a UI desabilita o botão durante a gravação.

### 5.4 Bandeja e menu

| Item | Ação | Atalho/observação |
|---|---|---|
| Ícone da bandeja | Clique esquerdo alterna barras | Tooltip fixo `AWA` (sem título) |
| “Mostrar/ocultar barras” | `toggleBars()` | Mesma ação do atalho global |
| “Configurações” | `openSettings()` | Foca a janela existente |
| “Sair” | `app.quit()` | Passa pelo shutdown coordenado |
| Menu de contexto da barra | Configurações / Mostrar-ocultar / Sair | Fallback se a bandeja falhar |

- **Ícone:** `resources/tray.ico` (16–256 px, PNG dentro de ICO); fallback para `tray.png`; se ambos falharem, `WINDOW_TRAY_FAILED` e o menu de contexto da barra continua disponível.
  No app empacotado, o ícone é incluído em `extraResources` e resolvido por `process.resourcesPath`; em dev, pelo caminho do repositório. O `electron-builder` deve falhar o build se o ícone não existir.
- **Menu da aplicação:** `Menu.setApplicationMenu(null)`; a barra e Settings não têm menu nativo.
- **Labels:** pt-BR; sem títulos de work item.

### 5.5 Integração com IPC

| Evento/canal | Origem | Ação no Window Manager |
|---|---|---|
| Registro de janela | `WindowRegistry.register(webContents.id, 'bar', displayId)` | Associa a barra ao display |
| `bar:setExpanded` | IPC (bar) | `setExpanded(displayId, expanded)`; depois o IPC dispara refresh/onUserInteraction |
| `bar:openSettings` | IPC (bar) | `openSettings()` |
| `settings:state`/`bar:state` | IPC publisher | Não passa pelo Window Manager |
| `bar:setExpanded` com janela destruída | IPC | `WINDOW_NOT_FOUND` |
| `app:quit` (interno) | Menu/tray | `app.quit()` |

- O `displayId` vem do registry, nunca do payload do renderer.
- O Window Manager não conhece Focus/Gateway; o IPC orquestra `refresh`/`onUserInteraction` após o resize.

### 5.6 Startup e shutdown

**Ordem de startup:**

```text
singleInstanceLock
  → logger
  → store.load
  → focus.restore (snapshot inicial)
  → ipc.register (handlers + registry)
  → windowManager.start(config.globalShortcut) (barras + settings registry + tray + shortcut)
  → mostrar barras (showInactive; ready-to-show ou 3 s)
  → gateway.activate + refresh (assíncrono)
  → marcos de startup no log
```

- A barra é exibida com o cache e o foco restaurado; a rede roda depois.
- Se `ready-to-show` não disparar em 3 s, a barra é exibida mesmo assim com o background; o renderer recupera o estado via `bar:getState`.
- O atalho é registrado antes da exibição para que o usuário possa ocultar imediatamente.

**Ordem de shutdown:**

```text
before-quit (preventDefault uma vez)
  → ipc.stop (rejeita comandos novos)
  → focus.shutdown (encerra sessão; commit)
  → gateway.shutdown (aborta requests; limpa PAT em memória)
  → store.close (flush)
  → logger.close (flush)
  → globalShortcut.unregisterAll
  → tray.destroy
  → app.exit(0)
```

- Orçamento total de 2 s; se estourar, `app.exit(0)`; o próximo início recupera do checkpoint (≤ 30 s).
- `powerMonitor.on('shutdown')` (Windows): `event.preventDefault()` uma vez, executa o mesmo fluxo e encerra; o orçamento evita bloquear o desligamento.
- `window-all-closed`: no-op; o app continua na bandeja.
- `before-quit` é idempotente: uma flag evita reentrada.

## 6. Modelo de dados

Não há persistência nova. O atalho efetivo vive em `config.globalShortcut` ([Persistence](./persistence.md)).

```mermaid
erDiagram
  WINDOW_MANAGER ||--o{ BAR_ENTRY : "mantém"
  WINDOW_MANAGER ||--o| SETTINGS_WINDOW : "mantém"
  WINDOW_MANAGER ||--o| SHORTCUT_STATE : "registra"
  BAR_ENTRY ||--|| DISPLAY : "associa"
  BAR_ENTRY {
    string displayId
    int windowId
    boolean expanded
    boolean visible
  }
  SETTINGS_WINDOW {
    int windowId
    boolean open
  }
  SHORTCUT_STATE {
    string accelerator
    string status
  }
  DISPLAY {
    string id
    int x
    int y
    int width
    int height
    number scaleFactor
  }
```

| Estrutura | Campos | Retenção |
|---|---|---|
| `BarEntry` | `displayId`, `windowId`, `expanded`, `visible` | Até o display ser removido/quit |
| `SettingsWindow` | `windowId`, `open` | Até fechar |
| `ShortcutState` | `accelerator`, `status` (`registered`/`conflict`) | Sessão |
| `DisplayInfo` | `id`, `workArea`, `scaleFactor`, `primary` | Sessão |
| `StartupTimeline` | marcos e `elapsedMs` | Sessão (log) |

**Invariantes:**

| ID | Invariante | Violação |
|---|---|---|
| W-1 | Uma barra por display | `applyDisplays` cria/remove para igualar o conjunto |
| W-2 | No máximo uma barra expandida | Expandir outra recolhe a anterior |
| W-3 | Barras ocultas não recebem tick | Registry marca `visible=false`; IPC filtra |
| W-4 | Settings é única | `openOrFocus` reutiliza a existente |
| W-5 | Nenhuma janela é criada antes do lock | `single-instance` falha antes do store |
| W-6 | Shutdown não reentra | Flag `quitting` |
| W-7 | Bounds sempre dentro da workArea | Clamp em `compute` |
| W-8 | Atalho efetivo é único | Registro/rollback |

## 7. Máquinas de estado

### 7.1 Aplicação

```mermaid
stateDiagram-v2
  [*] --> Starting
  Starting --> Running: barras visíveis + IPC pronto
  Running --> ShuttingDown: Sair/power shutdown
  ShuttingDown --> Exited: flush ≤ 2 s
  ShuttingDown --> Exited: timeout
  Exited --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Starting` | lock falha | `Exited` | Não | Segunda instância encerra |
| `Starting` | pronto | `Running` | Não | Mostra barras |
| `Running` | `Sair` | `ShuttingDown` | Não | Inicia flush |
| `Running` | segundo `Sair` | `ShuttingDown` | Sim | Ignora (flag) |
| `ShuttingDown` | timeout | `Exited` | Não | `app.exit(0)` |
| `Exited` | comando | — | Sim | Ignora |

### 7.2 Barra

```mermaid
stateDiagram-v2
  [*] --> Creating
  Creating --> Ready: ready-to-show | timeout 3 s
  Ready --> Visible: showInactive
  Visible --> Hidden: toggle/hide
  Hidden --> Visible: toggle/showInactive
  Visible --> Expanded: setExpanded(true)
  Expanded --> Visible: setExpanded(false)
  Expanded --> Hidden: toggle/hide (recolhe)
  Ready --> Destroyed: display removido/quit
  Visible --> Destroyed: display removido/quit
  Hidden --> Destroyed: display removido/quit
  Expanded --> Destroyed: display removido/quit
  Destroyed --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Creating` | `ready-to-show` | `Ready` | Não | Agenda `showInactive` |
| `Creating` | timeout 3 s | `Ready` | Não | Mostra com background |
| `Ready` | `show` | `Visible` | Não | `showInactive` |
| `Visible` | `hide` | `Hidden` | Não | `hide`; recolhe |
| `Hidden` | `show` | `Visible` | Não | `showInactive` |
| `Visible` | `expand` | `Expanded` | Não | Aumenta bounds; recolhe outra |
| `Expanded` | `collapse` | `Visible` | Não | Restaura 56 DIP |
| `Expanded` | `expand` | `Expanded` | Sim, idempotente | No-op |
| `Destroyed` | qualquer | — | Sim | Ignora; remove do mapa |

### 7.3 Atalho

```mermaid
stateDiagram-v2
  [*] --> Unregistered
  Unregistered --> Registered: register ok
  Unregistered --> Conflict: register falha
  Registered --> Registered: change ok
  Registered --> Conflict: change falha + rollback falha
  Registered --> Registered: change falha + rollback ok
  Conflict --> Registered: novo atalho ok
  Registered --> Unregistered: shutdown
  Conflict --> Unregistered: shutdown
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Unregistered` | `register` ok | `Registered` | Não | Atalho ativo |
| `Unregistered` | `register` falha | `Conflict` | Não | Aviso; app continua |
| `Registered` | `change` ok | `Registered` | Não | Persiste |
| `Registered` | `change` falha | `Registered` | Não | Rollback + `WINDOW_SHORTCUT_CONFLICT` |
| `Registered` | `change` falha e rollback falha | `Conflict` | Não | Aviso; escolher outro |
| `Conflict` | `change` ok | `Registered` | Não | Limpa aviso |
| Qualquer | `shutdown` | `Unregistered` | Não | `unregisterAll` |

## 8. Fluxos detalhados

### 8.1 Startup e primeira exibição

```mermaid
sequenceDiagram
  participant A as app
  participant G as SingleInstance
  participant B as Bootstrap
  participant W as WindowManager
  participant I as IPC
  A->>G: requestSingleInstanceLock
  alt lock ok
    G-->>A: exclusive
    A->>B: whenReady
    B->>B: logger + store.load + focus.restore
    B->>I: register handlers/registry
    B->>W: start(configuredShortcut)
    W->>W: create bars (show:false) + tray + shortcut
    W->>I: registry bar/settings
    W->>W: showInactive (ready-to-show | 3s)
    B->>B: gateway.activate + refresh (async)
  else lock falha
    G-->>A: quit
  end
```

### 8.2 Mostrar/ocultar todas as barras

```mermaid
sequenceDiagram
  participant U as Usuário
  participant S as ShortcutManager
  participant W as WindowManager
  participant B as Barras
  participant I as IPC
  U->>S: atalho global
  S->>W: toggleBars()
  alt visíveis
    W->>W: recolhe expandida; barsVisible=false
    W->>B: hide()
    W->>I: registry.visible=false
  else ocultas
    W->>W: barsVisible=true
    W->>B: showInactive()
    W->>I: registry.visible=true; publica snapshot
  end
```

- Nenhuma janela é recriada; o custo é `hide`/`showInactive`.
- Ao reexibir, a barra volta compacta; o painel expandido não reaparece sozinho.

### 8.3 Expandir/recolher

```mermaid
sequenceDiagram
  participant U as Barra
  participant I as IPC
  participant W as WindowManager
  participant B as BarWindow
  participant G as Gateway
  U->>I: bar:setExpanded(true)
  I->>W: setExpanded(displayId, true)
  W->>W: recolhe outra expandida (se houver)
  W->>B: setBounds(460, 584)
  W->>G: onUserInteraction('expand') + refresh
  I-->>U: { expanded: true }
```

- O resize é sincrônico no main; a UI reflui com `height: 100vh`.
- O painel expandido carrega a lista e os detalhes de forma lazy; a rede não bloqueia o resize.
- Recolher restaura 56 DIP e mantém o estado local do display.

### 8.4 Hot-plug e mudança de DPI

```mermaid
sequenceDiagram
  participant S as screen
  participant L as DisplayLayout
  participant W as WindowManager
  S->>L: display-added/removed/metrics-changed
  L->>L: debounce 250 ms
  L->>L: diff(current, next)
  alt adicionado
    L-->>W: create(display)
  else removido
    L-->>W: destroy(displayId)
  else métricas
    L-->>W: updateBounds(displayId)
  end
  W->>W: clamp à workArea; se expandida, ajusta altura
```

- `display-metrics-changed` cobre resolução, escala e workArea.
- Se o display removido tinha a barra expandida, `expandedDisplayId` é limpo.
- Se a nova workArea não comporta 584 DIP, a altura é reduzida; se < 264, a barra expandida usa o espaço disponível e o conteúdo rola.

### 8.5 Atalho: conflito e troca

```mermaid
sequenceDiagram
  participant U as Settings
  participant I as IPC
  participant W as WindowManager
  participant S as ShortcutManager
  participant L as LocalStore
  U->>I: settings:save({globalShortcut})
  I->>W: changeShortcut(next)
  W->>S: validate(next)
  alt inválido
    S-->>W: WINDOW_SHORTCUT_INVALID
    W-->>I: erro
    I-->>U: erro
  else válido
    S->>S: unregister(antigo)
    S->>S: register(novo)
    alt ok
      S-->>W: ok
      W-->>I: ok
      I->>L: saveConfig (disco-primeiro)
      L-->>I: ok
      I-->>U: SettingsState
    else ocupado
      S->>S: register(antigo) (rollback)
      S-->>W: WINDOW_SHORTCUT_CONFLICT
      W-->>I: erro
      I-->>U: erro
    end
  end
```

- O atalho antigo é restaurado se o novo falhar.
- Se o `saveConfig` falhar depois de o novo atalho ser registrado, o IPC chama `changeShortcut` de volta ao anterior; o atalho ativo não diverge do persistido. A UI mostra o erro de store e mantém o valor anterior.
- Se o rollback também falhar, o app fica sem atalho e mostra o aviso; o usuário escolhe outro.

### 8.6 Settings: abrir/focar/fechar

```mermaid
sequenceDiagram
  participant T as Tray/Barra
  participant W as WindowManager
  participant S as SettingsWindow
  participant I as IPC
  T->>W: openSettings(displayId)
  W->>W: computeSettingsBounds(display)
  alt existe
    W->>S: setBounds + show()/focus()
  else
    W->>S: create(show:false) + setBounds
    W->>I: registry.register('settings')
    S->>S: load settings.html
    S->>S: show()
  end
  S->>I: settings:getState
  S->>W: closed → unregister + destroy
```

- O Settings abre centralizado abaixo da barra do display de origem, com `SETTINGS_GAP_DIP` (8) e clamp na `workArea`.
- Se houver painel expandido, ele é recolhido antes de abrir/focar Settings; a janela de Settings recebe foco e fica em primeiro plano.

### 8.7 Segunda instância

```mermaid
sequenceDiagram
  participant A as Segunda instância
  participant G as SingleInstance
  participant W as WindowManager
  A->>G: requestSingleInstanceLock
  G-->>A: false
  A->>A: app.quit()
  G->>W: second-instance (na primeira)
  W->>W: toggle/show barras; foca Settings se aberta
```

- A segunda instância não abre store, logger, IPC ou janelas.
- A primeira mostra as barras sem roubar foco; se Settings já estiver aberta, foca.

### 8.8 Suspensão, retomada e desligamento

```mermaid
sequenceDiagram
  participant P as powerMonitor
  participant F as FocusEngine
  participant W as WindowManager
  P->>F: suspend
  F->>F: congela relógio + checkpoint
  P->>F: resume
  F->>F: novo segmento + checkpoint
  P->>W: shutdown (Windows)
  W->>W: preventDefault uma vez
  W->>W: shutdown coordenado
  W->>W: app.exit(0)
```

- `lock-screen`/`unlock-screen` são logados em `debug` e não pausam.
- `shutdown` do Windows tem o mesmo orçamento de 2 s do “Sair”.

## 9. Algoritmos

### 9.1 Layout por display

```text
compute(display, expanded):
  wa = display.workArea
  h = expanded ? clamp(584, 264, wa.height - 20) : 56
  if expanded e wa.height < 284: h = wa.height - 20
  x = wa.x + (wa.width - 460) / 2
  y = wa.y + 20
  return { x, y, width: 460, height: h }

sort(displays):
  primary primeiro; depois por workArea.y, workArea.x, id
```

- **Complexidade:** O(d) para d displays.
- **Casos de borda:** workArea menor que a barra; taskbar no topo/lateral; display espelhado; escala 200%.
- **Critério de parada:** um bounds por display; clamp sempre.

### 9.2 Reconciliação de displays

```text
applyDisplays(next):
  nextIds = set(next.id)
  para cada barra atual fora de nextIds: destroy
  para cada display em next:
    se não existe barra: create(display)
    senão: setBounds(compute(display, barra.expanded))
  se expandedDisplayId não existe em nextIds: expandedDisplayId = null
  atualiza registry/visibilidade
```

- **Complexidade:** O(d) por evento; debounce de 250 ms.
- **Casos de borda:** display removido no meio de um `setBounds`; ID reutilizado; resolução mudando durante a criação.
- **Critério de parada:** `bars.size == displays.size` e todos os bounds válidos.

### 9.3 Toggle de visibilidade

```text
toggleBars():
  target = !barsVisible
  se !target:
    expandedDisplayId = null
    para cada barra: collapse + hide; registry.visible=false
  senão:
    para cada barra: showInactive; registry.visible=true
  barsVisible = target
  publicar snapshot para as janelas exibidas
```

- **Complexidade:** O(b) barras (tipicamente ≤ 3).
- **Casos de borda:** barra destruída no meio; janela ainda em `Creating` (agenda show no ready).
- **Critério de parada:** todas as barras no estado alvo.

### 9.4 Troca de atalho

```text
change(next):
  se !validate(next): throw WINDOW_SHORTCUT_INVALID
  anterior = current
  unregister(anterior)
  se register(next):
    current = next
    return
  se anterior != null:
    se register(anterior): current = anterior
    senão: current = null; status = conflict
  throw WINDOW_SHORTCUT_CONFLICT
```

- **Complexidade:** O(1).
- **Casos de borda:** sem atalho anterior; registro do anterior falha; atalho reservado; mudança durante o shutdown.
- **Critério de parada:** exatamente um atalho registrado ou estado de conflito explícito.

### 9.5 Shutdown

```text
shutdown():
  se quitting: return
  quitting = true
  deadline = now + 2000
  await race(sequencia, deadline)
  app.exit(0)

sequencia:
  ipc.stop
  focus.shutdown
  gateway.shutdown
  store.close
  logger.close
  globalShortcut.unregisterAll
  tray.destroy
```

- **Complexidade:** O(1) + flush.
- **Casos de borda:** comando em voo; store read-only; tray já destruída; segunda chamada.
- **Critério de parada:** processo encerrado em ≤ 2 s ou timeout com `app.exit(0)`.

## 10. Tratamento de erros

| Classe | Detecção | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| `WINDOW_CREATE_FAILED` | `BrowserWindow` lança | Loga; mantém as outras; se zero barras, diálogo + tray | Sim, no próximo display/startup | `error` | Sim |
| `WINDOW_SETTINGS_FAILED` | Criação da Settings falha | Diálogo; tray/bar menu continua | Sim, ao reabrir | `error` | Sim |
| `WINDOW_SHORTCUT_INVALID` | Validação | `settings:save` devolve erro | Não | `warn` | Não |
| `WINDOW_SHORTCUT_CONFLICT` | `register` falso | Rollback; aviso persistente | Manual | `warn` | Sim (se default) |
| `WINDOW_TRAY_FAILED` | Ícone/menu falha | Fallback menu de contexto da barra | Sim, no próximo start | `error` | Sim |
| `WINDOW_DISPLAY_UNAVAILABLE` | Display some durante bounds | Ignora; reconcilia | Sim, próximo evento | `warn` | Não |
| `WINDOW_SECOND_INSTANCE` | Lock falso | Segunda encerra | Não | `info` | Não |
| `WINDOW_SHUTDOWN_TIMEOUT` | 2 s | `app.exit(0)`; checkpoint cobre | Não | `error` | Não |
| `WINDOW_RENDERER_GONE` | `render-process-gone` | Recria/reload da barra; se repetido, loga | Sim, 1x | `error` | Sim |
| `WINDOW_UNRESPONSIVE` | `unresponsive` | Loga; usuário pode reiniciar | Não | `warn` | Não |
| `WINDOW_OPEN_EXTERNAL_BLOCKED` | Host/protocolo | Erro ao IPC | Não | `warn` | Não |

## 11. Concorrência e consistência

- **Main-thread.** Criação, bounds, show/hide e atalho são síncronos no main; não há locks de SO.
- **Eventos de display.** Debounce de 250 ms coalesce rajadas; a reconciliação é idempotente.
- **Criação de janelas.** Serializada pela fila do `WindowManager`; `openSettings` usa uma flag `opening` para não criar duas.
- **Settings única.** `openOrFocus` verifica `isDestroyed`, `isMinimized` e foco.
- **Atalho.** Troca serializada; rollback; `unregisterAll` no shutdown.
- **Visibilidade.** `barsVisible`, `expandedDisplayId` e o registry são atualizados juntos; o IPC filtra ticks por `visible`.
- **Shutdown.** Flag `quitting`; `before-quit` não reentra; o orçamento de 2 s é absoluto.
- **Segunda instância.** O lock é adquirido antes de qualquer recurso; a primeira recebe o evento.
- **Crash de renderer.** `render-process-gone` recria a barra; o timer e o store estão no main e não são afetados.
- **Suspensão.** `powerMonitor` pode emitir eventos duplicados; o Focus é idempotente (suspend/suspend e resume/resume).
- **Ordem de shutdown.** IPC para de aceitar comandos antes do Focus; o Gateway aborta requests; o store fecha por último (depois do Focus).

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_BAR_WIDTH_DIP` | `460` | Não | Não | Largura da barra, centralizada |
| `AWA_BAR_HEIGHT_DIP` | `56` | Não | Não | Altura compacta |
| `AWA_BAR_PANEL_HEIGHT_DIP` | `520` | Não | Não | Altura do painel expandido |
| `AWA_BAR_EXPANDED_HEIGHT_DIP` | `584` | Não | Não | Altura total expandida (barra + gap + painel) |
| `AWA_BAR_MIN_EXPANDED_HEIGHT_DIP` | `264` | Não | Não | Piso do clamp |
| `AWA_BAR_TOP_OFFSET_DIP` | `20` | Não | Não | Respiro entre a workArea e a barra |
| `AWA_BAR_ALWAYS_ON_TOP_LEVEL` | `screen-saver` | Não | Não | Nível always-on-top |
| `AWA_DEFAULT_SHORTCUT` | `CommandOrControl+Alt+A` | Não | Não | Atalho quando `config.globalShortcut` é `null` |
| `AWA_SETTINGS_WIDTH` | `520` | Não | Não | Largura de Settings |
| `AWA_SETTINGS_HEIGHT` | `600` | Não | Não | Altura de Settings |
| `AWA_DISPLAY_DEBOUNCE_MS` | `250` | Não | Não | Coalescência de eventos de display |
| `AWA_STARTUP_SHOW_TIMEOUT_MS` | `3000` | Não | Não | Fallback de `ready-to-show` |
| `AWA_SHUTDOWN_TIMEOUT_MS` | `2000` | Não | Não | Orçamento de encerramento |
| `AWA_TRAY_ICON` | `resources/tray.ico` | Não | Não | Ícone da bandeja |
| `AWA_UI_PARTITION` | `awa-ui` | Não | Não | Partição não persistente do renderer |

Nenhuma é segredo. O atalho efetivo é configuração do usuário; o default é apenas fallback.

## 13. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `window.startup.milestone` | `info` | `stage`, `elapsedMs` | app-ready, store-loaded, focus-restored, ipc-ready, bars-created, bars-visible, first-refresh |
| `window.bars.created` | `info` | `count`, `displays` | Fim da criação inicial |
| `window.bar.created` | `debug` | `displayId`, `scaleFactor`, `bounds` | Barra criada |
| `window.bar.destroyed` | `debug` | `displayId`, `reason` | Display removido/quit |
| `window.bars.toggled` | `info` | `visible`, `count`, `durationMs` | Atalho/menu |
| `window.bar.expanded` | `debug` | `displayId`, `height` | Expandir |
| `window.bar.collapsed` | `debug` | `displayId` | Recolher |
| `window.display.added` | `info` | `displayId`, `bounds`, `scaleFactor` | Hot-plug |
| `window.display.removed` | `info` | `displayId` | Hot-plug |
| `window.display.metrics` | `debug` | `displayId`, `bounds`, `scaleFactor` | Resolução/DPI |
| `window.shortcut.registered` | `info` | `accelerator` | Startup/troca |
| `window.shortcut.failed` | `warn` | `accelerator`, `code` | Conflito/inválido |
| `window.settings.opened` | `info` | `windowId` | Abrir/focar |
| `window.settings.closed` | `debug` | `windowId` | Fechar |
| `window.tray.created` | `info` | — | Bandeja criada |
| `window.tray.failed` | `error` | `code` | Bandeja indisponível |
| `window.second_instance` | `info` | — | Segunda instância |
| `window.shutdown.completed` | `info` | `durationMs`, `persisted`, `timedOut` | Fim do shutdown |
| `window.renderer.gone` | `error` | `displayId`, `reason` | Crash de renderer |

**Métricas:** sem telemetria. `window.bars.toggled.durationMs` mede NFR-1; `window.startup.milestone` mede NFR-3; `scaleFactor`/`bounds` diagnosticam NFR-8. Medir memória/CPU por processo na matriz manual (NFR-2).

**Traces:** sem tracing. `displayId` correlaciona janela e barra; `commandId` vem do IPC quando a ação é do usuário; o atalho não tem `commandId` (gera um `window.*` com timestamp).

**Privacidade:** nunca logar título, descrição, PAT ou caminho completo; `displayId`/`bounds`/`scaleFactor` são geometria, não conteúdo.

## 14. Testabilidade

**Seams e fakes:**

- `WindowFactory` → `FakeWindowFactory` com janelas em memória (`show/hide/setBounds/isDestroyed/send`).
- `ScreenPort` → `FakeScreen` com displays configuráveis e emissão de eventos.
- `ShortcutPort` → `FakeShortcut` com sucesso/conflito/rollback.
- `TrayPort` → `FakeTray` com menu e ações.
- `AppPort` → `FakeApp` com `requestSingleInstanceLock`, `quit`, `whenReady`.
- `Clock`/`Logger` → fakes da fase 1.

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | 1 display | Uma barra, bounds na workArea |
| 2 | 2/3 displays | Uma barra por display; settings sob demanda |
| 3 | Display adicionado | Nova barra criada e registrada |
| 4 | Display removido | Barra destruída; expandida limpa |
| 5 | DPI 100%→150% | Bounds recalculados; sem sobreposição |
| 6 | WorkArea pequena | Altura expandida clampada; conteúdo rola |
| 7 | Mostrar/ocultar | Sem recriação; `showInactive`; ≤150 ms no fake |
| 8 | Expandir A, expandir B | A recolhe; só B expandida |
| 9 | Ocultar com expandida | Recolhe e oculta |
| 10 | Atalho default livre | Registrado |
| 11 | Atalho default ocupado | Aviso; app continua |
| 12 | Troca válida | Novo registrado; persistido |
| 13 | Troca ocupada | Rollback; `WINDOW_SHORTCUT_CONFLICT` |
| 14 | Troca inválida | `WINDOW_SHORTCUT_INVALID` |
| 15 | Settings duas vezes | Uma janela; foco na existente |
| 16 | Segunda instância | Encerra sem store/janelas |
| 17 | Quit | Ordem de shutdown; atalho liberado |
| 18 | Shutdown timeout | `app.exit(0)`; sem travar |
| 19 | Suspender/retomar | Focus recebe uma vez; lock não pausa |
| 20 | Renderer crash | Barra recriada; timer/store intactos |
| 21 | Bandeja falha | Menu da barra disponível |
| 22 | Varredura de privacidade | Sem título/PAT/caminho nos logs |

**Matriz manual (gate da fase 3):**

> **Status em 22/11/2026:** itens automatizáveis cobertos por testes e pelo app empacotado; 1 monitor a 100% validado. Matriz física de 2/3 monitores e soak de 24 h/2 monitores substituídos por ressalvas aprovadas (8 h/1 monitor).

- Windows 10 21H2 x64 e Windows 11 x64.
- 1, 2 e 3 monitores; 100%, 125%, 150% e 200% de DPI; monitores mistos.
- Taskbar em baixo, topo, esquerda e direita.
- Hot-plug de monitor e mudança de resolução.
- Atalho livre, ocupado por outra ferramenta e troca em Settings.
- Bandeja: clique, menu, Sair; reinício.
- Tela cheia exclusiva, UAC e secure desktop (limitação conhecida).
- 24 h aberto: p95 de memória privada ≤250 MB com 2 monitores; CPU idle <1%.
- Suspender/retomar/hibernar; desligar pelo Windows.
- Tema claro/escuro.

**Contract tests:** o `WindowManager` roda contra as portas falsas; os adaptadores reais (`ElectronWindowFactory`, `ElectronScreen`, `ElectronShortcut`, `ElectronTray`) são exercitados na matriz manual/E2E. O registry do IPC usa a mesma interface nos testes.

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-2 — barra por monitor e always-on-top | `WindowManager`, `DisplayLayout`, `BarWindow` | §5.1, §5.2 | 1–6, 17 |
| FR-2 — atalho mostrar/ocultar | `ShortcutManager` | §5.3, §8.2 | 7, 10–14 |
| FR-9 — instância única | `SingleInstanceGuard` | §5.6, §8.7 | 16 |
| FR-10 — bandeja, Settings e atalho | `TrayManager`, `SettingsWindow`, `ShortcutManager` | §5.3–5.5 | 10–15, 21 |
| NFR-1 — mostrar/ocultar ≤150 ms | `BarWindow` pré-criada | §8.2, §9.3 | 7, 13 |
| NFR-2 — RAM/CPU | uma barra por display; Settings sob demanda; sem polling | §4.1, §11 | Matriz 24 h |
| NFR-3 — startup ≤3 s | janelas + cache antes da rede | §5.6, §8.1 | 17, `window.startup.milestone` |
| NFR-5 — isolamento/CSP | `webPreferences` + `SecurityPolicy` | §4.1, §11 | 22 + auditoria |
| NFR-8 — DPI/hot-plug | `DisplayLayout` | §9.1, §9.2 | 3–6 |
| FR-4 — shutdown encerra sessão | `ShutdownCoordinator` | §5.6, §8.8 | 17, 18 |
| ADR-0008 — suspensão | `lifecycle`/`powerMonitor` | §8.8 | 19 |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- O default `CommandOrControl+Alt+A` foi escolhido no LLD; se colidir com a IDE do usuário, o Settings permite trocar. O aviso de conflito é explícito.
- Desktops virtuais do Windows não são fixados pelo Electron; testar e documentar como limitação da v1.
- O ícone da bandeja (`resources/tray.ico`) é gerado a partir de `docs/design-v0.1.0/assets/brand/awa-logo-tray-icon.svg`; o fallback `tray.png` cobre o desenvolvimento.
- O tema é dark-only, conforme o design aprovado para a V1; tema claro fica para uma versão futura.
- O comportamento em tela cheia exclusiva/UAC é limitação conhecida do Windows, não um bug do app.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0001](../../adr/0001-electron-react-como-runtime-desktop.md) | Electron + React + TypeScript como runtime desktop | Accepted | `BrowserWindow` e portas Electron |
| [0002](../../adr/0002-uma-janela-de-barra-por-monitor.md) | Uma janela de barra por monitor | Accepted | §4.1, §9.1, §9.2 |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | Janelas são views; timer/store no main |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Settings única com papel `settings`; barra sem credencial |
| [0008](../../adr/0008-semantica-do-timer-de-foco.md) | Semântica do timer de foco | Accepted | §8.8; lock não pausa, suspensão pausa |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | Ícone da bandeja, NSIS, sem auto-update |
