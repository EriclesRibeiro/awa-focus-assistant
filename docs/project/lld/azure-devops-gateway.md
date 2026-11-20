# LOW-LEVEL DESIGN (LLD): Azure DevOps Gateway

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Baseline compartilhado:** [README](./README.md)
> **Depende de:** [Secret Store](./secret-store.md), [Logger](./logging.md), [Persistence](./persistence.md), [Focus & Timer Engine](./focus-timer-engine.md)

## 1. Escopo e baseline

Este documento cobre o **Azure DevOps Gateway**: validação da conexão, leitura de work items atribuídos, resolução de categoria de estado, cache de metadados, detalhes sob demanda, transição para a categoria `InProgress`, classificação de erros e ciclo da transição pendente.

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| FR-1 | Valida organização/projeto/PAT e lista os work items atribuídos, excluindo `Completed` e `Removed` |
| FR-3 | Busca descrição e critérios de aceite sob demanda e os entrega como texto seguro |
| FR-5 | Resolve o estado `InProgress` pela categoria e aplica um JSON Patch apenas com `System.State` |
| FR-7 | Cache local de metadados; atualização ao abrir/expandir, sem polling |
| FR-8 | Classifica 401/403/404/409/429/5xx/rede e mantém a transição pendente apenas quando retentável |
| NFR-1 | Nenhuma chamada de rede no caminho do timer; cache primeiro |
| NFR-3 | Cache local entregue no startup; atualização assíncrona |
| NFR-4 | Leitura de cache e operação offline; transição pendente persistida |
| NFR-5 | PAT somente no main e no header; sem PAT em URL, log ou resposta ao renderer |
| NFR-6 | Sem descrição/critérios em disco; cache apenas de metadados |
| NFR-10 | Nenhum backend; chamada direta ao Azure DevOps |

**Critérios de aceite:**

1. Conectar valida organização, projeto e PAT **antes** de gravar o segredo ou a configuração.
2. A lista exclui itens cujas categorias são `Completed` ou `Removed` e inclui `Resolved`.
3. A transição só ocorre a partir de `Proposed`, com automação ativa; nunca reverte nem conclui.
4. O estado alvo é o primeiro estado com categoria `InProgress` do tipo do work item; se não existir, nada é escrito.
5. Falha transitória de escrita mantém no máximo uma transição pendente, a da task em foco.
6. A pendência só é retentada em interação explícita do usuário, nunca em timer, startup ou background.
7. `Retry-After` é respeitado; não há retry automático.
8. Um 401 gera banner persistente de PAT expirado; um 403 gera aviso de permissão.
9. Nenhum título, descrição, critério, corpo de resposta ou PAT aparece em log.
10. Descrição e critérios nunca são gravados em disco e chegam ao renderer como texto, sem HTML ativo.

**Fora do escopo:**

- Renderização e interação da barra/Settings (`ui.md`, fase 3).
- Autorização de janelas e canais IPC ([IPC Bridge](./ipc-bridge.md), fase 2).
- Armazenamento do PAT ([Secret Store](./secret-store.md)).
- Semântica do timer e do foco ([Focus & Timer Engine](./focus-timer-engine.md)).
- Criação, edição, comentário, reatribuição ou qualquer outra escrita (fora da v1).

## 2. Convenções

- `src/main/azure` não importa Electron nem React. HTTP entra por `HttpClient`; o tempo por `Clock`.
- Nenhuma chamada de rede é feita no caminho do timer, do tick ou da abertura de janela; o cache é sempre servido primeiro.
- Não há retry automático. Uma falha transitória vira pendência ou aviso; a próxima tentativa é uma interação explícita.
- A versão da API é fixada em `7.1` em um único módulo de URL; nenhuma string de versão espalhada.
- O PAT é lido do `SecretStore` e mantido em memória apenas durante a conexão; nunca é logado, persistido ou enviado ao renderer.
- A URL é sempre construída a partir da organização/projeto configurados; nunca vem de conteúdo remoto.
- Categoria é a classificação do processo (`Proposed`, `InProgress`, `Resolved`, `Completed`, `Removed`), nunca o nome literal do estado.
- Descrição e critérios são convertidos para texto simples no main; o renderer nunca recebe HTML.
- O Gateway não escreve no store diretamente; usa portas para cache e transição pendente.
- Erros são `AdoError` com código `ADO_*`, `retryable` e `retryAfterUtc`; mensagens são genéricas e sem conteúdo do work item.

## 3. Estrutura de módulos

```text
src/main/azure/
├── gateway.ts             # fachada: connect, refresh, details, focus, retry, shutdown
├── connection.ts          # validação, ativação, status e ciclo do PAT em memória
├── http-client.ts         # HttpClient (porta) e UndiciHttpClient (fetch)
├── ado-urls.ts            # construção/validação de URLs e api-version 7.1
├── wiql.ts                # query de IDs atribuídos e leitura do resultado
├── work-items.ts          # busca em lote, mapper e cache de metadados
├── states.ts              # estados por tipo, categoria e escolha do InProgress
├── transition.ts          # JSON Patch, classificação e pendência
├── details.ts             # descrição/critérios, HTML→texto e LRU
├── refresh-policy.ts      # intervalo de 30 s, single-flight e Retry-After
├── errors.ts              # AdoError, códigos e mapeamento HTTP
└── ports.ts               # SecretPort, CachePort, PendingPort, FocusPort, ConfigPort
src/shared/domain/ado.ts   # tipos de work item, conexão, detalhes e transição
```

| Módulo | Propósito |
|---|---|
| `gateway.ts` | Fachada e orquestração dos casos de uso; ponto de entrada do bootstrap/IPC |
| `connection.ts` | Valida, grava/atualiza o PAT via portas e mantém o status da conexão |
| `http-client.ts` | Isola `fetch`, timeout, limite de resposta e classificação de rede |
| `ado-urls.ts` | Fonte única de URLs, encoding e `api-version=7.1` |
| `wiql.ts` | Query de IDs atribuídos e parsing do resultado |
| `work-items.ts` | Busca em lote, normalização e cache de metadados |
| `states.ts` | Cache por tipo, mapeamento de categoria e escolha do `InProgress` |
| `transition.ts` | Regras da ADR-0007, JSON Patch e pendência |
| `details.ts` | Busca sob demanda, conversão para texto e LRU em memória |
| `refresh-policy.ts` | Janela de 30 s, single-flight e `Retry-After` |
| `errors.ts` | Taxonomia de erros e mapeamento de status |
| `ports.ts` | Contratos com Persistence, Secret Store, Focus e configuração |

**Novo versus reutilizado:** novo. Reutiliza `Logger`, `Clock`, `SecretStore`, `LocalStore` (cache/pendência) e o evento `sessionStarted` do Focus.

## 4. Classes e módulos

