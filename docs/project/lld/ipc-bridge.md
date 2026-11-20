# LOW-LEVEL DESIGN (LLD): IPC Bridge

> **Status:** final
> **Versão:** 1.1
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Baseline compartilhado:** [README](./README.md)
> **Depende de:** [Focus & Timer Engine](./focus-timer-engine.md), [Persistence](./persistence.md), [Secret Store](./secret-store.md), [Logger](./logging.md), [Azure DevOps Gateway](./azure-devops-gateway.md)
>
> **v1.1 (aditivo, fase 3):** acrescenta `bar:openSettings` para a barra abrir a janela de Settings a partir de um aviso. Nenhum contrato existente muda.

## 1. Escopo e baseline

Este documento cobre a **IPC Bridge** entre o processo principal, o preload e os renderers: canais tipados, validação de payload, autorização por janela, limites de taxa, composição de snapshots, publicação de eventos e política de segurança do renderer.

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| FR-2 | Expõe os comandos da barra e o estado necessário para mostrar/ocultar e fixar tasks |
| FR-3 | Entrega lista, foco, detalhes e link de abertura sem HTML ativo |
| FR-4 | Encaminha seleção e recebe ticks do timer sem bloquear a UI |
| FR-5 | Encaminha o retry explícito da transição pendente |
| FR-6 | Expõe `hasPat` e a conexão, nunca o PAT |
| FR-7 | Dispara refresh ao abrir/expandir; entrega cache imediatamente |
| FR-8 | Entrega avisos persistentes e ações (`retry`, `renew-pat`) |
| FR-10 | Expõe configuração, conexão e troca de escopo apenas à Settings UI |
| NFR-1 | Snapshot e tick são leves; comandos ≤ 50 ms p95 no caminho local |
| NFR-5 | `contextIsolation` e `sandbox` ativos; sem Node no renderer; PAT sem getter; remetente validado |
| NFR-8 | Cada barra é uma janela registrada por display; a IPC não depende de geometria |
| NFR-9 | Contratos tipados, schemas Zod e testes de autorização por papel |

**Critérios de aceite:**

1. Nenhum renderer tem acesso a `ipcRenderer`, `require`, `process` ou ao filesystem.
2. A Bar UI não consegue chamar canais de Settings; a Settings UI não consegue chamar canais da Bar.
3. Um remetente não registrado, um iframe ou uma URL fora do app é rejeitado com `IPC_UNAUTHORIZED`.
4. Todo payload de entrada é validado por Zod; campos desconhecidos são rejeitados.
5. O PAT nunca é retornado por nenhum canal; a Settings UI recebe apenas `hasPat`.
6. `focus:snapshot`, `focus:tick` e `focus:warning` chegam apenas às barras; `settings:state` apenas à janela de Settings.
7. A UI aplica snapshots por `revision` e ignora revisões antigas.
8. Nenhum evento de tick é enviado a janelas destruídas; nenhuma janela recebe estado após `close`.
9. Limites de taxa e operações longas devolvem `IPC_RATE_LIMITED`/`IPC_BUSY`, nunca travam o main.
10. `openWorkItem`/`openTokenPage` constroem a URL no main; o renderer nunca fornece uma URL arbitrária.
11. A política de segurança bloqueia navegação para fora do app, `window.open`, webviews e permissões do Chromium.
12. Nenhum log de IPC contém payload, PAT ou título.

**Fora do escopo:**

- Criação, posicionamento e ciclo de vida das janelas (`window-shortcut-manager.md`, fase 3).
- Componentes React e estado de expansão local (`ui.md`, fase 3).
- Regras de negócio do foco, do cache e da transição (fases 1 e 2).
- Atalho global e bandeja (fase 3).

## 2. Convenções

- O preload expõe **apenas métodos nomeados** em `window.awa`; não existe `invoke`/`send` genérico.
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`.
- A IPC é dividida em `invoke` (request/response) e `event` (push main → renderer). Não há `send` do renderer para o main fora dos métodos.
- Todo comando tem papel (`bar` ou `settings`), schema Zod `.strict()` e classe de taxa (`read`/`mutating`).
- O papel vem do `WindowRegistry` (main), nunca de um campo do payload ou da query string.
- O retorno é sempre `IpcResult<T>`; o handler não lança para o renderer.
- Nenhum payload de IPC é logado. O log registra canal, papel, `commandId`, duração e código.
- O PAT só aparece no payload de `settings:connect`/`settings:renewPat` durante a digitação; nunca no retorno.
- A URL externa é construída no main e validada por host; o renderer só envia IDs.
- O canal é versionado pelo nome; uma mudança incompatível usa `.v2`.

## 3. Estrutura de módulos

```text
src/main/ipc/
├── ipc-router.ts          # registro de canais, validação, autorização e envelope
├── channels.ts            # definição declarativa dos canais e papéis
├── sender.ts              # validação de webContents/frame/URL
├── window-registry.ts     # papéis, displayId e ciclo das janelas
├── rate-limit.ts          # token bucket por janela/classe
├── in-flight.ts           # lock de operações longas (connect/change)
├── snapshot-composer.ts   # BarState, SettingsState e revisão
├── event-publisher.ts     # fan-out e debounce
├── security-policy.ts     # CSP, navegação, permissões e webviews
├── external-links.ts      # construção/abertura de URLs permitidas
├── ipc-errors.ts          # IpcError e mapeamento
└── transport.ts           # IpcTransport (ipcMain) e WebContentsPort
src/preload/
├── index.ts               # contextBridge.exposeInMainWorld('awa', api)
└── api.ts                 # implementação tipada dos métodos
src/shared/contracts/
├── ipc.ts                 # IpcResult, IpcError, canais
├── bar.ts                 # BarState, BarBootstrap, CacheView
├── settings.ts            # SettingsState, inputs
└── events.ts              # FocusSnapshot, FocusTick, FocusWarning
```

| Módulo | Propósito |
|---|---|
| `ipc-router.ts` | Recebe a chamada, valida remetente/payload/taxa, executa e devolve envelope |
| `channels.ts` | Fonte única de canais, papéis, schemas e handlers |
| `sender.ts` | Confirma janela registrada, frame principal e URL confiável |
| `window-registry.ts` | Associa `webContents.id` a `bar`/`settings` e ao display |
| `rate-limit.ts` | Impede rajadas de comandos por janela |
| `in-flight.ts` | Impede connect/change concorrente |
| `snapshot-composer.ts` | Monta os estados por papel, com revisão e avisos |
| `event-publisher.ts` | Entrega eventos às janelas certas, sem vazar títulos |
| `security-policy.ts` | CSP, navegação, permissões e webviews |
| `external-links.ts` | Constrói e abre apenas URLs do Azure DevOps permitidas |
| `transport.ts` | Isola Electron para testes |

## 4. Classes e módulos

```mermaid
classDiagram
  class IpcRouter {
    -channels: Map~string, ChannelDef~
    -registry: WindowRegistry
    -limiter: RateLimiter
    -inFlight: InFlight
    +register(def) void
    +handle(ctx, channel, payload) Promise~IpcResult~
  }
  class WindowRegistry {
    -windows: Map~number, WindowEntry~
    +register(id, role, displayId) void
    +unregister(id) void
    +roleOf(id) WindowRole | null
    +bars() WindowEntry[]
    +settings() WindowEntry | null
  }
  class SenderValidator {
    -registry: WindowRegistry
    -policy: SecurityPolicy
    +validate(event, expectedRole) ValidationResult
  }
  class RateLimiter {
    -buckets: Map~string, Bucket~
    +consume(key, class) RateResult
  }
  class InFlight {
    -keys: Set~string~
    +run(key, fn) Promise~T~
  }
  class SnapshotComposer {
    -focus: FocusReader
    -gateway: GatewayReader
    -store: StoreReader
    -config: ConfigReader
    +composeBar() BarState
    +composeSettings() SettingsState
    +barBootstrap() BarBootstrap
  }
  class EventPublisher {
    -registry: WindowRegistry
    -transport: WebContentsPort
    +publishBars(channel, payload) void
    +publishSettings(channel, payload) void
    +publishState() void
  }
  class SecurityPolicy {
    +apply(session) void
    +isTrustedFrame(url, role) boolean
  }
  class IpcTransport {
    <<interface>>
    +handle(channel, handler) void
  }
  IpcRouter --> SenderValidator
  IpcRouter --> RateLimiter
  IpcRouter --> InFlight
  IpcRouter --> IpcTransport
  SenderValidator --> WindowRegistry
  SenderValidator --> SecurityPolicy
  EventPublisher --> WindowRegistry
  EventPublisher --> WebContentsPort
  SnapshotComposer --> FocusReader
  SnapshotComposer --> GatewayReader
  SnapshotComposer --> StoreReader
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `IpcRouter` | Pipeline de autorização/validação/execução | Chain of Responsibility | FR-5, NFR-5 |
| `WindowRegistry` | Papéis e display das janelas | Registry | FR-2, FR-10 |
| `SenderValidator` | Remetente confiável | Guard | NFR-5 |
| `RateLimiter` | Token bucket | Rate limiter | NFR-5 |
| `InFlight` | Operações longas exclusivas | Mutex | NFR-1 |
| `SnapshotComposer` | Estados por papel | Composer | FR-3, FR-7, FR-8 |
| `EventPublisher` | Fan-out e debounce | Observer | FR-4, NFR-1 |
| `SecurityPolicy` | CSP/navegação/permissões | Policy | NFR-5 |
| `IpcTransport` | Isola Electron | Port | NFR-9 |

