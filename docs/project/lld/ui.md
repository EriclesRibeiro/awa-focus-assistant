# LOW-LEVEL DESIGN (LLD): Bar UI e Settings UI

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Baseline compartilhado:** [README](./README.md)
> **Depende de:** [IPC Bridge](./ipc-bridge.md), [Window & Shortcut Manager](./window-shortcut-manager.md), [Focus & Timer Engine](./focus-timer-engine.md), [Azure DevOps Gateway](./azure-devops-gateway.md)

## 1. Escopo e baseline

Este documento cobre os dois renderers React do AWA: a **Bar UI** (compacta e expandida, uma instância por monitor) e a **Settings UI** (conexão, PAT, automação e atalho), incluindo estrutura de componentes, estado, contratos consumidos, renderização segura, acessibilidade, responsividade e testes.

**Requisitos atendidos:**

| Requisito | Como este documento contribui |
|---|---|
| FR-2 | Barra compacta em todos os monitores; expandir/recolher; atalho refletido |
| FR-3 | Título, estado e tempo; descrição, critérios e link ao expandir |
| FR-4 | Timer exibido a partir do main; seleção de task em ≤ 2 interações |
| FR-5 | Aviso de transição pendente e ação de retry explícito |
| FR-6 | Settings mostra `hasPat`; nunca exibe o PAT armazenado |
| FR-7 | Lista a partir do cache; refresh ao abrir/expandir; sem polling |
| FR-8 | Banners de PAT expirado, permissão, offline e pendência |
| FR-10 | Conexão, projeto, automação, atalho e troca de escopo |
| NFR-1 | Atualização por push; tick isolado; sem bloqueio da UI |
| NFR-2 | Lista paginada, detalhes lazy, Settings sob demanda, sem polling |
| NFR-3 | Skeleton + cache no primeiro paint; rede depois |
| NFR-4 | Cache visível offline com aviso |
| NFR-5 | Sem HTML ativo, sem `dangerouslySetInnerHTML`, PAT transitório, CSP |
| NFR-8 | Layout responsivo a DPI/largura; texto com ellipsis; sem overflow |
| NFR-9 | Componentes tipados, hooks testáveis e testes de contrato da API |

**Critérios de aceite:**

1. A barra compacta mostra título, estado e tempo acumulado; o título é truncado sem quebrar o layout.
2. Expandir mostra a lista de tasks e os detalhes da task em foco; selecionar uma task leva no máximo 2 interações a partir da barra aberta.
3. A descrição e os critérios são renderizados como texto; `<script>`, `<img onerror>` e `<iframe>` aparecem como texto ou são removidos, nunca executados.
4. O timer é atualizado pelo main; o renderer não calcula tempo autoritativo nem usa `setInterval` para o relógio.
5. Apenas o componente do timer e a linha em foco re-renderizam a cada tick; a lista e o Settings não.
6. O PAT nunca é preenchido de volta, exibido, gravado em storage ou logado; o campo é limpo após sucesso.
7. PAT expirado, permissão, offline, atalho em conflito e pendência têm banners e ações claras.
8. A UI aplica a maior `revision` e ignora pushes antigos; um invoke cuja resposta chega depois de um push não regride o estado.
9. A barra e o Settings funcionam com teclado; foco visível; `Esc` recolhe o painel; diálogos prendem o foco.
10. O Settings é aberto pela bandeja/menu da barra ou por um aviso; não há segunda janela.
11. A UI não faz chamadas de rede; todo acesso é `window.awa`.
12. Nenhum log/console de produção contém título, descrição, PAT ou payload de IPC.

**Fora do escopo:**

- Criação/posicionamento de janelas, atalho e bandeja ([Window & Shortcut Manager](./window-shortcut-manager.md)).
- Regras de foco, timer, cache, transição e autenticação (fases 1 e 2).
- Tema configurável pelo usuário; a V1 é dark-only, conforme o design aprovado.
- Histórico, relatórios e exportação.
- Notificações do sistema.

## 2. Convenções