```mermaid
classDiagram
  class AzureDevOpsGateway {
    -connection: ConnectionManager
    -refresh: RefreshCoordinator
    -workItems: WorkItemService
    -states: StateCategoryResolver
    -details: DetailsService
    -transitions: TransitionService
    +connect(input) Promise~ConnectResult~
    +renewPat(input) Promise~ConnectResult~
    +deactivate() Promise~void~
    +getConnection() ConnectionView
    +getCache() CacheView
    +refreshCache(reason) Promise~RefreshResult~
    +getDetails(id) Promise~DetailsResult~
    +onFocusStarted(event) void
    +onUserInteraction(reason) Promise~void~
    +shutdown() Promise~void~
  }
  class ConnectionManager {
    -status: ConnectionStatus
    -pat: string | null
    -scope: PersistedScope | null
    +validate(input) Promise~void~
    +activate(scope) Promise~void~
    +mark(status, code) void
    +currentPat() string | null
  }
  class RefreshCoordinator {
    -inFlight: Promise~RefreshResult~ | null
    -lastSuccessAtMono: number | null
    -nextAllowedAtMono: number | null
    +refresh(reason) Promise~RefreshResult~
    +invalidate() void
  }
  class WorkItemService {
    +fetchSummaries() Promise~WorkItemSummary[]~
    +fetchByIds(ids) Promise~RawWorkItem[]~
    +applyTransition(id, targetState) void
  }
  class StateCategoryResolver {
    -cache: Map~string, TypeStates~
    +resolve(type, state) StateCategory
    +inProgressState(type) Promise~string | null~
  }
  class DetailsService {
    -lru: Map~number, DetailsEntry~
    +get(id) Promise~DetailsResult~
  }
  class TransitionService {
    -queue: TransitionJob[]
    -inFlight: Set~number~
    +onFocusStarted(event) Promise~void~
    +retryPending(reason) Promise~void~
    +apply(job) Promise~TransitionResult~
  }
  class HttpClient {
    <<interface>>
    +request(req) Promise~HttpResponse~
  }
  class UndiciHttpClient {
    +request(req) Promise~HttpResponse~
  }
  AzureDevOpsGateway --> ConnectionManager
  AzureDevOpsGateway --> RefreshCoordinator
  AzureDevOpsGateway --> WorkItemService
  AzureDevOpsGateway --> StateCategoryResolver
  AzureDevOpsGateway --> DetailsService
  AzureDevOpsGateway --> TransitionService
  WorkItemService --> HttpClient
  ConnectionManager --> HttpClient
  StateCategoryResolver --> HttpClient
  DetailsService --> HttpClient
  TransitionService --> HttpClient
  HttpClient <|.. UndiciHttpClient
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `AzureDevOpsGateway` | Fachada dos casos de uso | Facade | FR-1, FR-3, FR-5, FR-7, FR-8 |
| `ConnectionManager` | Status, PAT em memória e ativação | State | FR-1, NFR-5 |
| `RefreshCoordinator` | Janela de 30 s, single-flight e 429 | Policy | FR-7, NFR-4 |
| `WorkItemService` | WIQL, lote e normalização | Repository/Adapter | FR-1, FR-7 |
| `StateCategoryResolver` | Categorias e estado `InProgress` | Strategy/Cache | FR-1, FR-5 |
| `DetailsService` | Detalhes sob demanda e texto seguro | Cache/LRU | FR-3 |
| `TransitionService` | Transição, classificação e pendência | State/Command | FR-5, FR-8 |
| `HttpClient` | Porta HTTP testável | Port | NFR-9 |
| `UndiciHttpClient` | `fetch` com timeout, limite e sem redirect | Adapter | NFR-5 |

### 4.1 Portas

```ts
export interface SecretPort {
  readPat(scope: SecretScope): Promise<string | null>;
  savePat(scope: SecretScope, pat: string): Promise<void>;
  deletePat(scope: SecretScope): Promise<boolean>;
}

export interface CachePort {
  read(): PersistedCacheData;
  save(data: PersistedCacheData): Promise<CommitOutcome>;
}

export interface ScopeStorePort {
  /** Primeira conexão ou troca de organização; preserva sessões se o scopeKey for o mesmo. */
  initialize(scope: PersistedScope, config: PersistedConfig): Promise<CommitOutcome>;
}

export interface PendingPort {
  read(): PendingTransition | null;
  save(pending: PendingTransition | null): Promise<CommitOutcome>;
}

export interface FocusPort {
  currentWorkItemId(): number | null;
  latestSessionId(): string | null;
}

export interface ConfigPort {
  automationEnabled(): boolean;
  currentConfig(): PersistedConfig;
}

export interface HttpClient {
  request<T>(request: HttpRequest): Promise<HttpResponse<T>>;
}
```

`CommitOutcome`, `PersistedCacheData` e `PendingTransition` são os tipos da fase 1 ([Persistence](./persistence.md), [Focus](./focus-timer-engine.md)) reexportados por `src/shared/domain`. `WorkItemSummary` é o alias de domínio de `CachedWorkItem` (mesmos campos, sem descrição ou critérios).

### 4.2 Tipos públicos

```ts
export interface AdoWarning {
  code: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  action: 'none' | 'retry' | 'renew-pat' | 'reconnect' | 'open-settings';
  workItemId?: number;
  retryAfterUtc?: string | null;
}

export interface ConnectionView {
  status:
    | 'disconnected'
    | 'validating'
    | 'connected'
    | 'offline'
    | 'expired'
    | 'forbidden'
    | 'missing-secret';
  lastRefreshAtUtc: string | null;
  nextRefreshAllowedAtUtc: string | null;
}

export interface WorkItemSummary {
  workItemId: number;
  title: string;
  state: string;
  category: 'Proposed' | 'InProgress' | 'Resolved' | 'Completed' | 'Removed' | 'Unknown';
  workItemType: string;
  url: string;
  changedAtUtc: string | null;
}

export interface CacheView {
  fetchedAtUtc: string | null;
  stale: boolean;
  items: readonly WorkItemSummary[];
}

export interface RefreshResult {
  source: 'cache' | 'network';
  items: readonly WorkItemSummary[];
  fetchedAtUtc: string | null;
  stale: boolean;
  warnings: readonly AdoWarning[];
}

export interface WorkItemDetails {
  workItemId: number;
  descriptionText: string;
  acceptanceCriteriaText: string;
  fetchedAtUtc: string;
}

export interface DetailsResult {
  details: WorkItemDetails | null;
  source: 'cache' | 'network';
  stale: boolean;
  warning?: AdoWarning;
}

export interface TransitionResult {
  status: 'applied' | 'skipped' | 'pending' | 'failed';
  workItemId: number;
  targetState?: string;
  error?: {
    code: string;
    message: string;
    retryable: boolean;
    status?: number;
  };
}
```

`AdoError` é a classe interna usada pelos handlers:

```ts
export class AdoError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
    readonly retryAfterUtc?: string | null,
  ) {
    super(message);
    this.name = 'AdoError';
  }
}

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PATCH';
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface HttpResponse<T> {
  status: number;
  headers: Record<string, string>;
  body: T | null;
  bytes: number;
}
```

## 5. Contratos de API

### 5.1 `AzureDevOpsGateway` — contrato interno

```ts
export interface ConnectInput {
  organization: string;
  project: string;
  pat: string;
  commandId: string;
}

export interface ConnectResult {
  connected: boolean;
  connection: ConnectionView;
  refresh: RefreshResult;
  warning?: AdoWarning;
}

export interface AzureDevOpsGateway {
  /**
   * Primeira conexão ou troca de escopo. Se o escopo for o mesmo da conexão
   * atual, preserva foco/cache e se comporta como renewPat.
   */
  connect(input: ConnectInput): Promise<ConnectResult>;
  /** Renova o PAT da mesma organização; limpa a pendência e agenda nova transição se houver foco. */
  renewPat(input: ConnectInput): Promise<ConnectResult>;
  /** Reativa a conexão após uma troca de projeto; recarrega o cache do store. */
  activate(scope: PersistedScope): Promise<void>;
  /** Limpa o PAT em memória; usado na troca de organização. */
  deactivate(): Promise<void>;
  /** Presença do PAT em memória; nunca devolve o valor. */
  hasPat(): boolean;
  getConnection(): ConnectionView;
  /** Cache em memória, sem rede. */
  getCache(): CacheView;
  /** Atualiza respeitando 30 s, single-flight e Retry-After. */
  refreshCache(reason: RefreshReason): Promise<RefreshResult>;
  /** Detalhes sob demanda; devolve cache stale em caso de falha. */
  getDetails(workItemId: number): Promise<DetailsResult>;
  /** Chamado pelo evento sessionStarted do Focus; não é awaited. */
  onFocusStarted(event: SessionStartedEvent): void;
  /** Interação explícita: retenta pendência e garante transição do foco. */
  onUserInteraction(reason: InteractionReason): Promise<void>;
  shutdown(): Promise<void>;
}