## 5. Contratos de API

### 5.1 Envelope comum

```ts
export type IpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: IpcError };

export interface IpcError {
  code: string;
  message: string;
  retryable: boolean;
  /** Caminhos de campos inválidos; nunca valores. */
  details?: string[];
  /** Para IPC_RATE_LIMITED/IPC_BUSY. */
  retryAfterMs?: number;
}
```

- **Códigos de infraestrutura:** `IPC_UNAUTHORIZED`, `IPC_INVALID_ARGUMENT`, `IPC_RATE_LIMITED`, `IPC_BUSY`, `IPC_PAYLOAD_TOO_LARGE`, `IPC_INTERNAL`.
- **Códigos de domínio:** `FOCUS_*`, `STORE_*`, `SECRET_*`, `ADO_*`, `WINDOW_*`, preservados pelo router.
- **Mensagens:** curtas, em pt-BR, sem payload, caminho, título, descrição ou PAT.
- **Erros desconhecidos:** o router loga `error.name`/`code` (sem stack no arquivo) e devolve `IPC_INTERNAL` com mensagem genérica.

### 5.2 Matriz de canais

| Canal | Tipo | Papel | Rate class | Idempotente? | Resposta |
|---|---|---|---|---|---|
| `bar:getState` | invoke | bar | read | Sim | `BarBootstrap` |
| `focus:select` | invoke | bar | mutating | Sim (mesmo ID = no-op) | `SelectTaskResult` |
| `focus:totals` | invoke | bar | read | Sim | `WorkItemTotal[]` |
| `cache:refresh` | invoke | bar | mutating | Sim (single-flight) | `RefreshResult` |
| `details:get` | invoke | bar | read | Sim (single-flight por item) | `DetailsResult` |
| `bar:setExpanded` | invoke | bar | mutating | Sim (estado final) | `{ expanded: boolean }` |
| `warning:retryTransition` | invoke | bar | mutating | Sim (uma tentativa por chamada) | `{ attempted: boolean }` |
| `workitem:open` | invoke | bar | read | Sim (abre o navegador) | `{ opened: boolean }` |
| `bar:openSettings` | invoke | bar | read | Sim (foca a existente) | `{ opened: boolean }` |
| `settings:getState` | invoke | settings | read | Sim | `SettingsState` |
| `settings:connect` | invoke | settings | mutating (longa) | Não (valida e grava) | `SettingsState` |
| `settings:renewPat` | invoke | settings | mutating (longa) | Não (valida e grava) | `SettingsState` |
| `settings:save` | invoke | settings | mutating | Sim (last-write-wins) | `SettingsState` |
| `settings:changeProject` | invoke | settings | mutating (longa) | Sim (escopo final) | `SettingsState` |
| `settings:changeOrganization` | invoke | settings | mutating (longa) | Não (reset) | `SettingsState` |
| `settings:openTokenPage` | invoke | settings | read | Sim (abre o navegador) | `{ opened: boolean }` |
| `app:getInfo` | invoke | bar/settings | read | Sim | `AppInfo` |
| `focus:snapshot` | event | bar | — | Sim (revisão) | `FocusSnapshot` |
| `focus:tick` | event | bar | — | Sim (sessionId) | `FocusTick` |
| `focus:warning` | event | bar | — | Sim (código) | `FocusWarning` |
| `bar:state` | event | bar | — | Sim (revisão) | `BarState` |
| `settings:state` | event | settings | — | Sim (revisão) | `SettingsState` |

**Paginação:** não se aplica. `focus:totals` limita a 1000 IDs por chamada; a lista da barra é o cache (≤ 5000 itens) e não é paginada na v1.

**Versionamento:** nomes de canal são v1; uma mudança incompatível cria `*.v2` e mantém o antigo durante a transição.

### 5.3 `bar:getState` — bootstrap da barra

- **Requisito:** FR-2, FR-3, FR-7, NFR-3.
- **Auth:** papel `bar`.
- **Request:** vazio.
- **Response:**