- React + TypeScript strict; componentes funcionais e hooks; sem classes.
- Dois entry points separados (`bar.html` e `settings.html`) para não carregar Settings no renderer da barra e vice-versa.
- Nenhum acesso a Node/Electron no renderer; apenas `window.awa` ([IPC §5.20](./ipc-bridge.md#520-preload-api)).
- Nenhum `fetch`/XHR/WebSocket; `connect-src 'none'` em produção.
- Estado do main é autoritativo; o renderer mantém apenas estado de UI e cópias revisadas.
- Nunca usar `dangerouslySetInnerHTML`, `innerHTML`, `eval` ou `new Function`.
- Título, estado, descrição e critérios são nós de texto; React escapa.
- Tempo é formatado, não recalculado: `totalMs`/`elapsedMs` vêm do main.
- CSS Modules + variáveis; fontes do sistema; sem assets remotos.
- Textos de UI em pt-BR; identificadores de código em inglês.
- Acessibilidade: labels, roles, foco visível, contraste e `prefers-reduced-motion`.
- Sem `console.log` em produção; erros de desenvolvimento usam `console.error`.
- **Design aprovado (V1):** página `AWA — New Concept` no Figma; dark-only; barra 460×56, painel 460×520 (total 584 DIP) e Settings 520×600. Tokens e componentes em [`docs/design-v0.1.0`](../../design-v0.1.0/README.md).
- **Tipografia do design:** Inter + JetBrains Mono; labels 11 px uppercase, meta 12 px, corpo 14 px e timer mono 14 px.
- **Cores do design:** `#080B0F` page (fallback/estados internos), `#0F141A` surface, `#141B23` raised, `#7CC7FF` accent; success `#6FD3A2`, warning `#F2C36B`, danger `#FF8E8E`.
- **Fundos das janelas:** barra e Settings são transparentes; o conteúdo visível é o card com `--color-surface`, borda `#222D39` e sombra. Não há retângulo `#080B0F` atrás da janela.
- **Scrollbars:** 6 px, thumb `--color-border-strong`, track transparente e 4 px de respiro entre conteúdo e barra.
- **Posição do Settings:** centralizado abaixo da barra do display que o abriu, com 8 DIP de gap e clamp na `workArea`.
- **Composição da barra:** settings + chevron na compacta; abas Tasks/Detalhes no painel; não há botão de lista separado.

## 3. Estrutura de módulos

```text
src/renderer/
├── bar/
│   ├── index.html
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/
│   │   ├── compact-bar.tsx
│   │   ├── expanded-panel.tsx
│   │   ├── task-list.tsx
│   │   ├── task-row.tsx
│   │   ├── task-details.tsx
│   │   ├── timer-text.tsx
│   │   ├── warning-banner.tsx
│   │   ├── status-dot.tsx
│   │   └── empty-state.tsx
│   ├── hooks/
│   │   ├── use-bar-bootstrap.ts
│   │   ├── use-bar-state.ts
│   │   ├── use-focus-snapshot.ts
│   │   ├── use-tick.ts
│   │   └── use-totals.ts
│   └── styles/
│       └── bar.module.css
├── settings/
│   ├── index.html
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/
│   │   ├── connection-card.tsx
│   │   ├── connection-form.tsx
│   │   ├── pat-field.tsx
│   │   ├── connection-status.tsx
│   │   ├── preferences-card.tsx
│   │   ├── shortcut-recorder.tsx
│   │   ├── warnings-list.tsx
│   │   └── settings-footer.tsx
│   ├── hooks/
│   │   ├── use-settings-state.ts
│   │   └── use-settings-forms.ts
│   └── styles/
│       └── settings.module.css
└── shared/
    ├── components/       # Button, IconButton, Badge, Spinner, InlineError, Modal
    ├── hooks/            # useCommand, useRevisionedStore, useMounted
    ├── format/           # duration, state label/color, error messages, accelerator
    ├── stores/           # createBarStore, createSettingsStore
    └── styles/           # tokens.css, base.css, reset.css
```

| Módulo | Propósito |
|---|---|
| `bar/` | Renderer da barra; compacto, painel, lista, detalhes, avisos |
| `settings/` | Renderer de configuração; conexão, PAT, preferências, avisos |
| `shared/components` | Primitivos visuais sem regra de negócio |
| `shared/hooks` | Comando IPC com estado, store revisado, montagem |
| `shared/format` | Tempo, estado, erros e aceleração |
| `shared/stores` | Stores externos com `useSyncExternalStore` |
| `shared/styles` | Tokens de tema, reset e base acessível |

**Novo versus reutilizado:** novo. Reutiliza os contratos de `src/shared/contracts` e a API do preload; não importa código do main.

## 4. Componentes e módulos

```mermaid
flowchart TD
  BarMain[bar/main.tsx] --> BarApp[BarApp]
  BarApp --> CompactBar
  BarApp --> ExpandedPanel
  CompactBar --> TimerText
  CompactBar --> StatusDot
  CompactBar --> WarningDot
  ExpandedPanel --> WarningBanner
  ExpandedPanel --> TaskList
  ExpandedPanel --> TaskDetails
  TaskList --> TaskRow
  TaskRow --> LiveTotal
  TaskDetails --> DescriptionText
  TaskDetails --> AcceptanceText
  TaskDetails --> OpenWorkItemButton
  BarApp --> BarStore[createBarStore]
  BarStore --> Preload[window.awa.bar]
  SettingsMain[settings/main.tsx] --> SettingsApp[SettingsApp]
  SettingsApp --> ConnectionCard
  SettingsApp --> PreferencesCard
  SettingsApp --> SettingsFooter
  ConnectionCard --> WarningsList
  ConnectionCard --> ConnectionForm
  ConnectionForm --> PatField
  PreferencesCard --> ShortcutRecorder
  SettingsApp --> SettingsStore[createSettingsStore]
  SettingsStore --> PreloadSettings[window.awa.settings]
```

| Componente/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `BarApp` | Composição da barra, painel e estado | Container | FR-2, FR-3 |
| `CompactBar` | Título, estado, timer, status e botões | Presentational | FR-2, NFR-1 |
| `ExpandedPanel` | Lista + detalhes, avisos, responsividade | Layout | FR-3, FR-7 |
| `TaskList`/`TaskRow` | Lista paginada, seleção, foco, total | List | FR-4, NFR-2 |
| `TaskDetails` | Descrição/critérios como texto e link | Presentational | FR-3, NFR-5 |
| `TimerText`/`LiveTotal` | Assinatura isolada do tick | Observer | FR-4, NFR-2 |
| `WarningBanner`/`WarningDot` | Avisos persistentes e ações | Presentational | FR-8 |
| `StatusDot` | Status visual da categoria da task em foco | Presentational | FR-3 |
| `SettingsApp` | Composição de Settings | Container | FR-10 |
| `ConnectionCard`/`ConnectionForm`/`PatField` | Conexão, renovação e PAT transitório | Form | FR-1, FR-6, FR-10 |
| `PreferencesCard`/`ShortcutRecorder` | Automação e atalho | Form | FR-5, FR-10 |
| `SettingsFooter` | Status da conexão e versão/plataforma | Presentational | FR-10 |
| `ConfirmDialog` | Confirmação de troca de escopo | Modal | FR-10, NFR-5 |
| `createBarStore`/`createSettingsStore` | Estado revisado e assinaturas | External store | NFR-1, NFR-9 |
| `useCommand` | Invoke com pending/erro/guard | Command hook | FR-4, FR-8 |

Não há biblioteca de estado global: dois stores pequenos com `useSyncExternalStore` bastam e evitam re-render global.

## 5. Contratos consumidos

### 5.1 API do preload

A UI usa exclusivamente os métodos definidos em [ipc-bridge.md §5.20](./ipc-bridge.md#520-preload-api):

| Método | Uso na UI |
|---|---|
| `bar.getState()` | Bootstrap: `BarBootstrap` (state + focus) |
| `bar.selectTask(id, commandId)` | Clique em uma task |
| `bar.getTotals(ids)` | Totais da lista ao abrir o painel |
| `bar.refresh(reason)` | Abrir/expandir/manual |
| `bar.getDetails(id)` | Painel de detalhes |
| `bar.setExpanded(expanded)` | Expandir/recolher; o main redimensiona |
| `bar.retryTransition()` | Ação “Tentar novamente” da pendência |
| `bar.openWorkItem(id)` | Link “Abrir no Azure DevOps” |
| `bar.openSettings()` | Ação de aviso que abre Settings |
| `bar.onSnapshot/onTick/onState/onWarning` | Assinaturas de push |
| `settings.getState()` | Bootstrap de Settings |
| `settings.connect/renewPat/save/changeProject/changeOrganization` | Formulários |
| `settings.openTokenPage()` | Link para renovar o PAT |
| `settings.onState` | Push de Settings |
| `app.getInfo()` | “Sobre” (versão/plataforma) |

- **Sem canais novos:** a UI não inventa canais; `bar.openSettings` é a adição aditiva v1.1 documentada na IPC.
- **Sem payload de PAT em retorno:** o PAT só existe no formulário e no request de conexão/renovação.
- **Sem URL arbitrária:** o link usa `workItemId`; o main constrói a URL.

### 5.2 Revisões

```ts
export function applyState<T extends { revision: number }>(current: T, next: T): T {
  return next.revision > current.revision ? next : current;
}
```

- `BarState.revision` e `FocusSnapshot.revision` são independentes; a UI mantém ambos.
- `bar:getState` devolve os dois; um push recebido durante o invoke com revisão maior vence.
- `focus:tick` não tem revisão; a UI aceita apenas `tick.sessionId === focus.sessionId` e `elapsedMs` não decrescente.
- `settings:state` usa a mesma regra.
- **Idempotência:** aplicar o mesmo snapshot duas vezes é seguro.
- **Erros:** uma revisão ausente/inválida é ignorada e logada em dev.

### 5.3 `useCommand` — invoke com estado

```ts
type CommandState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'success' }
  | { status: 'error'; error: IpcError };

export function useCommand<Args extends unknown[], T>(
  fn: (...args: Args) => Promise<IpcResult<T>>,
): {
  state: CommandState;
  run: (...args: Args) => Promise<IpcResult<T> | null>;
  reset: () => void;
};
```

- **Semântica:** ignora `run` enquanto `pending` (guard de duplo clique); ao resolver, se o componente ainda estiver montado, atualiza o estado; retorna o `IpcResult`.
- **Erros:** o chamador decide entre banner, inline error ou toast; o hook não lança.
- **Cancelamento:** o invoke não é cancelável; ao desmontar, o resultado é ignorado (`useMounted`).
- **Rate limit:** `IPC_RATE_LIMITED`/`IPC_BUSY` viram mensagem e reabilitam o botão após `retryAfterMs`.
- **Versionamento:** o hook é interno v1.

### 5.4 Formulários de Settings

| Campo | Validação local | Envio |
|---|---|---|
| Organização | obrigatória, 1–128, sem espaços nas bordas | `settings.connect`/`changeOrganization` |
| Projeto | obrigatório, 1–256 | idem |
| PAT | obrigatório, 1–512, sem controles | `connect`/`renewPat`/`changeOrganization` |
| Automação | boolean | `settings.save` |
| Atalho | 2–5 partes, ≥ 1 modificador, 1–64 chars | `settings.save` |

- O PAT não é validado por formato; o main valida contra o Azure DevOps.
- O formulário não envia campos inalterados em `settings.save`.
- O botão de submit fica desabilitado durante o pending e quando não há alterações.

## 6. Modelo de dados de UI

Não há persistência no renderer. O estado é uma projeção revisada do main.

```mermaid
erDiagram
  BAR_STORE ||--|| BAR_STATE : "cache/conexão/avisos"
  BAR_STORE ||--|| FOCUS_SNAPSHOT : "foco"
  BAR_STORE ||--|| TICK : "timer"
  BAR_STORE ||--|| TOTALS : "acumulados"
  BAR_STORE ||--|| LOCAL_UI : "painel/aba/página"
  SETTINGS_STORE ||--|| SETTINGS_STATE : "config/conexão"
  SETTINGS_STORE ||--|| FORM_STATE : "local"
```

| Estrutura | Campos | Retenção |
|---|---|---|
| `BarState` | `revision`, `scope`, `connection`, `cache`, `pendingTransition`, `warnings` | Sessão (main autoritativo) |
| `FocusSnapshot` | `revision`, `focus` | Sessão |
| `Tick` | `sessionId`, `workItemId`, `elapsedMs`, `totalMs`, `atUtc` | Último tick |
| `Totals` | `Map<workItemId, totalMs>` | Enquanto o painel estiver aberto |
| `LocalUI` | `panelOpen`, `tab`, `visibleCount`, `toasts` | Sessão do renderer |
| `SettingsState` | `revision`, `scope`, `config`, `connection.hasPat`, `warnings` | Sessão |
| `FormState` | campos, erros, pending | Enquanto o formulário estiver montado |

```ts
export interface BarStoreState {
  state: BarState;
  focus: FocusSnapshot;
  tick: FocusTick | null;
  totals: ReadonlyMap<number, number>;
}

export interface BarStore {
  start(): Promise<void>;
  dispose(): void;
  getSnapshot(): BarStoreState;
  subscribe(listener: () => void): () => void;
  setTotals(totals: readonly WorkItemTotal[]): void;
}

export interface SettingsStoreState {
  state: SettingsState;
}

export interface SettingsStore {
  start(): Promise<void>;
  dispose(): void;
  getSnapshot(): SettingsStoreState;
  subscribe(listener: () => void): () => void;
}
```

Os stores encapsulam `window.awa`, aplicam revisões e expõem snapshots estáveis para `useSyncExternalStore`.

**Derivados:** `isExpanded` é derivado de `window.innerHeight > COMPACT_THRESHOLD` (o main é dono da altura); `visibleTasks` é a lista paginada; `focusedTask` é `cache.items.find(id === focus.workItemId)`; `totalFor(id)` é `totals[id]` ou o tick para o foco.

**Invariantes:**

| ID | Invariante | Violação |
|---|---|---|
| U-1 | O renderer nunca calcula tempo autoritativo | Usa apenas `totalMs`/`elapsedMs` do main |
| U-2 | O PAT não é persistido no renderer | Campo limpo; sem storage |
| U-3 | Nenhum HTML de work item é injetado | Texto/renderização React |
| U-4 | A maior revisão vence | `applyState` |
| U-5 | Um tick de outra sessão é ignorado | Checagem de `sessionId` |
| U-6 | Apenas um painel expandido no app | Window Manager; resize sincroniza |
| U-7 | A lista não re-renderiza a cada tick | Assinaturas isoladas |
| U-8 | Nenhuma chamada de rede no renderer | `window.awa` apenas |

## 7. Máquinas de estado

### 7.1 Painel da barra

```mermaid
stateDiagram-v2
  [*] --> Compact
  Compact --> Expanding: clique em lista/detalhes
  Expanding --> Expanded: resize do main (innerHeight > 72)
  Expanded --> Collapsing: recolher/Esc
  Collapsing --> Compact: resize do main
  Expanded --> Compact: outro display expandiu (resize)
  Expanded --> Compact: janela oculta (resize/hide)
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Compact` | expandir | `Expanding` | Não | `setExpanded(true)`; `aria-expanded=true` |
| `Expanding` | resize > 72 | `Expanded` | Não | Renderiza lista/detalhes |
| `Expanding` | erro IPC | `Compact` | Não | Toast de erro |
| `Expanded` | recolher/Esc | `Collapsing` | Não | `setExpanded(false)` |
| `Expanded` | resize ≤ 72 | `Compact` | Não | Desmonta o painel (outro display) |
| `Collapsing` | resize ≤ 72 | `Compact` | Não | Foco volta ao botão |
| `Compact` | recolher | `Compact` | Sim | No-op |

### 7.2 Formulário de conexão

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Submitting: Conectar/Renovar
  Submitting --> Success: ok
  Submitting --> Error: erro
  Success --> Idle: PAT limpo
  Error --> Idle: usuário edita
  Error --> Submitting: tentar de novo
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Idle` | submit válido | `Submitting` | Não | Desabilita campos |
| `Idle` | submit inválido | `Idle` | Não | Erros inline |
| `Submitting` | ok | `Success` | Não | Limpa PAT; mostra status |
| `Submitting` | erro | `Error` | Não | Mantém campos; mensagem |
| `Submitting` | segundo submit | `Submitting` | Sim | Ignorado |
| `Error` | editar | `Idle` | Não | Limpa erro |

### 7.3 Comando

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Pending: run()
  Pending --> Success: ok
  Pending --> Error: erro
  Success --> Idle: reset/próxima ação
  Error --> Idle: reset/próxima ação
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Idle` | `run` | `Pending` | Não | Desabilita o controle |
| `Pending` | `run` | `Pending` | Sim | Ignorado |
| `Pending` | ok | `Success` | Não | Atualiza estado |
| `Pending` | erro | `Error` | Não | Mensagem mapeada |
| `Success`/`Error` | `run` | `Pending` | Não | Nova ação |

## 8. Fluxos detalhados

### 8.1 Mount da barra

```mermaid
sequenceDiagram
  participant B as BarApp
  participant S as BarStore
  participant A as window.awa.bar
  B->>S: create + subscribe
  S->>A: getState()
  A-->>S: BarBootstrap
  S->>S: aplica state.revision + focus.revision
  S->>A: onSnapshot/onTick/onState/onWarning
  Note over S: pushes com revisão maior vencem; ticks da sessão atual
```

- O primeiro paint mostra a barra compacta com skeleton; o bootstrap preenche título/timer.
- Se o bootstrap falhar, a barra mostra um estado de erro com “Recarregar” (reload do renderer).
- As assinaturas são removidas no unmount.

### 8.2 Selecionar uma task

```mermaid
sequenceDiagram
  participant U as Usuário
  participant L as TaskRow
  participant A as window.awa.bar
  participant M as Main
  U->>L: clique
  L->>A: selectTask(id, commandId)
  A->>M: focus:select
  M-->>A: SelectTaskResult + push snapshot
  A-->>L: resultado
  L->>L: aplica snapshot (maior revisão)
  L->>A: getDetails(id)
  A-->>L: texto/stale
  L->>A: getTotals(ids) (após troca)
```

- A UI não muda o foco de forma otimista; o main confirma.
- O botão fica desabilitado durante o invoke; a seleção da task já em foco é no-op.
- A lista mantém o painel aberto; a linha em foco é marcada; o total da task anterior é atualizado via novo `getTotals`.

### 8.3 Expandir e carregar detalhes

```mermaid
sequenceDiagram
  participant U as Usuário
  participant C as CompactBar
  participant A as window.awa.bar
  participant M as Main
  participant G as Gateway
  U->>C: clique em expandir/lista
  C->>A: setExpanded(true)
  A->>M: bar:setExpanded
  M->>M: resize 56→584
  M-->>C: resize (innerHeight 584)
  C->>C: renderiza ExpandedPanel
  C->>A: refresh('expand')
  C->>A: getDetails(foco)
  A->>G: cache/detalhes
  G-->>A: texto/stale
  A-->>C: dados
```

- O resize é a fonte de verdade do estado expandido; se outro display expandir, o resize ≤ 72 recolhe esta barra.
- A rede não bloqueia o resize; o painel mostra skeleton/aviso.
- Após `openWorkItem` resolver, a barra recolhe (`setExpanded(false)`) para liberar a tela.

### 8.4 Tick do timer

```mermaid
sequenceDiagram
  participant M as Main
  participant A as window.awa.bar
  participant T as TimerText/LiveTotal
  M->>A: focus:tick (1 Hz)
  A->>A: valida sessionId/ordem
  A->>T: notifica apenas assinantes
  T->>T: formata totalMs
```

- `TimerText` no compacto e `LiveTotal` na linha em foco assinam; a lista e o Settings não.
- O tick não atualiza o estado global; evita re-render de 100 linhas por segundo.

### 8.5 Aviso e ação

```mermaid
sequenceDiagram
  participant M as Main
  participant A as window.awa.bar
  participant B as WarningBanner
  participant U as Usuário
  M->>A: bar:state.warnings
  A->>B: renderiza
  U->>B: ação (retry/renew-pat/open-settings)
  alt retry de transição
    B->>M: warning:retryTransition
  else refresh
    B->>M: cache:refresh('manual')
  else renovar/abrir Settings
    B->>M: bar:openSettings
  end
  M-->>B: resultado/estado
```

- A UI não inventa mensagens com título; usa `WarningView.message`.
- Ação `renew-pat`/`open-settings` abre Settings; a renovação acontece lá.
- A ação `retry` de conexão chama refresh; a de transição chama retry.
- Avisos de status de conexão só aparecem quando o status atual corresponde (`ADO_NOT_CONNECTED` em `disconnected`, `ADO_OFFLINE` em `offline`, auth em `expired`/`forbidden`/`missing-secret`); avisos antigos são suprimidos após conectar.
- Ao abrir Settings por uma ação de aviso, o painel expandido é recolhido antes; Settings recebe foco e fica em primeiro plano.
- Na Settings, os avisos são informativos: renovação/reconexão/tokens são ações disponíveis; o retry de transição/refresh fica na barra.

### 8.6 Settings: conexão

```mermaid
sequenceDiagram
  participant U as Usuário
  participant F as ConnectionForm
  participant A as window.awa.settings
  participant M as Main
  U->>F: org, projeto, PAT
  F->>F: validação local
  F->>A: connect(input)
  A->>M: settings:connect
  alt ok
    M-->>A: SettingsState
    A-->>F: estado
    F->>F: limpa PAT; mostra conectado
  else erro
    M-->>A: IpcError
    A-->>F: erro
    F->>F: mantém campos; mensagem mapeada
  end
```

- O PAT existe no estado do formulário até o sucesso; depois é descartado.
- A UI não mostra “PAT salvo” antes de `ok`.
- Se o escopo for o mesmo da conexão atual, o formulário usa `renewPat` (sem reset de histórico).

### 8.7 Settings: troca de projeto/organização

```mermaid
sequenceDiagram
  participant U as Usuário
  participant D as ConfirmDialog
  participant A as window.awa.settings
  participant M as Main
  U->>D: Trocar projeto/organização
  D->>D: confirma consequências
  D->>A: changeProject/changeOrganization
  A->>M: IPC
  M-->>A: SettingsState/erro
  A-->>D: fecha/mostra erro
```

- Projeto: encerra o foco e limpa o cache; histórico preservado.
- Organização: remove PAT/histórico; exige novo PAT.
- O diálogo prende o foco; `Esc` cancela; o foco volta ao botão de origem.

### 8.8 Settings: preferências e atalho

```mermaid
sequenceDiagram
  participant U as Usuário
  participant P as PreferencesCard
  participant R as ShortcutRecorder
  participant A as window.awa.settings
  participant M as Main
  U->>P: altera automação/atalho
  P->>A: save({campos alterados})
  A->>M: settings:save
  alt atalho ocupado
    M-->>A: WINDOW_SHORTCUT_CONFLICT
    A-->>P: erro inline; valor anterior
  else ok
    M-->>A: SettingsState
    A-->>P: confirma
  end
```

- O gravador captura a combinação, valida localmente e mostra um label legível.
- O main é a autoridade; se o registro falhar, a UI reverte ao atalho anterior.
- `Esc` durante a gravação cancela; não fecha a janela.

## 9. Algoritmos

### 9.1 Formatação de tempo

```text
formatDuration(ms):
  s = max(0, floor(ms / 1000))
  h = floor(s / 3600)
  m = floor((s % 3600) / 60)
  sec = s % 60
  se h > 0: `${h}:${pad(m)}:${pad(sec)}`
  senão: `${m}:${pad(sec)}`
```

- **Complexidade:** O(1).
- **Casos de borda:** negativo → 0; > 99 h → horas com mais dígitos; `NaN` → `0:00`; locale não afeta (dígitos tabulares).
- **Critério de parada:** string curta, sem dependência de fuso.

### 9.2 Lista e paginação

```text
visibleTasks():
  items = cache.items
  focused = items.find(id == focus.id)
  ordered = focused ? [focused, ...items.filter(id != focus.id)] : items
  return ordered.slice(0, visibleCount)

onShowMore: visibleCount += 100
se cache.revision mudou: visibleCount = 100 (ou mantém se menor)
```

- **Complexidade:** O(n) por render; n ≤ 5000; a página é 100.
- **Casos de borda:** foco fora do cache (item removido/concluído) → mostra aviso e não duplica; lista vazia; cache mudou durante a paginação.
- **Critério de parada:** no máximo `visibleCount` linhas no DOM; o botão “Mostrar mais” para quando acabar.

### 9.3 Total em foco

```text
totalFor(id):
  se id == focus.id e tick.sessionId == focus.sessionId:
    return tick.totalMs
  return totals[id] ?? 0
```

- **Complexidade:** O(1).
- **Casos de borda:** tick atrasado de outra sessão (ignorado); total ausente (0); troca de foco (refetch).
- **Critério de parada:** nunca negativo; arredondado apenas na formatação.

### 9.4 Estado e cor

```text
stateColor(category):
  Proposed → neutral
  InProgress → accent
  Resolved → warning
  Completed → success
  Removed → danger
  Unknown → muted
```

- O texto exibido é `item.state` (nome real), não a categoria.
- **Acessibilidade:** a cor não é o único sinal; o texto do estado está sempre visível.
- **Casos de borda:** estado desconhecido; categoria ausente; estado com nome longo (truncar com tooltip).

### 9.5 Mensagens de erro

```text
messageFor(error):
  switch error.code:
    ADO_UNAUTHORIZED → "PAT inválido ou expirado."
    ADO_FORBIDDEN → "O PAT não tem permissão para work items."
    ADO_NOT_FOUND → "Organização ou projeto não encontrado."
    ADO_NETWORK/ADO_TIMEOUT → "Não foi possível falar com o Azure DevOps."
    SECRET_UNAVAILABLE → "O Windows Credential Manager não está disponível."
    STORE_READ_ONLY → "Não foi possível gravar a configuração."
    WINDOW_SHORTCUT_CONFLICT → "Esse atalho já está em uso."
    WINDOW_SHORTCUT_INVALID → "Atalho inválido. Use ao menos um modificador e uma tecla."
    IPC_RATE_LIMITED/IPC_BUSY → "Aguarde um instante e tente novamente."
    default → error.message || "Ocorreu um erro. Tente novamente."
```

- **Sem PII:** as mensagens do main são genéricas; a UI não inclui título/corpo.
- **Acessibilidade:** erros usam `role="alert"`/`aria-live`; o foco vai ao primeiro campo inválido no submit.

### 9.6 Gravador de atalho

```text
onKeyDown(e):
  se e.key == Escape: cancelar
  se e.key é apenas modificador: mostrar "aguardando tecla"
  partes = []
  se e.ctrlKey: CommandOrControl
  se e.altKey: Alt
  se e.shiftKey: Shift
  se e.metaKey: Super
  partes.push(normalizeKey(e))
  se partes.length < 2: inválido
  return partes.join('+')
```

- **Complexidade:** O(1).
- **Casos de borda:** teclas reservadas; layout ABNT; combinação só de modificadores; `Esc` cancela; repetição de tecla.
- **Critério de parada:** uma combinação capturada ou cancelamento.

## 10. Tratamento de erros

| Classe | Detecção | Resposta | Retry? | Log | Alerta? |
|---|---|---|---|---|---|
| Falha no bootstrap | `getState` retorna erro | Tela de erro com “Recarregar” | Sim, manual | `console.error` (dev) | Não |
| Erro de comando | `IpcResult.error` | Inline/toast mapeado | Conforme código | — | Não |
| Rate limit/busy | `IPC_RATE_LIMITED`/`IPC_BUSY` | Mensagem; botão reabilita | Sim, após prazo | — | Não |
| PAT inválido | `ADO_UNAUTHORIZED` | Banner + abrir Settings | Manual | — | Não |
| Permissão | `ADO_FORBIDDEN` | Banner + abrir Settings | Manual | — | Não |
| Offline | `ADO_NETWORK`/`ADO_TIMEOUT` | Cache + aviso; retry | Manual | — | Não |
| Store read-only | `STORE_*` | Aviso; não perder formulário | Manual | — | Não |
| Atalho em conflito | `WINDOW_SHORTCUT_CONFLICT` | Erro inline; valor anterior | Manual | — | Não |
| Detalhes indisponíveis | `details=null` | Texto “Não foi possível carregar” | Ao reabrir/TTL | — | Não |
| Erro de render | Error boundary | Fallback com “Recarregar” | Sim | `console.error` (dev) | Não |
| Renderer crash | Main recria a janela | Bootstrap novo | Automático (main) | Main loga | Sim (main) |

**Error boundary:** cada entry point tem um boundary que mostra uma mensagem genérica, um botão “Recarregar” (`window.location.reload()`) e não renderiza o erro bruto. O main continua com o timer/store; a janela recarrega e chama `getState`.

## 11. Concorrência e consistência

- **Main autoritativo.** O renderer não altera foco, cache, configuração ou PAT de forma otimista; envia comandos e aplica o estado retornado/push.
- **Revisões.** `applyState`/`applyFocus` descartam revisões antigas; um invoke atrasado não regride um push mais novo.
- **Ticks.** Apenas a sessão atual; `elapsedMs` não decrescente; assinantes isolados.
- **Comandos.** `useCommand` ignora duplo submit; botões desabilitados; o main também serializa.
- **Troca de escopo.** O Settings desabilita o formulário durante a operação; a barra recebe o novo estado; o painel não fica com dados do escopo antigo (o cache/foco são limpos pelo main).
- **Duas barras.** Cada renderer tem seu store; o main fan-out; o Window Manager garante uma expansão por vez; o resize sincroniza o renderer recolhido.
- **Settings e barra.** Stores independentes; o Settings não recebe ticks; a barra não recebe o formulário/PAT.
- **Desmontagem.** Assinaturas removidas; respostas de invoke após unmount são ignoradas; o campo PAT é descartado.
- **Reload/crash.** O renderer recarrega e refaz o bootstrap; o main mantém o estado.
- **Sem storage.** Nenhum `localStorage`, `sessionStorage`, `IndexedDB` ou cookie é usado pela UI.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_UI_COMPACT_THRESHOLD_DIP` | `72` | Não | Não | `innerHeight` acima disso = expandido |
| `AWA_UI_TASK_PAGE_SIZE` | `100` | Não | Não | Linhas por página da lista |
| `AWA_UI_TOAST_TTL_MS` | `5000` | Não | Não | Auto-dismiss de toasts |
| `AWA_UI_COMMAND_ID_PREFIX` | `ui` | Não | Não | Prefixo de `commandId` (ex.: `ui-<uuid>`) |
| `AWA_UI_DETAILS_MAX_RENDER_CHARS` | `64000` | Não | Não | Limite defensivo de texto renderizado |
| `AWA_UI_SHORTCUT_MAX_CHARS` | `64` | Não | Não | Limite do gravador |

Nenhuma é segredo. O PAT nunca é configuração de UI.

## 13. Observabilidade

A UI não grava logs em arquivo na v1 (o Logger é do main). A observabilidade de comandos/erros de IPC vem do main ([IPC §13](./ipc-bridge.md#13-observabilidade)).

| Sinal | Onde | Uso |
|---|---|---|
| `ipc.command.*` | main | Latência/erros de comandos disparados pela UI |
| `window.*` | main | Janelas, atalho, startup, shutdown |
| `focus.*` / `ado.*` | main | Timer e integração |
| `console.error` | renderer (dev) | Depuração local; não vai para arquivo |
| Error boundary | renderer | Fallback visual; recarrega |

- **Sem telemetria** e sem envio de conteúdo de work item.
- **Sem log de título/PAT** no renderer; nenhuma chamada `console.log` em produção.
- **Performance:** medir com React Profiler em dev; `TimerText`/`LiveTotal` devem ser os únicos a re-renderizar no tick; a lista não deve re-renderizar no tick.
- **NFR-1/2/3:** o main mede comandos/janelas; a UI é validada por testes de render count e pela matriz manual.

## 14. Testabilidade

**Ferramentas:** Vitest + React Testing Library + jsdom; `@testing-library/user-event`; `jest-dom` (ou matchers equivalentes). Sem Electron nos testes de componente.

**Fake da API:**

```ts
export function createFakeAwa(): AwaApi & { emitSnapshot(...); emitTick(...); emitState(...) } {
  // implementa os métodos com filas de resposta e emissores de eventos
}
```

- O fake implementa exatamente `AwaApi`; um teste de tipo garante a paridade.
- Fixtures de `BarBootstrap`, `BarState`, `FocusSnapshot`, `SettingsState`, `DetailsResult`, warnings e erros.
- `window.awa` é injetado antes do render; `window.innerHeight` é mockado para simular compacto/expandido.

**Bar UI — cenários:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Bootstrap | Título, estado e tempo; revisões aplicadas |
| 2 | Tick | Apenas timer/linha em foco re-renderiza; tick antigo ignorado |
| 3 | Revisão | Push maior vence; resposta antiga não regride |
| 4 | Lista | Ordena foco primeiro; 100 itens; “Mostrar mais” |
| 5 | Selecionar | `selectTask` chamado; botão desabilitado; foco atualiza |
| 6 | Expandir | `setExpanded(true)`; painel após resize |
| 7 | Recolher/Esc | `setExpanded(false)`; foco volta |
| 8 | Outro display expande | Resize ≤72 recolhe o painel |
| 9 | Aviso PAT | Banner; ação abre Settings |
| 10 | Aviso pendência | Retry chama `retryTransition` |
| 11 | Offline | Cache + aviso; sem tela vazia |
| 12 | Sem conexão | Empty state + Configurar |
| 13 | HTML hostil | `<script>`/`onerror` como texto; nenhum nó executável |
| 14 | Título longo | Ellipsis; sem overflow |
| 15 | Largura estreita | Tabs Tasks/Detalhes |
| 16 | Largura ampla | Duas colunas |
| 17 | Teclado | Tab/Enter/Esc; `aria-expanded`/`aria-current` |
| 18 | Erro de bootstrap | Fallback com Recarregar |
| 19 | Error boundary | Fallback; sem stack/PAT |

**Settings UI — cenários:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Bootstrap | Org/projeto/status; `hasPat` booleano |
| 2 | Conectar ok | PAT limpo; status conectado |
| 3 | Conectar 401 | PAT mantido; mensagem de credencial |
| 4 | Conectar 403 | Mensagem de permissão |
| 5 | Conectar rede | Mensagem de rede; campos mantidos |
| 6 | Renovar PAT | Usa `renewPat`; limpa campo |
| 7 | Trocar projeto | Confirma; `changeProject`; histórico preservado |
| 8 | Trocar organização | Confirma; `changeOrganization`; aviso de reset |
| 9 | Automação | `settings.save`; erro reverte |
| 10 | Atalho válido | Salva; label legível |
| 11 | Atalho ocupado | Erro inline; valor anterior |
| 12 | Atalho inválido | Erro local; sem IPC |
| 13 | PAT nunca pré-preenchido | Campo vazio mesmo com `hasPat` |
| 14 | Fechar durante pending | Sem crash; resultado ignorado |
| 15 | Diálogo | Foco preso; Esc cancela; foco retorna |
| 16 | Sobre | Versão/plataforma |
| 17 | Sem PAT | Mensagem de reconexão |
| 18 | Teclado/erros | Labels, `aria-invalid`, foco no campo |

**Performance:**

- Teste de render count: 10 ticks → `TimerText` 10 renders; `TaskList` 0; `SettingsApp` 0.
- Lista com 100 itens renderiza em < 50 ms no ambiente de teste; sem re-render no tick.
- Bundle da barra não importa Settings e vice-versa (checagem de build/chunk).

**Acessibilidade:**

- `axe-core` em dev/test para violações básicas (roles, labels, contraste não é coberto em jsdom).
- Verificação manual de contraste, foco visível e ordem de tabulação; `prefers-reduced-motion` e `forced-colors` cobertos no gate empacotado.
- Zoom 200%: breakpoint `max-width: 340px` reduz paddings/tipografia; expandida usa título em duas linhas e o Settings rola internamente. Recolhida (`max-height: 40px`) usa uma linha, oculta a meta e mantém timer/controles sem clipping.

**Manual:** a matriz do [Window & Shortcut Manager §14](./window-shortcut-manager.md#14-testabilidade) cobre DPI/monitores; adicionar título longo, 100+ tasks, PAT expirado, offline, pendência e atalho em conflito.

## 15. Rastreabilidade

| Requisito / critério de aceite | Componente | Contrato/API | Teste |
|---|---|---|---|
| FR-2 — barra compacta/expansível | `CompactBar`, `ExpandedPanel` | `bar:getState`, `bar:setExpanded` | Bar 1, 6, 7 |
| FR-3 — título/estado/tempo/detalhes/link | `CompactBar`, `TaskDetails` | `bar:getDetails`, `bar:openWorkItem` | Bar 1, 4, 13 |
| FR-4 — timer e seleção | `TimerText`, `TaskRow` | `bar:selectTask`, `focus:tick` | Bar 2, 5 |
| FR-5 — transição/pendência | `WarningBanner` | `bar:retryTransition` | Bar 10 |
| FR-6 — PAT sem leitura | `ConnectionCard`, `PatField` | `settings:getState/connect` | Settings 1, 13 |
| FR-7 — cache/refresh | `TaskList`, `BarApp` | `bar:getState/refresh` | Bar 4, 11 |
| FR-8 — avisos e ações | `WarningBanner`, refresh/retry | `bar:openSettings`, refresh/retry | Bar 9–11 |
| FR-10 — configuração/troca | `SettingsApp`, formulários | `settings:*` | Settings 2–12 |
| NFR-1 — atualização rápida | store revisado + push | `focus:snapshot`/`bar:state` | Bar 2, 3 |
| NFR-2 — memória/CPU | assinaturas isoladas; paginação; Settings sob demanda | — | Performance |
| NFR-3 — startup | skeleton + cache | `bar:getState` | Bar 1 |
| NFR-4 — offline | cache + aviso | `bar:state` | Bar 11 |
| NFR-5 — sem HTML/PAT | texto React; campo transitório | — | Bar 13; Settings 13 |
| NFR-8 — DPI/largura | CSS responsivo; ellipsis | — | Bar 14–16; manual |
| NFR-9 — testes/contratos | `AwaApi`, fake, RTL | §14 | Todos |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- O tema é dark-only, conforme o design aprovado; um seletor manual fica para uma versão futura.
- A lista usa paginação de 100 em vez de virtualização; se o uso real mostrar listas grandes, avaliar virtualização.
- O painel expandido não fecha ao clicar fora; usa recolher/Esc. Se o uso real pedir, adicionar blur com atraso.
- O link de detalhes abre o navegador e recolhe o painel; o comportamento pode ser ajustado após uso real.
- O renderer não grava log em arquivo; erros de IPC são logados no main. Uma tela de diagnóstico fica para uma versão futura.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0001](../../adr/0001-electron-react-como-runtime-desktop.md) | Electron + React + TypeScript como runtime desktop | Accepted | Dois renderers React; preload tipado |
| [0002](../../adr/0002-uma-janela-de-barra-por-monitor.md) | Uma janela de barra por monitor | Accepted | Um `BarApp` por janela; estado local por display |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | Stores revisados; sem cálculo autoritativo no renderer |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Campo transitório; sem getter; sem storage |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | Dois entry points; assets locais; CSP |