export type RefreshReason = 'connect' | 'startup' | 'open' | 'expand' | 'manual';
export type InteractionReason = 'expand' | 'refresh' | 'select' | 'retry';
```

- **Auth:** apenas main; a IPC chama o Gateway via casos de uso, não diretamente.
- **Idempotência:** `connect` valida antes de gravar; `renewPat` sobrescreve; `refreshCache` é single-flight; `onFocusStarted` deduplica por work item; `getDetails` é puro.
- **Erros:** `AdoError` com códigos `ADO_*`; `connect` pode lançar `AdoError`/`SecretError`/`StoreError`; `refreshCache`/`getDetails` devolvem warnings em vez de lançar para falhas esperadas.
- **Paginação:** WIQL devolve todos os IDs; a busca em lote é paginada em 200; não há paginação de UI.
- **Rate limit:** 30 s entre refreshes bem-sucedidos; `Retry-After` de 429; sem retry automático.
- **Versionamento:** contrato interno v1; a API do Azure é fixada em `7.1`.

### 5.2 `POST /{org}/{project}/_apis/wit/wiql` — IDs atribuídos

- **Requisito:** FR-1, FR-7.
- **Auth:** Basic com PAT; `vso.work_write` cobre leitura e escrita de work items.
- **Request:**

```http
POST /contoso/Portal/_apis/wit/wiql?api-version=7.1
Content-Type: application/json
Authorization: Basic <base64(:PAT)>

{
  "query": "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @me ORDER BY [System.ChangedDate] DESC"
}
```

- **Response 200:**

```json
{
  "queryType": "flat",
  "asOf": "2026-11-20T12:00:00.000Z",
  "columns": [{ "referenceName": "System.Id", "name": "ID", "url": "..." }],
  "workItems": [
    { "id": 1234, "url": "https://dev.azure.com/contoso/Portal/_apis/wit/workItems/1234" },
    { "id": 5678, "url": "https://dev.azure.com/contoso/Portal/_apis/wit/workItems/5678" }
  ]
}
```

- **Semântica:** devolve IDs de itens atribuídos ao usuário do PAT no projeto. A categoria não é filtrável por WIQL; o filtro `Completed`/`Removed` ocorre após a resolução das categorias.
- **Validação de conexão:** a mesma rota é usada com `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Id] = -1`. A query é válida, não retorna itens e valida projeto/PAT com escopo de leitura de work items, sem exigir administração do projeto.
- **Limite:** se houver mais de 5000 IDs, mantém os 5000 primeiros (ordem por `ChangedDate` descendente) e emite `ADO_ITEM_LIMIT`.
- **Erros:** 400 (query inválida), 401, 403, 404 (projeto), 429, 5xx, rede/timeout.
- **Idempotência:** GET lógico; seguro repetir.
- **Paginação:** não se aplica; a resposta é a lista completa. O lote seguinte é a busca de work items.
- **Rate limit:** 429 com `Retry-After`.
- **Versionamento:** `api-version=7.1`.

### 5.3 `GET /{org}/{project}/_apis/wit/workitems` — busca em lote

- **Requisito:** FR-1, FR-3, FR-7.
- **Auth:** Basic com PAT.
- **Request:**

```http
GET /contoso/Portal/_apis/wit/workitems?ids=1234,5678&fields=System.Id,System.Title,System.State,System.WorkItemType,System.TeamProject,System.ChangedDate&errorPolicy=Omit&api-version=7.1
```

- **Response 200:**

```json
{
  "count": 2,
  "value": [
    {
      "id": 1234,
      "rev": 5,
      "fields": {
        "System.Title": "Corrigir cálculo de frete",
        "System.State": "Active",
        "System.WorkItemType": "Bug",
        "System.TeamProject": "Portal",
        "System.ChangedDate": "2026-11-19T18:00:00.000Z"
      }
    }
  ]
}
```

- **Semântica:** `errorPolicy=Omit` omite itens inacessíveis/removidos. Itens ausentes da resposta são contados em `ado.batch.omitted`; a lista continua com os demais. Um lote com falha total falha o refresh (mantém o cache anterior).
- **Limite:** 200 IDs por chamada; no máximo 5000 itens.
- **Erros:** 400, 401, 403, 404, 429, 5xx, rede/timeout, resposta inválida.
- **Idempotência:** GET; seguro repetir.
- **Paginação:** lotes de 200; sem paginação de UI.
- **Rate limit:** 429 com `Retry-After`.
- **Versionamento:** `api-version=7.1`.

### 5.4 Estados do tipo (categorias)

- **Requisito:** FR-1, FR-5.
- **Auth:** Basic com PAT.
- **Request:**

```http
GET /contoso/Portal/_apis/wit/workitemtypes/Bug/states?api-version=7.1
```

- **Response 200:**

```json
{
  "count": 5,
  "value": [
    { "name": "New", "category": "Proposed", "color": "b2b2b2" },
    { "name": "Active", "category": "InProgress", "color": "007acc" },
    { "name": "Resolved", "category": "Resolved", "color": "ff9d00" },
    { "name": "Closed", "category": "Completed", "color": "339933" },
    { "name": "Removed", "category": "Removed", "color": "cc0000" }
  ]
}
```

- **Semântica:** cache por tipo, TTL de 24 h. Se a atualização falhar e houver cache anterior, usa o cache com `ADO_STATES_STALE`; se não houver, o refresh falha (atômico).
- **Escolha de `InProgress`:** o primeiro estado com categoria `InProgress` na ordem da resposta; se houver mais de um, loga o escolhido. Se nenhum existir, não escreve e emite `ADO_NO_INPROGRESS_STATE`.
- **Categoria desconhecida:** estado sem categoria reconhecida → `Unknown`; o item é mantido na lista com aviso, mas nunca é alvo de transição.
- **Erros:** 400 (tipo inválido), 401, 403, 404, 429, 5xx, rede/timeout.
- **Idempotência:** GET; cache por tipo.
- **Paginação:** não se aplica.
- **Rate limit:** 429 com `Retry-After`.
- **Versionamento:** `api-version=7.1`.

### 5.5 `GET /{org}/{project}/_apis/wit/workitems/{id}` — detalhes

- **Requisito:** FR-3.
- **Auth:** Basic com PAT.
- **Request:**

```http
GET /contoso/Portal/_apis/wit/workitems/1234?fields=System.Description,Microsoft.VSTS.Common.AcceptanceCriteria&api-version=7.1
```

- **Response 200:**

```json
{
  "id": 1234,
  "fields": {
    "System.Description": "<div>Corrigir o cálculo...</div>",
    "Microsoft.VSTS.Common.AcceptanceCriteria": "<ul><li>Frete &lt; 10 kg</li></ul>"
  }
}
```

- **Semântica:** os campos podem estar ausentes ou nulos. O Gateway converte HTML em **texto simples** (`html-to-text`), remove scripts/styles/iframes/imagens, normaliza espaços e limita a 64 000 caracteres por campo. O renderer nunca recebe HTML.
- **Cache:** memória, LRU de 20 itens, TTL de 5 min. Não persiste.
- **Falha:** se a rede falhar e houver cache, devolve o cache com `stale: true` e aviso; se não houver, devolve `details: null` + aviso. O painel mantém o que já tinha.
- **Erros:** 401 (PAT), 403, 404 (item removido), 429, 5xx, rede/timeout.
- **Idempotência:** GET; seguro repetir.
- **Paginação:** não se aplica.
- **Rate limit:** 429 com `Retry-After`.
- **Versionamento:** `api-version=7.1`.

### 5.6 `PATCH /{org}/{project}/_apis/wit/workitems/{id}` — transição de estado

- **Requisito:** FR-5, FR-8; [ADR-0007](../../adr/0007-transicao-de-estado-por-categoria.md).
- **Auth:** Basic com PAT; requer escrita em work items.
- **Request:**

```http
PATCH /contoso/Portal/_apis/wit/workitems/1234?api-version=7.1
Content-Type: application/json-patch+json
Authorization: Basic <base64(:PAT)>