```json
{
  "ok": true,
  "value": {
    "state": {
      "revision": 42,
      "scope": { "organization": "contoso", "project": "Portal" },
      "connection": {
        "status": "connected",
        "lastRefreshAtUtc": "2026-11-20T12:00:00.000Z",
        "nextRefreshAllowedAtUtc": null
      },
      "cache": {
        "fetchedAtUtc": "2026-11-20T12:00:00.000Z",
        "stale": false,
        "items": [
          {
            "workItemId": 1234,
            "title": "Corrigir cálculo de frete",
            "state": "Active",
            "category": "InProgress",
            "workItemType": "Bug",
            "url": "https://dev.azure.com/contoso/Portal/_workitems/edit/1234",
            "changedAtUtc": "2026-11-19T18:00:00.000Z"
          }
        ]
      },
      "pendingTransition": null,
      "warnings": []
    },
    "focus": {
      "revision": 17,
      "focus": {
        "workItemId": 1234,
        "sessionId": "0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10",
        "startedAtUtc": "2026-11-20T12:00:00.000Z",
        "elapsedMs": 61000,
        "totalMs": 1861000,
        "suspended": false
      },
      "updatedAtUtc": "2026-11-20T12:01:01.000Z"
    }
  }
}
```

- **Semântica:** devolve o estado completo para o mount da barra. `state.revision` e `focus.revision` são independentes. Um push recebido durante o invoke pode ter revisão maior; a UI aplica a maior.
- **Erros:** `IPC_UNAUTHORIZED`.
- **Rate limit:** read bucket.

### 5.4 `focus:select` — fixar/trocar task

- **Requisito:** FR-4, FR-9, NFR-1.
- **Auth:** papel `bar`.
- **Request:**

```json
{
  "workItemId": 1234,
  "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C"
}
```