[
  { "op": "replace", "path": "/fields/System.State", "value": "Active" }
]
```

- **Response 200:**

```json
{
  "id": 1234,
  "rev": 6,
  "fields": {
    "System.State": "Active",
    "System.WorkItemType": "Bug"
  }
}
```

- **Semântica:** uma única operação, apenas `System.State`. Sem `bypassRules`, sem `suppressNotifications`, sem outros campos. O estado alvo já foi validado como pertencente ao tipo e à categoria `InProgress`.
- **Pré-condições:** automação ativa; categoria atual `Proposed`; estado alvo resolvido; item em foco ou pendência válida.
- **Erros:** 400 (estado inválido), 401, 403, 404 (removido), 409 (conflito/estado inválido), 429, 5xx, rede/timeout.
- **Idempotência:** reaplicar o mesmo estado é idempotente; se o item já está em `InProgress`, a etapa de verificação o marca como `skipped` e não envia o PATCH.
- **Paginação:** não se aplica.
- **Rate limit:** 429 com `Retry-After`; sem retry automático.
- **Versionamento:** `api-version=7.1`.

### 5.7 HTTP genérico e erros

- **Base:** `https://dev.azure.com/{org}/{project}/_apis`.
- **Auth:** `Authorization: Basic base64(":" + pat)`; nunca na URL.
- **Headers:** `Accept: application/json`, `Content-Type` conforme o endpoint, `User-Agent: AWA/<version>`.
- **Timeout:** 10 s por requisição (`AbortSignal.timeout`).
- **Redirect:** `redirect: 'error'`; 3xx é erro (`ADO_REDIRECT_BLOCKED`).
- **Resposta:** limite de 5 MB; JSON obrigatório nos endpoints JSON; corpo inválido → `ADO_INVALID_RESPONSE`.
- **TLS:** validação padrão do Node; sem desabilitar verificação.
- **Proxy:** não configurado na v1; a rede é a do sistema.
- **Retry:** nenhum; 429/5xx/rede são devolvidos ao chamador.

## 6. Modelo de dados

```mermaid
erDiagram
  CONNECTION ||--o| SCOPE : "aponta para"
  SCOPE ||--o{ CACHED_ITEM : "cache"
  CACHED_ITEM ||--o| TYPE_STATES : "tipo"
  CACHED_ITEM ||--o| DETAILS : "detalhes em memória"
  FOCUS ||--o| CACHED_ITEM : "item em foco"
  CONNECTION ||--o| PENDING_TRANSITION : "no máximo uma"
  CONNECTION {
    string status
    string scopeKey
    string lastRefreshAtUtc
  }
  SCOPE {
    string organization
    string project
  }
  CACHED_ITEM {
    int workItemId
    string title
    string state
    string category
    string workItemType
    string url
  }
  TYPE_STATES {
    string type
    string statesJson
    string fetchedAtUtc
  }
  DETAILS {
    int workItemId
    string descriptionText
    string acceptanceCriteriaText
  }
  PENDING_TRANSITION {
    int workItemId
    string toState
    string lastErrorCode
    int attempts
  }
```

| Entidade | Onde | Campos | Retenção |
|---|---|---|---|
| `ConnectionState` | Memória | `status`, `scope`, `pat` (memória), `lastRefreshAt`, `nextAllowedAt`, `lastErrorCode` | Sessão |
| `WorkItemSummary` | Memória + `cache.json` | `workItemId`, `title`, `state`, `category`, `workItemType`, `url`, `changedAtUtc` | Até a próxima atualização; stale após 24 h |
| `TypeStates` | Memória | `type`, `states: {name, category}[]`, `fetchedAt` | 24 h (TTL) |
| `WorkItemDetails` | Memória | `workItemId`, `descriptionText`, `acceptanceCriteriaText`, `fetchedAt` | 5 min / LRU 20 |
| `PendingTransition` | Memória + `state.json` | `workItemId`, `fromState`, `toState`, `lastErrorCode`, `attempts`, timestamps | Até sucesso, troca de foco ou nova conexão |

**Índices em memória:**

| Consulta | Estrutura | Complexidade |
|---|---|---|
| Resumo por ID | `Map<workItemId, WorkItemSummary>` | O(1) |
| Estados por tipo | `Map<type, TypeStates>` | O(1) |
| Detalhes por ID | `Map` com LRU | O(1) amortizado |
| Fila de transição | `Array` + `Set<workItemId>` | O(1) por job |

**Privacidade:** `WorkItemSummary.title` é metadado confidencial e existe no `cache.json` (fase 1); descrição/critérios existem apenas em memória e nunca são logados. A URL é construída pelo Gateway e não vem de conteúdo remoto.

**Retenção:** cache substituído na próxima atualização e limpo na troca de escopo; estados expiram em 24 h; detalhes expiram em 5 min; pendência é única e limitada ao foco.

**Integridade da cache:** um item só entra no cache se tiver `workItemId` inteiro positivo, `title`/`state`/`workItemType` não vazios, `category` válida e URL `https` no host permitido. Itens inválidos são descartados com `ado.batch.invalid`; se todos forem inválidos, o refresh mantém o cache anterior e emite aviso. `Completed` e `Removed` são filtrados; `Unknown` permanece com aviso. A cache nunca contém descrição, critérios ou corpo de resposta.

## 7. Máquinas de estado

### 7.1 Conexão

```mermaid
stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> Validating: connect()
  Disconnected --> MissingSecret: activate() sem PAT
  Disconnected --> Connected: activate() com PAT
  Validating --> Connected: validação ok
  Validating --> Disconnected: falha (nada é salvo)
  Connected --> Offline: rede/5xx
  Connected --> Expired: 401
  Connected --> Forbidden: 403
  Offline --> Connected: refresh ok
  MissingSecret --> Validating: connect()/renewPat()
  Expired --> Validating: renewPat()
  Forbidden --> Validating: renewPat()
  Connected --> Disconnected: deactivate()
  Offline --> Disconnected: deactivate()
  Expired --> Disconnected: deactivate()
  Forbidden --> Disconnected: deactivate()
  MissingSecret --> Disconnected: deactivate()
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Disconnected` | `connect` | `Validating` | Não | Valida sem salvar |
| `Disconnected` | `activate` sem PAT | `MissingSecret` | Não | Cache offline + aviso de reconexão |
| `Disconnected` | `activate` com PAT | `Connected` | Não | Ativa e agenda refresh |
| `Validating` | 200 | `Connected` | Não | Salva segredo/config e ativa |
| `Validating` | 401/403/404/rede | `Disconnected` | Não | Erro; nada é salvo |
| `Connected` | refresh 200 | `Connected` | Não | Atualiza cache |
| `Connected` | 401 | `Expired` | Não | Banner persistente |
| `Connected` | 403 | `Forbidden` | Não | Aviso de permissão |
| `Connected` | 429/5xx/rede | `Offline` | Não | Cache + aviso; sem retry automático |
| `MissingSecret` | `connect`/`renewPat` | `Validating` | Não | Revalida e grava |
| `Expired`/`Forbidden` | `renewPat` | `Validating` | Não | Revalida |
| `Expired`/`Forbidden` | refresh | mesmo estado | Sim | `ADO_AUTH_EXPIRED`/`ADO_FORBIDDEN`, sem chamada |
| `MissingSecret` | refresh | `MissingSecret` | Sim | `ADO_MISSING_SECRET`, sem chamada |
| `Disconnected` | refresh | `Disconnected` | Sim | `ADO_NOT_CONNECTED` |
| Qualquer | `deactivate` | `Disconnected` | Não | Limpa PAT em memória |

### 7.2 Refresh

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Refreshing: refresh()
  Refreshing --> Idle: sucesso
  Refreshing --> Backoff: 429
  Refreshing --> Idle: falha transitória
  Backoff --> Idle: Retry-After vencido + interação
  Idle --> Idle: < 30 s desde o último sucesso
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Idle` | `refresh` | `Refreshing` | Não | Inicia |
| `Idle` | `refresh` com < 30 s | `Idle` | Não | Devolve cache; `skipped: fresh` |
| `Refreshing` | `refresh` concorrente | `Refreshing` | Não | Retorna a mesma promise |
| `Refreshing` | 200 | `Idle` | Não | Salva cache e recalcula `lastSuccess` |
| `Refreshing` | 429 | `Backoff` | Não | `nextAllowed = now + Retry-After` |
| `Backoff` | `refresh` antes do prazo | `Backoff` | Não | Cache + `ADO_RATE_LIMITED`; sem chamada |
| `Backoff` | `refresh` após o prazo + interação | `Refreshing` | Não | Tenta uma vez |
| `Refreshing` | 5xx/rede/timeout | `Idle` | Não | Mantém cache; `ADO_OFFLINE` |

### 7.3 Transição

```mermaid
stateDiagram-v2
  [*] --> Queued
  Queued --> Checking: worker
  Checking --> Applying: categoria Proposed + estado alvo
  Checking --> Skipped: já não é Proposed | automação off | sem estado
  Applying --> Applied: 200
  Applying --> Pending: 429/5xx/rede/timeout
  Applying --> Failed: 400/401/403/404/409
  Applied --> [*]
  Skipped --> [*]
  Pending --> [*]
  Failed --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Queued` | worker inicia | `Checking` | Não | Resolve item/tipo/estado |
| `Checking` | categoria ≠ Proposed | `Skipped` | Não | Nenhum PATCH |
| `Checking` | automação off | `Skipped` | Não | Nenhum PATCH |
| `Checking` | sem estado `InProgress` | `Failed` | Não | `ADO_NO_INPROGRESS_STATE`; sem pendência |
| `Applying` | 200 | `Applied` | Não | Atualiza cache; limpa pendência |
| `Applying` | 429/5xx/rede/timeout | `Pending` | Não | Pendência se ainda em foco |
| `Applying` | 401/403/404/409/400 | `Failed` | Não | Aviso; sem pendência |
| `Pending` | interação explícita | `Checking` | Não | Uma nova tentativa |
| `Pending` | troca de foco | `Checking`/`Failed` | Não | Uma tentativa e descarte se falhar |

## 8. Fluxos detalhados

### 8.1 Conexão e carga inicial (HLD §5.1)

```mermaid
sequenceDiagram
  participant S as Settings UI
  participant I as IPC
  participant G as Gateway
  participant A as Azure DevOps
  participant V as SecretStore
  participant L as LocalStore
  S->>I: settings:connect(org, project, pat)
  I->>G: connect(input)
  G->>G: valida formato de org/project/PAT
  G->>A: WIQL de validação (10 s)
  alt 200
    A-->>G: ok
    G->>V: savePat(scope, pat)
    alt segredo ok
      alt escopo novo
        G->>L: initialize(scope, config)
        alt config falha
          G->>V: deletePat(scope) (compensação)
          G-->>I: erro de store; nada salvo
        end
      else mesmo escopo
        Note over G,L: preserva foco/cache (renewPat)
      end
      G->>G: ativa conexão e PAT em memória
      G->>A: WIQL + lote + estados
      A-->>G: itens
      G->>G: filtra Completed/Removed e ordena
      G->>L: saveCache(itens)
      G-->>I: connected + refresh
    else segredo falha
      G-->>I: SECRET_*; configuração não salva
    end
  else 401/403/404/rede
    A-->>G: erro
    G-->>I: AdoError; nada salvo
  end
```

- A validação usa uma query WIQL de leitura no projeto, sem exigir escopo de administração.
- O PAT é validado **antes** de ser gravado. Se o segredo falhar, a configuração não é persistida.
- Se o escopo já for o atual (mesma organização e projeto), `connect` **não** chama `initialize`: ele revalida o PAT, preserva foco/cache e se comporta como `renewPat`.
- Se a configuração falhar depois do segredo, o Gateway tenta remover o PAT (compensação); se a remoção falhar, o PAT válido permanece e pode ser reutilizado.
- Se a primeira carga falhar após a conexão ser salva, a conexão permanece e o status fica `Offline`/`Expired`/`Forbidden` com aviso; o cache anterior é mantido.

### 8.2 Atualização da lista (HLD §5.2)

```mermaid
sequenceDiagram
  participant U as Bar UI
  participant I as IPC
  participant G as Gateway
  participant C as Cache
  participant A as Azure DevOps
  U->>I: abrir/expandir
  I->>G: getCache() imediato
  G-->>I: cache em memória
  I->>G: refreshCache('expand')
  alt < 30 s desde o último sucesso
    G-->>I: cache (skipped: fresh)
  else single-flight
    G->>A: WIQL
    A-->>G: IDs
    G->>A: lotes de 200
    A-->>G: resumos
    G->>A: estados por tipo (cache 24 h)
    A-->>G: categorias
    G->>G: filtra Completed/Removed
    G->>C: saveCache
    G-->>I: RefreshResult
  end
```

- O cache é exibido primeiro; a rede nunca bloqueia a abertura.
- O intervalo mínimo de 30 s é global; várias barras são coalescidas em uma chamada.
- A resolução de estados é atômica: se um tipo não puder ser resolvido e não houver cache válido, o refresh falha e o cache anterior é mantido.
- Itens cujo estado não é reconhecido ficam com `category: Unknown` e um aviso; `Completed`/`Removed` são excluídos.

### 8.3 Transição ao entrar em foco (HLD §5.3)

```mermaid
sequenceDiagram
  participant F as FocusEngine
  participant G as Gateway
  participant A as Azure DevOps
  participant P as PendingPort
  participant C as Cache
  F->>G: sessionStarted({workItemId, cause='select'})
  G->>G: enfileira transição (dedupe por ID)
  G->>G: automação ativa?
  alt desativada
    G-->>F: skipped (sem escrita)
  else ativa
    G->>C: resumo cache (≤ 30 s) ou busca por ID
    G->>A: estados do tipo (se necessário)
    A-->>G: categorias + InProgress
    alt categoria != Proposed
      G-->>F: skipped
    else categoria Proposed e estado alvo existe
      G->>A: PATCH System.State
      alt 200
        A-->>G: ok
        G->>C: atualiza item (InProgress)
        G->>P: limpa pendência
      else transitório
        A-->>G: 429/5xx/rede/timeout
        G->>P: salva pendência (se em foco)
      else permanente
        A-->>G: 400/401/403/404/409
        G->>G: aviso; sem pendência
      end
    end
  end
```

- O foco não espera a escrita; o evento é consumido de forma assíncrona.
- O estado alvo é o primeiro `InProgress` do tipo; se não existir, nada é escrito.
- Um 401 muda a conexão para `Expired` e mostra o banner; um 403 para `Forbidden`.
- Um 404/409/400 é permanente e não vira pendência; o item pode estar removido ou o estado mudou.

### 8.4 Pendência e troca de foco

```mermaid
sequenceDiagram
  participant F as FocusEngine
  participant G as Gateway
  participant P as PendingPort
  participant A as Azure DevOps
  F->>G: sessionStarted(B)
  Note over G: existe pendência de A
  G->>P: lê pendência de A
  G->>A: tenta A uma única vez
  alt sucesso ou permanente
    A-->>G: ok/erro permanente
    G->>P: limpa pendência
  else transitório
    A-->>G: erro transitório
    G->>P: limpa pendência (descartada)
    G->>G: aviso ADO_TRANSITION_DISCARDED
  end
  G->>G: enfileira transição de B
```

- A pendência anterior é tentada uma vez e sempre descartada, mesmo se falhar de novo ([ADR-0007](../../adr/0007-transicao-de-estado-por-categoria.md)).
- A nova transição é enfileirada depois; se falhar de forma transitória e B ainda estiver em foco, vira a nova pendência.
- O descarte gera aviso; o foco continua.

### 8.5 Retry em interação explícita

```mermaid
sequenceDiagram
  participant U as Bar UI
  participant I as IPC
  participant G as Gateway
  participant P as PendingPort
  U->>I: expandir / clicar em tentar novamente
  I->>G: onUserInteraction('expand'|'retry')
  alt pendência existe
    G->>P: lê pendência
    alt ainda em foco e Retry-After vencido
      G->>G: tenta uma vez
      alt transitório
        G->>P: mantém pendência (attempts+1)
      else sucesso/permanente
        G->>P: limpa
      end
    else fora de foco ou Retry-After pendente
      G->>G: no-op/aviso
    end
  else foco atual existe e automação ativa
    G->>G: enfileira transição do foco (cause=interaction)
  end