- **Response:** `SelectTaskResult` da fase 1 ([focus-timer-engine.md §5](./focus-timer-engine.md#5-contratos-de-api)).
- **Semântica:** o router valida `workItemId`/`commandId` e chama `FocusEngine.select`; a UI aplica o `snapshot` devolvido se a revisão for maior que a última.
- **Erros:** `FOCUS_INVALID_WORK_ITEM`, `FOCUS_NOT_RESTORED`, `FOCUS_SHUTTING_DOWN`, `FOCUS_ENGINE_CLOSED`, `IPC_RATE_LIMITED`.
- **Rate limit:** mutating bucket (5/s, burst 10).
- **Idempotência:** o mesmo `workItemId` é no-op no engine.

### 5.5 `focus:totals` — acumulado por task

- **Requisito:** FR-4.
- **Auth:** papel `bar`.
- **Request:**

```json
{ "workItemIds": [1234, 5678] }
```

- **Response:** `{ "totals": [{ "workItemId": 1234, "totalMs": 1861000 }], "revision": 42 }`.
- **Limite:** 1–1000 IDs; duplicatas são removidas; IDs inválidos → `IPC_INVALID_ARGUMENT` com `details` de caminho.
- **Erros:** `FOCUS_INVALID_ARGUMENT`, `IPC_INVALID_ARGUMENT`.
- **Rate limit:** read bucket.

### 5.6 `cache:refresh` — atualizar lista

- **Requisito:** FR-7, NFR-4.
- **Auth:** papel `bar`.
- **Request:** `{ "reason": "open" | "expand" | "manual" }` (o main normaliza; a UI não escolhe `connect`/`startup`).
- **Response:** `RefreshResult` do Gateway: `{ source, items, fetchedAtUtc, stale, warnings }`.
- **Semântica:** o cache já está na UI; a chamada é assíncrona e pode ser ignorada se < 30 s. O Gateway faz single-flight.
- **Erros:** `ADO_NOT_CONNECTED`, `ADO_RATE_LIMITED`, `IPC_RATE_LIMITED`; falhas de rede viram `ok` com `warning` (o cache é mantido).
- **Rate limit:** mutating bucket.
- **Idempotência:** single-flight no Gateway.

### 5.7 `details:get` — descrição e critérios

- **Requisito:** FR-3.
- **Auth:** papel `bar`.
- **Request:** `{ "workItemId": 1234 }`.
- **Response:** `{ "details": { "workItemId": 1234, "descriptionText": "...", "acceptanceCriteriaText": "...", "fetchedAtUtc": "..." } | null, "stale": false, "warning": null }`.
- **Semântica:** sempre texto simples; nunca HTML. Cache em memória de 5 min/LRU 20. Falha com cache devolve `stale: true` + aviso; sem cache devolve `details: null` + aviso.
- **Erros:** `ADO_NOT_FOUND`, `ADO_FORBIDDEN`, `IPC_INVALID_ARGUMENT`, `IPC_UNAUTHORIZED`.
- **Rate limit:** read bucket.

### 5.8 `bar:setExpanded` — expandir/recolher

- **Requisito:** FR-2, FR-3, NFR-1.
- **Auth:** papel `bar`; o `displayId` vem do registry, não do payload.
- **Request:** `{ "expanded": true }`.
- **Response:** `{ "expanded": true }`.
- **Semântica:** o estado de expansão é local ao display; o main notifica o Window Manager para redimensionar e chama `gateway.onUserInteraction('expand')` + `gateway.refreshCache('expand')`. O IPC não persiste a expansão.
- **Erros:** `IPC_UNAUTHORIZED`, `WINDOW_NOT_FOUND`.
- **Rate limit:** mutating bucket; a UI alterna no máximo uma vez por gesto.

### 5.9 `warning:retryTransition` — retry explícito

- **Requisito:** FR-5, FR-8.
- **Auth:** papel `bar`.
- **Request:** vazio.
- **Response:** `{ "attempted": true }`.
- **Semântica:** chama `gateway.onUserInteraction('retry')`; o retry só ocorre se houver pendência e a task estiver em foco, respeitando `Retry-After`. Nunca é automático.
- **Erros:** `IPC_UNAUTHORIZED`; falhas do Azure viram aviso no estado, não erro do invoke.
- **Rate limit:** mutating bucket.

### 5.10 `workitem:open` — abrir no navegador

- **Requisito:** FR-3, NFR-5.
- **Auth:** papel `bar`.
- **Request:** `{ "workItemId": 1234 }`.
- **Response:** `{ "opened": true }`.
- **Semântica:** o main constrói `https://dev.azure.com/{org}/{project}/_workitems/edit/{id}` a partir do escopo atual; valida host/protocolo e chama `shell.openExternal`. O renderer nunca envia URL.
- **Erros:** `ADO_NOT_CONNECTED`, `IPC_INVALID_ARGUMENT`, `IPC_UNAUTHORIZED`, `WINDOW_EXTERNAL_BLOCKED`.
- **Rate limit:** read bucket.

### 5.10.1 `bar:openSettings` (abrir Configurações)

- **Requisito:** FR-8, FR-10.
- **Auth:** papel `bar`.
- **Request:** vazio.
- **Response:** `{ "opened": true }`.
- **Semântica:** chama `WindowManager.openSettings()`; se a janela existir, foca; senão, cria e registra como `settings`. Usado pelo aviso de PAT expirado/PAT ausente/atalho em conflito.
- **Erros:** `IPC_UNAUTHORIZED`, `WINDOW_SETTINGS_FAILED`.
- **Rate limit:** read bucket; `openSettings` é idempotente.

### 5.11 `settings:getState` — bootstrap de Settings

- **Requisito:** FR-1, FR-6, FR-10.
- **Auth:** papel `settings`.
- **Request:** vazio.
- **Response:**

```json
{
  "ok": true,
  "value": {
    "revision": 9,
    "scope": { "organization": "contoso", "project": "Portal" },
    "config": { "automationEnabled": true, "globalShortcut": null },
    "connection": {
      "status": "connected",
      "hasPat": true,
      "lastRefreshAtUtc": "2026-11-20T12:00:00.000Z",
      "nextRefreshAllowedAtUtc": null
    },
    "pendingTransition": null,
    "warnings": []
  }
}
```

- **Semântica:** `hasPat` é booleano; o PAT nunca é retornado. `config.globalShortcut: null` significa “usar o default da fase 3”.
- **Erros:** `IPC_UNAUTHORIZED`.

### 5.12 `settings:connect` — primeira conexão/reconexão

- **Requisito:** FR-1, FR-6, FR-10.
- **Auth:** papel `settings`.
- **Request:**

```json
{
  "organization": "contoso",
  "project": "Portal",
  "pat": "<PAT transitório>",
  "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C"
}
```

- **Response:** `SettingsState` atualizado; `connection.status` é `connected` ou `offline`/`expired`/`forbidden`, com `hasPat`.
- **Semântica:** o Gateway valida, grava o segredo, inicializa o escopo e faz a primeira carga. O PAT existe no payload apenas nesta chamada; o router não o loga. A UI limpa o campo do formulário após a resposta.
- **Erros:** `ADO_UNAUTHORIZED`, `ADO_FORBIDDEN`, `ADO_NOT_FOUND`, `ADO_NETWORK`, `ADO_TIMEOUT`, `SECRET_*`, `STORE_*`, `IPC_INVALID_ARGUMENT`, `IPC_BUSY`, `IPC_RATE_LIMITED`.
- **Idempotência:** não é idempotente se a organização mudar (reset); reenviar a mesma conexão é aceitável.
- **Rate limit:** mutating bucket + in-flight exclusivo; um segundo connect concorrente recebe `IPC_BUSY`.

### 5.13 `settings:renewPat` — renovar o PAT

- **Requisito:** FR-1, FR-6, FR-8.
- **Auth:** papel `settings`.
- **Request:** `{ "pat": "<novo PAT>", "commandId": "..." }`.
- **Response:** `SettingsState`.
- **Semântica:** usa a organização/projeto atuais; valida o novo PAT, grava, limpa o estado `expired/forbidden` e, se houver foco, agenda uma transição nova (não é retry de pendência antiga). O histórico e o cache são preservados.
- **Erros:** os mesmos de `settings:connect`.
- **Rate limit:** mutating + in-flight.

### 5.14 `settings:save` — preferências

- **Requisito:** FR-5, FR-10.
- **Auth:** papel `settings`.
- **Request:**

```json
{
  "automationEnabled": false,
  "globalShortcut": "CommandOrControl+Alt+A",
  "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C"
}
```

- **Response:** `SettingsState`.
- **Semântica:** campos opcionais; `globalShortcut` é validado/registrado pelo Window Manager (fase 3). `automationEnabled` é disco-primeiro no `LocalStore` (fase 1). O retorno só é `ok` após persistir.
- **Erros:** `STORE_READ_ONLY`, `WINDOW_SHORTCUT_CONFLICT`, `WINDOW_SHORTCUT_INVALID`, `IPC_INVALID_ARGUMENT`.
- **Rate limit:** mutating; sem in-flight lock (last-write-wins).

### 5.15 `settings:changeProject` — trocar projeto

- **Requisito:** FR-10.
- **Auth:** papel `settings`.
- **Request:** `{ "project": "Novo Projeto", "commandId": "..." }`.
- **Response:** `SettingsState`.
- **Semântica:** orquestra `focus.clearForScopeChange()` → `gateway.deactivate()` → `store.changeProject(scope)` → `gateway.activate(scope)` → `gateway.refreshCache('manual')`; se `cleared=false`, aborta com `STORE_*`. Preserva o histórico; limpa cache/foco/pendência.
- **Erros:** `FOCUS_*`, `STORE_*`, `IPC_BUSY`, `IPC_RATE_LIMITED`.
- **Rate limit:** mutating + in-flight.

### 5.16 `settings:changeOrganization` — trocar organização

- **Requisito:** FR-10.
- **Auth:** papel `settings`.
- **Request:** `{ "organization": "nova-org", "project": "Portal", "pat": "<PAT novo>", "commandId": "..." }`.
- **Response:** `SettingsState`.
- **Semântica:** confirmação é da UI; o main executa `focus.clearForScopeChange()` → `gateway.deactivate()` → `secret.deletePat(antigo)` → `gateway.connect({organization, project, pat})` (valida, grava o novo segredo, inicializa o novo escopo e faz a primeira carga). Se qualquer etapa falhar, aborta com o erro e não mistura escopos.
- **Erros:** `ADO_*`, `SECRET_*`, `STORE_*`, `FOCUS_*`, `IPC_BUSY`.
- **Rate limit:** mutating + in-flight.

### 5.17 `settings:openTokenPage` — renovar no navegador

- **Requisito:** FR-8.
- **Auth:** papel `settings`.
- **Request:** vazio.
- **Response:** `{ "opened": true }`.
- **Semântica:** abre `https://dev.azure.com/{org}/_usersSettings/tokens` no navegador padrão; exige escopo configurado.
- **Erros:** `ADO_NOT_CONNECTED`, `WINDOW_EXTERNAL_BLOCKED`.
- **Rate limit:** read bucket.

### 5.18 `app:getInfo` — versão e plataforma

- **Requisito:** FR-10 (diagnóstico).
- **Auth:** bar/settings.
- **Response:** `{ "version": "1.0.0", "platform": "win32" }`.
- **Semântica:** sem PAT, sem paths; usado em “Sobre” e em issues internas.

### 5.19 Eventos main → renderer

| Evento | Papel | Payload | Frequência |
|---|---|---|---|
| `focus:snapshot` | bar | `FocusSnapshot` | Mudança de foco (restore/select/suspend/resume) |
| `focus:tick` | bar | `FocusTick` | 1 Hz enquanto ativo e não suspenso |
| `focus:warning` | bar | `FocusWarning` | Transição de degradação do timer |
| `bar:state` | bar | `BarState` | Cache/conexão/pendência/avisos; debounce 50 ms |
| `settings:state` | settings | `SettingsState` | Config/conexão/pendência/avisos; debounce 50 ms |

- **Semântica:** a UI aplica a maior `revision`; `focus:tick` usa `sessionId` para descartar atraso. Eventos não são enviados a janelas destruídas.
- **Sem PAT:** nenhum evento contém o PAT; `settings:state.hasPat` é booleano.
- **Sem HTML:** detalhes/descrição são texto; a UI não usa `dangerouslySetInnerHTML`.

### 5.20 Preload API

```ts
export interface AwaApi {
  bar: {
    getState(): Promise<IpcResult<BarBootstrap>>;
    selectTask(workItemId: number, commandId: string): Promise<IpcResult<SelectTaskResult>>;
    getTotals(workItemIds: number[]): Promise<IpcResult<{ revision: number; totals: WorkItemTotal[] }>>;
    refresh(reason: 'open' | 'expand' | 'manual'): Promise<IpcResult<RefreshResult>>;
    getDetails(workItemId: number): Promise<IpcResult<DetailsResult>>;
    setExpanded(expanded: boolean): Promise<IpcResult<{ expanded: boolean }>>;
    retryTransition(): Promise<IpcResult<{ attempted: boolean }>>;
    openWorkItem(workItemId: number): Promise<IpcResult<{ opened: boolean }>>;
    openSettings(): Promise<IpcResult<{ opened: boolean }>>;
    onSnapshot(cb: (s: FocusSnapshot) => void): () => void;
    onTick(cb: (t: FocusTick) => void): () => void;
    onState(cb: (s: BarState) => void): () => void;
    onWarning(cb: (w: FocusWarning) => void): () => void;
  };
  settings: {
    getState(): Promise<IpcResult<SettingsState>>;
    connect(input: SettingsConnectInput): Promise<IpcResult<SettingsState>>;
    renewPat(input: SettingsRenewPatInput): Promise<IpcResult<SettingsState>>;
    save(input: SettingsSaveInput): Promise<IpcResult<SettingsState>>;
    changeProject(input: SettingsChangeProjectInput): Promise<IpcResult<SettingsState>>;
    changeOrganization(input: SettingsConnectInput): Promise<IpcResult<SettingsState>>;
    openTokenPage(): Promise<IpcResult<{ opened: boolean }>>;
    onState(cb: (s: SettingsState) => void): () => void;
  };
  app: {
    getInfo(): Promise<IpcResult<AppInfo>>;
  };
}
```

- **Regras:** objeto congelado; apenas canais permitidos; sem `invoke` genérico; sem `ipcRenderer`; sem `openExternal`; sem getter de PAT.
- **Assinatura:** cada `on*` registra um listener nomeado e devolve a função de remoção; não há `removeAllListeners` exposto.

### 5.21 Tipos compostos

```ts
export interface SettingsConnectInput {
  organization: string;
  project: string;
  pat: string;
  commandId: string;
}

export interface SettingsRenewPatInput {
  pat: string;
  commandId: string;
}

export interface SettingsSaveInput {
  automationEnabled?: boolean;
  globalShortcut?: string | null;
  commandId: string;
}

export interface SettingsChangeProjectInput {
  project: string;
  commandId: string;
}

export interface AppInfo {
  version: string;
  platform: 'win32';
}

export interface BarBootstrap {
  state: BarState;
  focus: FocusSnapshot;
}

export interface BarState {
  revision: number;
  scope: { organization: string; project: string } | null;
  connection: ConnectionView;
  cache: CacheView;
  pendingTransition: PendingTransitionView | null;
  warnings: WarningView[];
}

export interface SettingsState {
  revision: number;
  scope: { organization: string; project: string } | null;
  config: PersistedConfig;
  connection: ConnectionView & { hasPat: boolean };
  pendingTransition: PendingTransitionView | null;
  warnings: WarningView[];
}

export interface PendingTransitionView {
  workItemId: number;
  toState: string;
  attempts: number;
  lastErrorCode: string;
  updatedAtUtc: string;
}

export interface WarningView {
  id: string;
  code: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  action: 'none' | 'retry' | 'renew-pat' | 'reconnect' | 'open-settings';
  workItemId?: number;
}
```

`ConnectionView`, `CacheView`, `WorkItemSummary`, `RefreshResult`, `DetailsResult`, `WorkItemDetails` e `AdoWarning` são definidos no [Gateway](./azure-devops-gateway.md#42-tipos-públicos) e reexportados por `src/shared/contracts`; a IPC não os redefine.

`BarState` contém títulos; `SettingsState` não. Nenhum dos dois contém PAT, descrição ou critério.

```ts
export type WindowRole = 'bar' | 'settings';

export interface WindowEntry {
  webContentsId: number;
  role: WindowRole;
  displayId: string | null;
  alive: boolean;
}

export interface CommandContext {
  role: WindowRole;
  windowId: number;
  displayId: string | null;
  commandId: string;
}

export interface ChannelDef<Req, Res> {
  name: string;
  kind: 'invoke';
  roles: readonly WindowRole[];
  schema: ZodSchema<Req>;
  rateClass: 'read' | 'mutating';
  /** Operações com InFlight (connect/change). */
  long?: boolean;
  handler: (ctx: CommandContext, request: Req) => Promise<Res>;
}
```

O `ChannelDef` é a fonte única: um teste verifica que todo canal tem papel, schema e handler e que o preload só expõe métodos correspondentes.

## 6. Modelo de dados

Não há persistência. O estado é em memória e derivado das fases 1 e 2.

```mermaid
erDiagram
  WINDOW_ENTRY ||--o| BAR_STATE : "recebe"
  WINDOW_ENTRY ||--o| SETTINGS_STATE : "recebe"
  WINDOW_ENTRY {
    int webContentsId
    string role
    string displayId
    boolean alive
  }
  BAR_STATE {
    int revision
    string scope
    string connection
    string cache
    string warnings
  }
  SETTINGS_STATE {
    int revision
    string scope
    string config
    string connection
    string warnings
  }
```

| Estrutura | Campos principais | Retenção |
|---|---|---|
| `WindowEntry` | `webContentsId`, `role`, `displayId`, `alive` | Até a janela ser destruída |
| `RateBucket` | `tokens`, `lastRefillMono` | Sessão |
| `InFlight` | `Set<operationKey>` | Sessão |
| `BarState` | `revision`, `scope`, `connection`, `cache`, `pendingTransition`, `warnings` | Recomposto a cada evento |
| `SettingsState` | `revision`, `scope`, `config`, `connection.hasPat`, `pendingTransition`, `warnings` | Recomposto a cada evento |
| `BarBootstrap` | `state`, `focus` | Resposta do mount |

**Revisões:** `BarState.revision` e `SettingsState.revision` incrementam por publicação; `FocusSnapshot.revision` vem da fase 1. Não são persistidas; reiniciam com o processo.

**Privacidade:** `BarState` contém títulos (a barra precisa exibi-los); `SettingsState` **não** contém títulos nem cache. Nenhum dos dois contém PAT, descrição ou critério.

## 7. Máquinas de estado

### 7.1 Janela

```mermaid
stateDiagram-v2
  [*] --> Unregistered
  Unregistered --> Registered: WindowManager.register()
  Registered --> Active: did-finish-load
  Active --> Active: comandos/eventos
  Active --> Destroyed: closed/destroyed
  Registered --> Destroyed: closed antes do load
  Destroyed --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Unregistered` | comando | — | Sim | `IPC_UNAUTHORIZED` |
| `Registered` | comando | `Registered` | Não | Aceito se o frame for confiável |
| `Active` | comando | `Active` | Não | Processa |
| `Destroyed` | comando/evento | — | Sim | Ignora; remove do registry |
| `Registered` | registro duplicado do mesmo papel `settings` | — | Sim | `WINDOW_ROLE_CONFLICT` (fase 3) |

### 7.2 Comando

```mermaid
stateDiagram-v2
  [*] --> Received
  Received --> Rejected: sender/payload/taxa
  Received --> Validated: ok
  Validated --> Busy: operação longa em voo
  Validated --> Running: executa
  Running --> Done: ok
  Running --> Failed: erro mapeado
  Rejected --> [*]
  Busy --> [*]
  Done --> [*]
  Failed --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Received` | remetente inválido | `Rejected` | Sim | `IPC_UNAUTHORIZED` |
| `Received` | payload inválido | `Rejected` | Sim | `IPC_INVALID_ARGUMENT` |
| `Received` | taxa excedida | `Rejected` | Sim | `IPC_RATE_LIMITED` |
| `Validated` | lock ocupado | `Busy` | Não | `IPC_BUSY` |
| `Running` | handler ok | `Done` | Não | `ok: true` |
| `Running` | handler lança | `Failed` | Não | `ok: false` com código |

### 7.3 Snapshot

```mermaid
stateDiagram-v2
  [*] --> Rev0
  Rev0 --> RevN: publish()
  RevN --> RevN: publish() (revision++)
  RevN --> Closed: app close
  Closed --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `RevN` | mudança | `RevN+1` | Não | Publica |
| `RevN` | leitura de revisão antiga | `RevN` | Não | Renderer ignora |
| `Closed` | publish | — | Sim | Descarta |

## 8. Fluxos detalhados

### 8.1 Mount da barra

```mermaid
sequenceDiagram
  participant W as WindowManager
  participant R as WindowRegistry
  participant B as Bar UI
  participant I as IpcRouter
  participant C as SnapshotComposer
  W->>R: register(webContents.id, 'bar', displayId)
  W->>B: load(index.html?window=bar)
  B->>I: bar:getState()
  I->>I: valida papel/frame/payload
  I->>C: barBootstrap()
  C-->>I: { state, focus }
  I-->>B: ok
  Note over B: aplica state.revision e focus.revision
```

### 8.2 Seleção de task

```mermaid
sequenceDiagram
  participant B as Bar UI
  participant I as IpcRouter
  participant F as FocusEngine
  participant G as Gateway
  participant P as EventPublisher
  B->>I: focus:select(id, commandId)
  I->>I: valida papel/payload/taxa
  I->>F: select(id, commandId)
  F-->>I: SelectTaskResult
  I-->>B: ok + snapshot
  P->>B: focus:snapshot (revisão maior)
  F->>G: sessionStarted (assíncrono)
  G->>P: bar:state (pendência/conexão)
```

### 8.3 Expandir e atualizar

```mermaid
sequenceDiagram
  participant B as Bar UI
  participant I as IpcRouter
  participant W as WindowManager
  participant G as Gateway
  B->>I: bar:setExpanded(true)
  I->>W: onExpanded(displayId, true)
  I->>G: onUserInteraction('expand')
  I->>G: refreshCache('expand')
  I-->>B: { expanded: true }
  G-->>I: RefreshResult
  I->>I: SnapshotComposer.composeBar()
  I-->>B: bar:state (debounce 50 ms)
```

### 8.4 Detalhes

```mermaid
sequenceDiagram
  participant B as Bar UI
  participant I as IpcRouter
  participant G as Gateway
  B->>I: details:get(1234)
  I->>G: getDetails(1234)
  alt texto disponível
    G-->>I: DetailsResult
    I-->>B: ok (texto puro)
  else falha sem cache
    G-->>I: details=null + warning
    I-->>B: ok + warning (painel mantém o que tem)
  end
```

### 8.5 Conexão em Settings

```mermaid
sequenceDiagram
  participant S as Settings UI
  participant I as IpcRouter
  participant G as Gateway
  participant R as InFlight
  S->>I: settings:connect(org, project, pat)
  I->>I: valida papel/payload/taxa
  I->>R: run('settings:connect')
  R->>G: connect(input)
  G-->>R: ConnectResult
  R-->>I: resultado
  I->>I: composeSettings()
  I-->>S: SettingsState
  alt segunda chamada concorrente
    I-->>S: IPC_BUSY
  end
```

### 8.6 Fan-out de eventos

```mermaid
sequenceDiagram
  participant F as FocusEngine
  participant G as Gateway
  participant C as SnapshotComposer
  participant P as EventPublisher
  participant B as Bars
  participant S as Settings
  F->>P: snapshot → focus:snapshot
  P->>B: apenas barras
  F->>P: tick → focus:tick
  P->>B: apenas barras
  G->>C: cache/conexão mudou
  C->>P: bar:state / settings:state
  P->>B: bar:state
  P->>S: settings:state
```

### 8.7 Remetente rejeitado

```mermaid
sequenceDiagram
  participant X as Renderer não confiável
  participant I as IpcRouter
  participant L as Logger
  X->>I: settings:connect(...)
  I->>I: papel != settings ou frame não confiável
  I->>L: ipc.sender.rejected (sem payload)
  I-->>X: IPC_UNAUTHORIZED
```

## 9. Algoritmos

### 9.1 Validação do remetente

```text
validate(event, expectedRole):
  entry = registry.byId(event.sender.id)
  se entry == null ou entry.role != expectedRole: reject UNAUTHORIZED
  frame = event.senderFrame
  se frame == null ou frame != event.sender.mainFrame: reject UNAUTHORIZED
  se !policy.isTrustedFrame(frame.url, entry.role): reject UNAUTHORIZED
  return entry
```

- **Complexidade:** O(1).
- **Casos de borda:** janela destruída; iframe; URL `javascript:`/`data:`; dev vs prod; query string; janela de Settings chamando canal de barra.
- **Critério de parada:** uma validação por chamada.

`isTrustedFrame(url, role)`:

```text
prod:  protocolo file:, pathname == <rendererDir>/index.html
dev:   origin == ELECTRON_RENDERER_URL, pathname in {/, /index.html}
rejeita: userinfo, protocolo diferente, host diferente, path traversal
```

O papel **não** é lido da query string; `?window=bar` serve apenas para o React escolher a tela, e o registry é a autoridade.

### 9.2 Rate limit

```text
consume(key, class):
  bucket = buckets.get(key) ?? {tokens: burst, last: now}
  refill = (now - last) / 1000 * perSec
  tokens = min(burst, tokens + refill)
  se tokens >= 1: tokens--; allowed=true
  senão: retryAfterMs = (1 - tokens) / perSec * 1000; allowed=false
```

- **Complexidade:** O(1).
- **Casos de borda:** rajada inicial; relógio monotônico; janela recriada (novo id → novo bucket); classes read/mutating independentes.
- **Critério de parada:** uma decisão por chamada; sem fila.

### 9.3 Composição de estado e revisão

```text
composeBar():
  focus = focus.snapshot()
  cache = gateway.getCache()
  connection = gateway.getConnection()
  pending = pendingPort.read()
  warnings = mergeWarnings(focus, gateway, store, pending)
  revision = ++barRevision
  return { revision, scope, connection, cache, pending, warnings }

publishState():
  debounce 50ms
  publisher.bars('bar:state', composeBar())
  publisher.settings('settings:state', composeSettings())
```

- **Complexidade:** O(i) itens do cache por publicação; i ≤ 5000. O debounce coalesce rajadas.
- **Casos de borda:** evento durante uma composição; janela destruída; cache vazio; store read-only; warnings duplicados.
- **Critério de parada:** um estado por janela por ciclo de debounce.

### 9.4 Abertura externa

```text
openWorkItem(id):
  scope = connection.scope
  se scope == null: erro ADO_NOT_CONNECTED
  url = `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}/_workitems/edit/${id}`
  validar: protocolo https, host dev.azure.com, path esperado
  shell.openExternal(url)
```

- **Complexidade:** O(1).
- **Casos de borda:** id inválido; escopo ausente; host diferente; URL com userinfo; `shell.openExternal` falha.
- **Critério de parada:** uma abertura por chamada; sem retry.

## 10. Tratamento de erros

| Classe | Detecção | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| Remetente não registrado | `registry.byId` nulo | `IPC_UNAUTHORIZED` | Não | `warn` | Não |
| Papel errado | `entry.role != expected` | `IPC_UNAUTHORIZED` | Não | `warn` | Não |
| Frame não principal/URL inválida | `senderFrame`/`isTrustedFrame` | `IPC_UNAUTHORIZED` | Não | `warn` | Sim se recorrente |
| Payload inválido | Zod | `IPC_INVALID_ARGUMENT` + paths | Não | `warn` | Não |
| Payload grande | `MAX_PAYLOAD_BYTES` | `IPC_PAYLOAD_TOO_LARGE` | Não | `warn` | Não |
| Taxa excedida | bucket | `IPC_RATE_LIMITED` + `retryAfterMs` | Sim, após prazo | `warn` | Não |
| Operação longa em voo | `InFlight` | `IPC_BUSY` | Sim | `debug` | Não |
| Erro de domínio | `AppError` | código/mensagem seguros | Conforme `retryable` | `warn`/`error` | Não |
| Erro desconhecido | catch | `IPC_INTERNAL` | Não | `error` | Sim (bug) |
| Janela destruída | `isDestroyed` | Descarta evento | Não | `debug` | Não |
| Abertura externa bloqueada | host/protocolo | `WINDOW_EXTERNAL_BLOCKED` | Não | `warn` | Não |
| Canal sem handler | `ipcMain` | Não acontece (preload fixo) | — | — | — |

## 11. Concorrência e consistência

- **Pipeline síncrono de validação.** Remetente → payload → taxa → lock; nenhuma etapa faz I/O.
- **Operações longas.** `settings:connect`, `renewPat`, `changeProject`, `changeOrganization` usam `InFlight` por canal; a segunda chamada recebe `IPC_BUSY`. `settings:save` não usa lock; o `LocalStore` serializa e a última vence.
- **Seleção.** O `FocusEngine` já serializa `select`; a IPC não bloqueia. Duas barras podem selecionar ao mesmo tempo; a fila do engine decide a ordem.
- **Refresh.** O Gateway é single-flight; a IPC pode receber várias chamadas e todas compartilham a mesma promise.
- **Detalhes.** O Gateway é single-flight por item; itens diferentes podem buscar em paralelo (limite 2 no Gateway).
- **Eventos.** A publicação é feita após a mudança de estado; a UI aplica a maior revisão. O debounce de 50 ms coalesce `bar:state`/`settings:state`, mas **não** atrasa `focus:snapshot`/`focus:tick`.
- **Ordem.** Eventos de um mesmo canal são entregues na ordem de envio pelo Electron. Revisões protegem contra corrida entre invoke e push.
- **Fechamento.** `shutdown` do publisher marca fechado e ignora novas publicações; janelas destruídas são removidas do registry.
- **Instância única.** A IPC assume um único main; a fase 3 garante a instância única.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_IPC_RATE_READ_PER_SEC` | `20` | Não | Não | Taxa de canais de leitura |
| `AWA_IPC_RATE_READ_BURST` | `40` | Não | Não | Rajada de leitura |
| `AWA_IPC_RATE_MUTATING_PER_SEC` | `5` | Não | Não | Taxa de canais mutantes |
| `AWA_IPC_RATE_MUTATING_BURST` | `10` | Não | Não | Rajada mutante |
| `AWA_IPC_MAX_PAYLOAD_BYTES` | `65536` | Não | Não | Limite de payload de entrada |
| `AWA_IPC_STATE_DEBOUNCE_MS` | `50` | Não | Não | Coalescência de bar/settings state |
| `AWA_IPC_MAX_WARNINGS` | `10` | Não | Não | Avisos no snapshot |
| `AWA_IPC_MAX_TOTALS_IDS` | `1000` | Não | Não | IDs por `focus:totals` |
| `AWA_IPC_MAX_COMMAND_ID_CHARS` | `64` | Não | Não | Limite de `commandId` |
| `AWA_RENDERER_ORIGIN` | `http://localhost:5173` (dev) | Não | Não | Origem confiável no modo dev |
| `AWA_EXTERNAL_ALLOWED_HOST` | `dev.azure.com` | Não | Não | Único host de abertura externa |
| `AWA_IPC_BUSY_RETRY_MS` | `1000` | Não | Não | Dica de retry para `IPC_BUSY` |

Nenhuma é segredo. O PAT nunca é configuração de IPC.

## 13. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `ipc.command.completed` | `info` | `channel`, `role`, `commandId`, `durationMs`, `ok`, `code` | Fim de um invoke |
| `ipc.command.failed` | `warn` | `channel`, `role`, `code`, `durationMs` | Erro de domínio |
| `ipc.command.internal_error` | `error` | `channel`, `role`, `errorName` | Erro desconhecido |
| `ipc.sender.rejected` | `warn` | `channel`, `senderId`, `reason` | Remetente inválido |
| `ipc.rate_limited` | `warn` | `channel`, `role`, `retryAfterMs` | Taxa excedida |
| `ipc.busy` | `debug` | `channel`, `role` | Operação longa em voo |
| `ipc.state.published` | `debug` | `channel`, `recipients`, `revision` | Fan-out de estado |
| `ipc.external.opened` | `info` | `kind`, `workItemId` | Link aberto; sem URL completa |
| `ipc.window.registered` | `debug` | `role`, `displayId` | Registro de janela |
| `ipc.window.destroyed` | `debug` | `role` | Janela destruída |

**Métricas:** sem telemetria. `durationMs` diagnostica NFR-1; `recipients` diagnostica fan-out; `rate_limited` diagnostica abuso/rajada.

**Traces:** sem tracing. `commandId` correlaciona a interação; `sessionId`/`requestId` correlacionam o Gateway; `workItemId` correlaciona a task.

**Privacidade:** nunca logar payload, PAT, título, descrição, URL completa ou conteúdo de erro do Azure. O evento `ipc.command.*` usa apenas canal, papel, código e duração.

## 14. Testabilidade

**Seams e fakes:**

- `IpcTransport` → `FakeTransport` registra handlers e injeta eventos.
- `WebContentsPort` → `FakeWebContents` com `id`, `mainFrame`, `frameUrl`, `isDestroyed`, `send`.
- `WindowRegistry` → real com fakes; `SenderValidator` testado com matriz de papéis.
- `RateLimiter`/`InFlight` → `FakeClock`.
- `SnapshotComposer` → fakes de Focus/Gateway/Store.
- `SecurityPolicy` → testado por strings de CSP e pela função `isTrustedFrame`.

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Bar chama `bar:getState` | ok; estado + focus |
| 2 | Bar chama `settings:connect` | `IPC_UNAUTHORIZED` |
| 3 | Settings chama `focus:select` | `IPC_UNAUTHORIZED` |
| 4 | Remetente não registrado | `IPC_UNAUTHORIZED` |
| 5 | Iframe / URL externa | `IPC_UNAUTHORIZED` |
| 6 | Payload com campo extra | `IPC_INVALID_ARGUMENT` |
| 7 | Payload > 64 KB | `IPC_PAYLOAD_TOO_LARGE` |
| 8 | 11 selects em 1 s | 10 ok; 1 `IPC_RATE_LIMITED` |
| 9 | Dois connects concorrentes | Um ok; um `IPC_BUSY` |
| 10 | `settings:save` sem persistir | `STORE_READ_ONLY`; estado inalterado |
| 11 | Push durante invoke com revisão maior | UI mantém a maior |
| 12 | Evento para janela destruída | Não envia; log |
| 13 | `bar:state` não chega a Settings | Só barras |
| 14 | `settings:state` não chega a barras | Só Settings |
| 15 | `settings:getState` | `hasPat` booleano; sem PAT |
| 16 | API do preload | Sem `invoke` genérico/getter de PAT |
| 17 | `workitem:open` com ID válido | URL construída no main |
| 18 | `workitem:open` com host/URL forjada | Impossível: só ID |
| 19 | CSP de produção | `connect-src 'none'`; `object-src 'none'` |
| 20 | Navegação/window.open | Bloqueados |
| 21 | Permissões do Chromium | Negadas |
| 22 | Contrato de canais | Todo canal tem papel/schema/handler |
| 23 | Varredura de privacidade | Sem payload/PAT/título nos logs |

**Contract tests:** a matriz de canais é a fonte única; um teste verifica que cada método do preload aponta para um canal existente com o papel correto e que cada canal tem schema Zod. Um teste de tipo (`satisfies AwaApi`) impede divergência entre preload e renderer.

**Testes de segurança:** payload com `__proto__`/`constructor` (Zod `.strict()` + objeto novo); `senderFrame` de iframe; URL `file://` fora do renderer; `javascript:`; janela de Settings tentando `focus:select`; tentativa de abrir URL arbitrária (não há canal).

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-2 — comandos da barra | `IpcRouter`, `channels` | §5.2–5.9 | 1, 2, 8 |
| FR-3 — lista/detalhes/link | `SnapshotComposer`, `workitem:open` | §5.3, 5.7, 5.10 | 1, 15, 17 |
| FR-4 — seleção e tick | `focus:select`, `focus:tick` | §5.4, 5.19 | 1, 11 |
| FR-5 — retry explícito | `warning:retryTransition` | §5.9 | 8, 9 |
| FR-6 — PAT sem getter | `SettingsState.hasPat` | §5.11, 5.20 | 15, 16 |
| FR-7 — refresh ao abrir/expandir | `bar:setExpanded`, `cache:refresh` | §5.6, 5.8 | 10 |
| FR-8 — avisos e ações | `SnapshotComposer.warnings` | §5.19 | 10, 13 |
| FR-10 — Settings e troca de escopo | canais `settings:*` | §5.11–5.16 | 2, 3, 9 |
| NFR-1 — comandos leves | pipeline + debounce | §9.3, §11 | 8, 11 |
| NFR-5 — isolamento e autorização | `SenderValidator`, `SecurityPolicy` | §9.1, §5.20 | 2–5, 16–21 |
| NFR-9 — contratos tipados | `channels.ts`, `shared/contracts` | §5.20 | 22, 23 |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- O registro das janelas é chamado pelo Window Manager (fase 3); a fase 2 entrega a API e os testes com fakes.
- O redimensionamento ao expandir é implementado na fase 3; a IPC apenas notifica `onExpanded`.
- O default do atalho global e o conflito de registro são da fase 3; `settings:save` devolve `WINDOW_SHORTCUT_CONFLICT` quando o Window Manager rejeitar.
- A política de CSP em dev precisa acomodar o HMR do Vite; a de produção é estrita e não muda.
- A visualização de avisos/ações é da fase 3; os códigos e `action` já estão fixados.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0002](../../adr/0002-uma-janela-de-barra-por-monitor.md) | Uma janela de barra por monitor | Accepted | Registry por `displayId`; eventos para todas as barras |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | Snapshots derivados; renderer sem estado de negócio |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Sem getter; `hasPat` booleano; connect transitório |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | CSP/preload no build; sem DevTools em produção |