```

- A interação explícita cobre o caso de o app ter reaberto com a task em foco ainda em `Proposed` e sem pendência (por exemplo, crash antes da primeira tentativa).
- Nunca há retry em startup, restore, tick ou timer.

### 8.6 PAT expirado, permissão e offline

```mermaid
sequenceDiagram
  participant G as Gateway
  participant A as Azure DevOps
  participant S as Settings
  G->>A: qualquer chamada
  alt 401
    A-->>G: 401
    G->>G: status=Expired; limpa PAT em memória
    G->>S: aviso persistente + link de renovação
  else 403
    A-->>G: 403
    G->>G: status=Forbidden
    G->>S: aviso de permissão/escopo
  else 429/5xx/rede
    A-->>G: falha
    G->>G: status=Offline; mantém cache
    G->>S: aviso discreto + retry manual
  end
```

### 8.7 Detalhes ao expandir

```mermaid
sequenceDiagram
  participant U as Bar UI
  participant G as Gateway
  participant A as Azure DevOps
  U->>G: getDetails(id)
  alt cache fresco (≤ 5 min)
    G-->>U: cache
  else
    G->>A: GET work item fields
    alt 200
      A-->>G: HTML
      G->>G: HTML→texto, cap 64k
      G-->>U: texto + cache
    else falha
      A-->>G: erro
      alt cache existe
        G-->>U: cache stale + aviso
      else
        G-->>U: null + aviso
      end
    end
  end
```

## 9. Algoritmos

### 9.1 Refresh com janela e single-flight

```text
refresh(reason):
  se status != Connected/Offline: return cache + ADO_NOT_CONNECTED/AUTH
  se inFlight != null: return inFlight
  se now < nextAllowedAt: return cache + ADO_RATE_LIMITED
  se reason in {open, expand} e now - lastSuccess < 30s:
    return cache + skipped:fresh
  inFlight = fetchAndCommit()
  try: return await inFlight
  finally: inFlight = null

fetchAndCommit():
  ids = wiql()
  resumos = batches(ids, 200)
  tipos = distinct(resumos.type)
  para cada tipo: states = statesCache.getOrFetch(tipo)  # atômico
  itens = resumos.map(classificar).filter(cat not in {Completed, Removed})
  saveCache(itens)
  lastSuccess = now
  status = Connected
  return itens
```

- **Complexidade:** O(i) itens + O(t) tipos; i ≤ 5000, t ≤ tipos do processo (tipicamente < 10).
- **Casos de borda:** 0 itens; tipo sem estados; estados stale; lote parcial; 429; cache save failure; geração de cache mudou durante a transição.
- **Critério de parada:** uma atualização por chamada; sem loop de retry.

### 9.2 Categoria e escolha do InProgress

```text
resolveCategory(tipo, estado):
  states = getStates(tipo)            # cache 24 h
  s = states.find(name == estado) ?? states.find(name equalsIgnoreCase)
  return s?.category ?? 'Unknown'

inProgressState(tipo):
  states = getStates(tipo)
  return first(s in states where s.category == 'InProgress')?.name ?? null
```

- **Complexidade:** O(s) por tipo, s ≤ ~20.
- **Casos de borda:** estado renomeado; processo com múltiplos `InProgress` (primeiro); categoria ausente; tipo desconhecido.
- **Critério de parada:** uma escolha por transição; sem escrita se não houver estado alvo.

### 9.3 Classificação da transição

```text
apply(job):
  se automation off: return skipped
  item = cache.getFresh(job.id, 30s) ?? fetchById(job.id)
  se item == null: return failed(ADO_NOT_FOUND)
  cat = resolveCategory(item.type, item.state)
  se cat != Proposed: return skipped
  target = inProgressState(item.type)
  se target == null: return failed(ADO_NO_INPROGRESS_STATE)
  try:
    patch(item.id, target)
    cache.update(item.id, target, 'InProgress')
    pending.clear()
    return applied
  catch e:
    se e.retryable:
      se focus.currentWorkItemId() == item.id:
        pending.save({item.id, from:item.state, to:target, code:e.code, attempts+1})
      return pending
    senão:
      return failed(e)
```

- **Complexidade:** O(1) + chamadas HTTP.
- **Casos de borda:** item já em `InProgress` (skip); item removido (404); estado inválido (409); timeout após o servidor aplicar (retry vê `InProgress` e faz skip); automação desligada no meio.
- **Critério de parada:** um PATCH por verificação; sem retry automático.

### 9.4 Pendência

```text
onFocusStarted(event):
  se event.cause == 'restore': return        # sem escrita automática
  se automation off:
    se pending != null: pending.clear(); warn DISCARDED
    return
  se pending != null e pending.workItemId != event.workItemId:
    enqueue({id: pending.workItemId, reason: 'focus-change', once: true})
    pending.clear()                            # a tentativa usa o registro capturado
  enqueue({id: event.workItemId, reason: 'focus'})

onUserInteraction(reason):
  p = pending.read()
  se p != null:
    se p.workItemId != focus.current: pending.clear(); warn DISCARDED; return
    se now < retryAfter: warn RATE_LIMITED; return
    enqueue({id: p.workItemId, reason: 'retry', once: true})
  senão:
    id = focus.current
    se id != null e automation on:
      enqueue({id, reason: 'interaction'})   # a verificação decide se é Proposed
```

- **Complexidade:** O(1) + fila.
- **Casos de borda:** troca rápida de foco; pendência de item removido; `Retry-After` pendente; app reiniciado (sem retry automático).
- **Critério de parada:** uma tentativa por interação; no máximo uma pendência persistida.

### 9.5 HTML para texto

```text
toText(html):
  se vazio: return ''
  texto = htmlToText(html, {
    wordwrap: false,
    selectors: skip(script, style, iframe, object, embed, img),
    ignoreHref: true,
  })
  texto = normalizarEspacos(texto)   # \r\n→\n, colapsar >2 linhas em branco
  texto = limitar(texto, 64000)
  return texto.trim()
```

- **Complexidade:** O(n) no tamanho do HTML.
- **Casos de borda:** HTML malformado; entidades; `<script>`; `<style>`; `<iframe>`; imagem com `onerror`; links `javascript:`; conteúdo vazio; 1 MB de HTML (cortado antes/depois).
- **Critério de parada:** sempre devolve texto, nunca HTML; nenhuma exceção de parsing derruba a chamada (fallback para string vazia + aviso).

### 9.6 `Retry-After`

```text
parseRetryAfter(value):
  se número: segundos = inteiro
  senão: segundos = (parseDate(value) - nowUtc) / 1000
  segundos = clamp(segundos, 0, 3600)
  return nowUtc + segundos
```

- **Complexidade:** O(1).
- **Casos de borda:** valor ausente (usa 60 s), data no passado (0), valor absurdo (cap 1 h), múltiplos headers (primeiro).
- **Critério de parada:** um `nextAllowedAt` por resposta 429.

## 10. Tratamento de erros

| Classe | Detecção | Resposta | Retry? | Pendência? | Log level |
|---|---|---|---|---|---|
| `ADO_INVALID_INPUT` | Formato de org/project/PAT/ID | Erro de validação; nada é salvo | Não | Não | `warn` |
| `ADO_UNAUTHORIZED` | 401 | Status `Expired`; limpa PAT em memória; banner | Não até renovar | Não | `warn` |
| `ADO_MISSING_SECRET` | `activate` sem PAT no cofre | Status `MissingSecret`; cache offline; pede reconexão | Não até reconectar | Não | `warn` |
| `ADO_FORBIDDEN` | 403 | Status `Forbidden`; aviso de escopo | Não até renovar | Não | `warn` |
| `ADO_NOT_FOUND` | 404 | Aviso; item removido/projeto inválido | Não | Não | `warn` |
| `ADO_CONFLICT` | 409 | Aviso; estado mudou | Não | Não | `warn` |
| `ADO_VALIDATION` | 400 | Aviso; payload/estado inválido | Não | Não | `error` |
| `ADO_RATE_LIMITED` | 429 | `Retry-After` respeitado; cache mantido | Sim, manual | Sim, se em foco | `warn` |
| `ADO_SERVER` | 5xx | Cache mantido; status `Offline` | Sim, manual | Sim, se em foco | `error` |
| `ADO_NETWORK` | DNS/TLS/reset | Cache mantido; status `Offline` | Sim, manual | Sim, se em foco | `warn` |
| `ADO_TIMEOUT` | 10 s | Cache mantido; status `Offline` | Sim, manual | Sim, se em foco | `warn` |
| `ADO_INVALID_RESPONSE` | JSON/contrato inválido | Cache mantido; aviso | Sim, manual | Sim, se escrita | `error` |
| `ADO_PAYLOAD_TOO_LARGE` | > 5 MB | Aborta a leitura; aviso | Não | Não | `error` |
| `ADO_REDIRECT_BLOCKED` | 3xx | Aborta; aviso | Não | Não | `error` |
| `ADO_NO_INPROGRESS_STATE` | Estados do tipo | Aviso; nenhuma escrita | Não | Não | `warn` |
| `ADO_UNKNOWN_STATE` | Categoria desconhecida | Item com `Unknown`; aviso | Não | Não | `info` |
| `ADO_ITEM_LIMIT` | > 5000 IDs | Trunca; aviso | Não | Não | `warn` |
| `ADO_NOT_CONNECTED` | Sem conexão | Cache + aviso | Não | Não | `debug` |

**Regras de pendência:**

- Só 429, 5xx, rede, timeout e resposta inválida de escrita geram pendência.
- 400/401/403/404/409 nunca geram pendência.
- A pendência só é gravada se o item ainda está em foco.
- No máximo uma pendência; uma nova substitui a anterior somente após a tentativa única da antiga.
- `Retry-After` é mantido em memória; após reiniciar, uma interação explícita pode tentar uma vez e receber 429 novamente (sem loop).

## 11. Concorrência e consistência

- **Refresh single-flight.** Uma única atualização em andamento; chamadas concorrentes compartilham a promise. O intervalo de 30 s é global.
- **Transições serializadas.** Uma fila FIFO com no máximo 10 jobs; dedupe por `workItemId`; uma transição por vez. A UI não espera.
- **Pendência única.** O `PendingPort` grava no máximo um registro; a troca de foco captura a pendência antiga, limpa e tenta uma vez.
- **Geração de cache.** Uma transição bem-sucedida incrementa `cacheGeneration`; um refresh iniciado antes dela e concluído depois é descartado em vez de sobrescrever o estado novo. O próximo refresh corrige a lista.
- **Detalhes single-flight por item.** Duas expansões do mesmo item compartilham a promise; itens diferentes podem buscar em paralelo (limite 2).
- **Cancelamento.** `deactivate`/`shutdown` aborta requisições em voo e limpa o PAT em memória. Respostas de uma conexão antiga são ignoradas por `scopeKey`.
- **Sem rede no timer.** O tick do Focus não chama o Gateway; `sessionStarted` agenda trabalho assíncrono.
- **Idempotência.** GETs são seguros; PATCH é idempotente para o mesmo estado; um timeout após o PATCH é retentado apenas por interação e a verificação evita escrita desnecessária.
- **Ordem de cache.** `saveCache` é last-write-wins no `LocalStore`; a geração evita que um refresh antigo derrube uma transição nova.
- **Rate limit local.** `nextAllowedAt` é atualizado por 429 e respeitado por todas as chamadas de refresh; não há timer de retry.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_ADO_API_VERSION` | `7.1` | Não | Não | Versão fixa da API |
| `AWA_ADO_BASE_URL` | `https://dev.azure.com` | Não | Não | Host único; sem proxy |
| `AWA_ADO_TIMEOUT_MS` | `10000` | Não | Não | Timeout por requisição |
| `AWA_ADO_REFRESH_MIN_INTERVAL_MS` | `30000` | Não | Não | Intervalo mínimo entre refreshes bem-sucedidos |
| `AWA_ADO_BATCH_SIZE` | `200` | Não | Não | IDs por busca em lote |
| `AWA_ADO_MAX_ITEMS` | `5000` | Não | Não | Limite de itens por lista |
| `AWA_ADO_MAX_RESPONSE_BYTES` | `5242880` | Não | Não | Limite de resposta HTTP |
| `AWA_ADO_MAX_DETAILS_CHARS` | `64000` | Não | Não | Limite por campo de detalhes |
| `AWA_ADO_STATES_TTL_MS` | `86400000` | Não | Não | TTL do cache de estados por tipo |
| `AWA_ADO_DETAILS_TTL_MS` | `300000` | Não | Não | TTL dos detalhes em memória |
| `AWA_ADO_DETAILS_CACHE_ITEMS` | `20` | Não | Não | LRU de detalhes |
| `AWA_ADO_RETRY_AFTER_MAX_MS` | `3600000` | Não | Não | Cap do `Retry-After` |
| `AWA_ADO_TRANSITION_QUEUE_MAX` | `10` | Não | Não | Profundidade da fila de transição |
| `AWA_ADO_USER_AGENT` | `AWA/<version>` | Não | Não | User-Agent |

Nenhuma é segredo. O PAT nunca é configuração.

## 13. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `ado.connect.started` | `info` | `scopeKey`, `commandId` | Início da validação |
| `ado.connect.succeeded` | `info` | `scopeKey`, `durationMs`, `commandId` | Conexão salva |
| `ado.connect.failed` | `warn` | `scopeKey`, `code`, `durationMs` | Validação/segredo/store falhou |
| `ado.refresh.started` | `debug` | `reason`, `commandId` | Início |
| `ado.refresh.succeeded` | `info` | `items`, `durationMs`, `statesCalls`, `commandId` | Cache atualizado |
| `ado.refresh.skipped` | `debug` | `reason`, `why` | Janela de 30 s, single-flight ou sem conexão |
| `ado.refresh.failed` | `warn` | `code`, `durationMs`, `commandId` | Falha; cache mantido |
| `ado.http.completed` | `debug` | `method`, `route`, `status`, `durationMs`, `bytes`, `requestId` | Cada chamada; **sem URL completa/corpo** |
| `ado.http.failed` | `warn` | `method`, `route`, `code`, `status`, `durationMs`, `requestId` | Falha de rede/HTTP |
| `ado.states.resolved` | `debug` | `type`, `count`, `inProgressState`, `source` | Cache de estados |
| `ado.states.stale` | `warn` | `type`, `ageMs` | Falha ao atualizar; usa cache |
| `ado.transition.started` | `debug` | `workItemId`, `from`, `to`, `reason` | Início do PATCH |
| `ado.transition.applied` | `info` | `workItemId`, `to`, `durationMs` | 200 |
| `ado.transition.skipped` | `debug` | `workItemId`, `why` | Já não é Proposed/automação off |
| `ado.transition.pending` | `warn` | `workItemId`, `code`, `attempts` | Falha transitória persistida |
| `ado.transition.failed` | `warn` | `workItemId`, `code` | Falha permanente |
| `ado.transition.discarded` | `warn` | `workItemId`, `code` | Pendência antiga descartada |
| `ado.details.fetched` | `debug` | `workItemId`, `durationMs`, `chars` | Detalhes convertidos |
| `ado.details.stale` | `warn` | `workItemId`, `code` | Falha com cache |
| `ado.auth.expired` | `warn` | `scopeKey` | 401 |
| `ado.auth.missing_secret` | `warn` | `scopeKey` | Ativação sem PAT no cofre |
| `ado.auth.forbidden` | `warn` | `scopeKey` | 403 |
| `ado.ratelimit` | `warn` | `route`, `retryAfterMs` | 429 |

**Métricas:** sem telemetria. `durationMs` é logado; chamadas > 2 s geram `slow=true`. O tempo de refresh e o número de itens permitem diagnosticar NFR-1/NFR-3.

**Traces:** sem tracing distribuído. `requestId` correlaciona a chamada; `commandId` correlaciona a interação; `sessionId` correlaciona a transição com o foco; `workItemId` correlaciona o item.

**Privacidade:** nunca logar título, descrição, critérios, corpo de resposta, header `Authorization`, PAT ou URL completa com query. `route` é o template (`/wit/wiql`, `/wit/workitems`), não a URL concreta.

**Diagnóstico:**

- 401/403 → `ado.auth.*` + status da conexão.
- Lista vazia inesperada → `ado.refresh.succeeded.items` + `ado.batch.omitted` + `ado.states.*`.
- Transição não aplicada → `ado.transition.*` + `code` + categoria.
- Lentidão → `ado.http.completed.durationMs` + `ado.refresh.succeeded.durationMs`.
- Cache antigo → `ado.refresh.failed` + `cache.fetchedAtUtc`.

## 14. Testabilidade

**Seams e fakes:**

- `HttpClient` → `FakeHttpClient` com respostas em fila por rota/status; `FaultyHttpClient` para timeout/rede.
- `SecretPort` → `InMemorySecretStore`; `CachePort` → `InMemoryCache`; `PendingPort` → `InMemoryPending`; `FocusPort`/`ConfigPort` → fakes.
- `Clock` → `FakeClock` para 30 s, TTLs e `Retry-After`.
- `Logger` → `RecordingLogger`.
- `HtmlToText` → função pura testada com fixtures hostis.

**Fixtures de contrato (sanitizadas, sem dados reais):**

| Fixture | Uso |
|---|---|
| `wiql-200.json` | Lista de IDs |
| `wiql-empty.json` | Nenhum item |
| `workitems-batch-200.json` | Resumos |
| `workitems-batch-partial.json` | `errorPolicy=Omit` |
| `states-200.json` | Categorias |
| `states-multiple-inprogress.json` | Escolha do primeiro |
| `states-none-inprogress.json` | Sem escrita |
| `details-200.html.json` | HTML hostil + entidades |
| `patch-200.json` | Transição aplicada |
| `error-401.json`, `error-403.json`, `error-404.json`, `error-409.json`, `error-429.json`, `error-500.json` | Mapeamento |

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Connect válido | Valida → grava segredo → inicializa → carrega |
| 2 | Connect 401 | Nada é salvo; `ADO_UNAUTHORIZED` |
| 3 | Connect 403 | Nada é salvo; `ADO_FORBIDDEN` |
| 4 | Connect com projeto inválido | Nada é salvo; `ADO_NOT_FOUND` |
| 5 | Falha ao gravar segredo | Configuração não é salva |
| 6 | Falha ao inicializar store | `deletePat` de compensação |
| 7 | Refresh 200 | Cache atualizado; `Completed`/`Removed` filtrados |
| 8 | Refresh com < 30 s | Sem chamada; `skipped:fresh` |
| 9 | 10 refreshes concorrentes | Uma chamada |
| 10 | 429 | `Retry-After` respeitado; cache mantido |
| 11 | 5xx/rede/timeout | Cache mantido; `Offline` |
| 12 | 401 no refresh | `Expired`; banner; sem retry |
| 13 | Item sem categoria | `Unknown`; aviso |
| 14 | Tipo sem `InProgress` | Nenhum PATCH; `ADO_NO_INPROGRESS_STATE` |
| 15 | Transição Proposed→InProgress | PATCH só com `System.State`; cache atualizado |
| 16 | Item já InProgress | `skipped`; sem PATCH |
| 17 | Automação desligada | `skipped`; sem PATCH |
| 18 | 404/409/400 na transição | Falha permanente; sem pendência |
| 19 | 429/5xx/timeout na transição | Pendência se em foco |
| 20 | Troca de foco com pendência | Uma tentativa; descarte com aviso se falhar |
| 21 | Retry explícito | Uma tentativa; sucesso limpa; transitório mantém |
| 22 | Restore do app | Sem transição/retry automático |
| 23 | Detalhes com `<script>`/`onerror`/`iframe` | Texto puro; nenhum HTML |
| 24 | Detalhes com cache e falha | Cache stale + aviso |
| 25 | Cache save falha | Lista em memória; aviso |
| 26 | Transição durante refresh | Geração impede sobrescrita |
| 27 | Varredura de privacidade | Sem título/descrição/PAT/corpo em logs |
| 28 | 500 itens em 5 lotes | Refresh < 500 ms no fake; sem chamada real |

**Contract tests:** os parsers de WIQL, lote, estados e detalhes rodam contra as fixtures; o `FakeHttpClient` valida a forma da requisição (método, rota, headers, body) sem rede. Um teste `@live` opcional, fora do CI, usa uma organização/projeto de teste e um work item descartável para o smoke de PATCH.

**Privacidade:** a varredura captura logs e o `cache.json`; verifica ausência de `description`, `acceptanceCriteria`, PAT, header Basic e títulos em logs.

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-1 — conectar e listar atribuídos | `ConnectionManager`, `WorkItemService` | §5.2, §5.3 | 1–6, 7 |
| FR-1 — excluir Completed/Removed | `StateCategoryResolver` | §5.4, §9.2 | 7, 13 |
| FR-3 — detalhes sob demanda | `DetailsService` | §5.5 | 23, 24 |
| FR-5 — transição por categoria | `TransitionService` | §5.6, §9.3 | 15–17 |
| FR-5 — sem reverter/concluir | `TransitionService` | §5.6 | 15, 16 |
| FR-7 — cache e atualização sem polling | `RefreshCoordinator` | §5.1, §9.1 | 7–11 |
| FR-8 — 401/403/404/409/429/5xx | `errors`, `TransitionService` | §10 | 2, 3, 10–12, 18, 19 |
| FR-8 — pendência e aviso | `TransitionService` | §9.4, §9.5 | 19–22 |
| NFR-1 — rede fora do timer | `sessionStarted` assíncrono | §8.3, §11 | 15, 22 |
| NFR-3 — cache no startup | `getCache`, `CachePort` | §8.2 | 7, 26 |
| NFR-4 — offline | cache + pendência | §8.6, §10 | 10–12, 19 |
| NFR-5 — PAT e conteúdo | `HttpClient`, `SecretPort`, Logs | §5.7, §13 | 27 |
| NFR-6 — sem descrição em disco | `DetailsService` (memória) | §6 | 23, 27 |
| NFR-10 — sem backend | `HttpClient` direto | §5.7 | 1, 7 |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- A versão exata de `html-to-text` será fixada no início da implementação; a API de opções acima é a da v9.
- O smoke `@live` de PATCH precisa de uma organização/projeto de teste e de um work item descartável; é manual e não roda no CI.
- A ordem dos estados retornada pela API é a base para escolher o primeiro `InProgress`; se o processo tiver múltiplos, o log `ado.states.resolved` registra o escolhido. A configuração de um estado preferido fica para uma versão futura.
- O comportamento visual do banner de 401/403 e do aviso de pendência é da fase 3; os códigos e ações (`renew-pat`, `retry`) já estão fixados.
- Proxy corporativo não é suportado na v1; se a rede exigir proxy, será uma decisão de uma versão futura.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0003](../../adr/0003-cliente-desktop-sem-backend.md) | Cliente desktop sem backend | Accepted | Chamada REST direta; sem proxy/backend próprio |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | Gateway no main; renderer só recebe snapshots |
| [0005](../../adr/0005-store-local-em-json-atomico.md) | Store local em JSON versionado | Accepted | Cache e pendência via portas do `LocalStore` |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | PAT via `SecretPort`; sem log/URL/renderer |
| [0007](../../adr/0007-transicao-de-estado-por-categoria.md) | Transição de estado por categoria | Accepted | §8.3, §8.4, §9.2–9.4; uma escrita, sem retry em background |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | User-Agent e dependências puras; sem serviço externo |
