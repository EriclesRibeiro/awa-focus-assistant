# LOW-LEVEL DESIGN (LLD): Persistence (Local Store)

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **LLD irmão:** [Focus & Timer Engine](./focus-timer-engine.md)
> **Baseline compartilhado:** [README](./README.md)

## 1. Escopo e baseline

Este documento cobre o componente **Persistence (Local Store)**: o formato dos arquivos locais, a escrita atômica, o backup, a quarentena, as migrações, a recuperação de leitura, o modo somente leitura, a retenção e a privacidade dos dados em disco.

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| FR-6 | Persiste configuração, foco, sessões e checkpoint; nunca persiste o PAT |
| FR-7 | Persiste o cache de metadados de work items para abertura offline e atualização sob demanda |
| FR-8 | Persiste a transição pendente (no máximo uma) para retry na próxima interação |
| NFR-3 | Carga inicial pequena e previsível; snapshot disponível sem rede |
| NFR-5 | Nenhum segredo no store; schema estrito e testes de privacidade |
| NFR-6 | Cache apenas com metadados; sem descrição ou critério de aceite no disco |
| NFR-7 | Escrita atômica, `.bak`, outbox de sessões e recuperação no último checkpoint |
| NFR-9 | Schema versionado, contratos tipados e testes de crash |

**Critérios de aceite que o design precisa satisfazer:**

1. Um crash em qualquer ponto da escrita nunca produz um JSON truncado legível como válido.
2. Um arquivo principal inválido é recuperado do `.bak`; se ambos falharem, o app inicia vazio com aviso e **sem apagar** os arquivos.
3. Uma sessão encerrada nunca é perdida por inteiro por causa de um crash entre o `state.json` e o `sessions.json`.
4. Falha de escrita coloca o store em somente leitura; o timer continua em memória.
5. Trocar de organização limpa histórico, cache e pendência; trocar de projeto preserva o histórico, limpa o cache e encerra o foco via `clearForScopeChange`.
6. Nenhum arquivo contém PAT, descrição, critério de aceite ou caminho completo de outro usuário.
7. A carga de 10 mil sessões fica dentro de 150 ms p95 em disco local.
8. Uma versão de schema mais nova que a suportada nunca é sobrescrita.
9. O store é escrito exclusivamente pelo main, com instância única confirmada.

**Fora do escopo deste documento:**

- Armazenamento e ciclo de vida do PAT (`secret-store.md`, fase 2).
- Política de refresh, WIQL e resolução de categoria (`azure-devops-gateway.md`, fase 2).
- Semântica do relógio e da sessão (`focus-timer-engine.md`, fase 1).
- Implementação do log rotativo e redação (`logging.md`, fase 2).
- Orquestração da tela de Settings (`ui.md`, fase 3); aqui fica apenas o contrato de `initialize` e `changeProject`.

## 2. Convenções

Além do baseline da [§2 do README](./README.md#2-baseline-compartilhado):

- `src/main/persistence` não importa `electron`; recebe `FileSystemPort`, `Clock` e `Logger` por injeção.
- Todo acesso a disco passa por `FileSystemPort`; testes usam `memfs` ou diretório temporário.
- JSON em UTF-8, sem BOM, indentado com 2 espaços e terminado por `\n`.
- Datas em ISO-8601 UTC com milissegundos; durações em inteiro de milissegundos.
- Schemas Zod em modo `.strict()`: campo desconhecido invalida o documento. Isso é deliberado para impedir que PAT, descrição ou critério de aceite sejam gravados por engano.
- Escritor único. Nenhuma leitura concorrente durante a execução; leitura apenas no startup.
- Falha de disco não lança no caminho do foco; vira `CommitOutcome` com aviso.
- Nenhuma escrita destrutiva: arquivo inválido é movido para quarentena, nunca removido.

## 3. Estrutura de módulos

```text
src/main/persistence/
├── local-store.ts          # fachada, estado em memória, operações por slice
├── atomic-json-file.ts     # leitura validada, escrita atômica, rotação de .bak
├── file-system.ts          # FileSystemPort e adaptador Node
├── schema.ts               # schemas Zod dos três arquivos e das entidades
├── migrations.ts           # registro de migrações por arquivo e versão
├── invariants.ts           # dedupe, ordenação e reparos estruturais
├── write-queue.ts          # serialização e coalescência de escritas
├── paths.ts                # nomes e diretório de quarentena
└── errors.ts               # StoreError e códigos
src/shared/domain/store.ts  # tipos persistidos compartilhados com IPC/Gateway
```

| Módulo | Propósito |
|---|---|
| `local-store.ts` | Implementa `LocalStore`; mantém `StateDoc`, `SessionsDoc` e `CacheDoc` em memória e aplica as operações por slice |
| `atomic-json-file.ts` | Lê, valida, grava com temporário + `fsync` + rename + `.bak` e promove backup |
| `file-system.ts` | Porta de I/O e adaptador `node:fs/promises`; permite injeção de falhas |
| `schema.ts` | Fonte única dos schemas e versões; sem lógica de negócio |
| `migrations.ts` | Migrações sequenciais e explícitas por arquivo |
| `invariants.ts` | Deduplicação, ordenação, limites e reparos que não dependem do timer |
| `write-queue.ts` | Fila FIFO de escritas; coalescência apenas onde é seguro |
| `paths.ts` | `state.json`, `sessions.json`, `cache.json`, `quarantine/` e overrides de teste |
| `errors.ts` | Códigos `STORE_*` e classe de erro |

**Novo versus reutilizado:** todo o módulo é novo. Reutiliza os contratos `Clock`, `Logger` e os tipos de domínio de `src/shared/domain`; não depende de Electron nem de biblioteca nativa.

## 4. Classes e módulos

```mermaid
classDiagram
  class LocalStore {
    -state: StateDoc
    -sessions: SessionsDoc
    -cache: CacheDoc
    -status: StoreStatus
    -queue: WriteQueue
    +load() Promise~StoreLoadResult~
    +commitFocus(change) Promise~CommitOutcome~
    +saveConfig(config) Promise~CommitOutcome~
    +saveCache(data) Promise~CommitOutcome~
    +savePendingTransition(p) Promise~CommitOutcome~
    +saveNotices(n) Promise~CommitOutcome~
    +flushOutbox() Promise~CommitOutcome~
    +initialize(scope, config) Promise~CommitOutcome~
    +changeProject(scope) Promise~CommitOutcome~
    +flush() Promise~void~
    +close() Promise~void~
    +status() StoreStatus
    +onStatusChange(fn) Disposable
  }
  class AtomicJsonFile~T~ {
    -path: string
    -schema: ZodSchema~T~
    -fs: FileSystemPort
    +read() Promise~ReadOutcome~T~~
    +write(value, options) Promise~void~
    +promoteFromBackup() Promise~T~
  }
  class FileSystemPort {
    <<interface>>
    +readFile(path) Promise~Buffer~
    +open(path, flags) Promise~FileHandle~
    +rename(from, to) Promise~void~
    +stat(path) Promise~Stats~
    +mkdir(path, options) Promise~void~
    +unlink(path) Promise~void~
    +readdir(path) Promise~string[]~
  }
  class WriteQueue {
    -tail: Promise~void~
    -closed: boolean
    +run(fn) Promise~T~
    +drain() Promise~void~
    +close() void
  }
  class SchemaRegistry {
    +state: ZodSchema
    +sessions: ZodSchema
    +cache: ZodSchema
    +currentVersion: number
  }
  class Migrator {
    +migrate(file, raw, fromVersion) unknown
  }
  class StoreInvariants {
    +mergeSessions(a, b) SessionRecord[]
    +sortSessions(s) SessionRecord[]
    +capNotices(n) Notice[]
    +capCache(items) CachedWorkItem[]
  }
  LocalStore --> AtomicJsonFile
  LocalStore --> WriteQueue
  LocalStore --> SchemaRegistry
  LocalStore --> Migrator
  LocalStore --> StoreInvariants
  LocalStore --> FileSystemPort
  LocalStore --> Clock
  LocalStore --> Logger
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `LocalStore` | Fachada do store; estado em memória e operações por slice | Repository + Facade | FR-6, FR-7, FR-8, NFR-3, NFR-7 |
| `AtomicJsonFile` | Ler/validar/gravar um arquivo com recuperação | Adapter + Template Method | NFR-7 |
| `FileSystemPort` | Isolar I/O e permitir falha injetada | Port | NFR-9 |
| `WriteQueue` | Serializar escritas e drenar no shutdown | Serializer | NFR-7 |
| `SchemaRegistry` | Fonte única de schema e versão | Registry | NFR-9 |
| `Migrator` | Aplicar migrações explícitas em memória antes de gravar | Strategy | NFR-9 |
| `StoreInvariants` | Dedupe, ordenação e limites | Domain service | NFR-7 |

Não há ORM, banco embutido ou dependência nativa ([ADR-0005](../../adr/0005-store-local-em-json-atomico.md)).

### 4.1 Porta de I/O e tipos de construção

```ts
export interface FileHandle {
  write(buffer: Buffer): Promise<void>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemPort {
  readFile(path: string): Promise<Buffer>;
  open(path: string, flags: 'r' | 'wx'): Promise<FileHandle>;
  rename(from: string, to: string): Promise<void>;
  stat(path: string): Promise<{ size: number }>;
  mkdir(path: string, options: { recursive: true }): Promise<void>;
  unlink(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  exists(path: string): Promise<boolean>;
}

export interface StorePaths {
  dataDir: string;
  state: string;
  sessions: string;
  cache: string;
  quarantineDir: string;
}

export interface LocalStoreDeps {
  fs: FileSystemPort;
  clock: Clock;
  logger: Logger;
  paths: StorePaths;
  appVersion: string;
  /** true somente após app.requestSingleInstanceLock() (fase 3). */
  exclusive: boolean;
  limits?: Partial<StoreLimits>;
}

export interface StoreLimits {
  maxStateBytes: number;
  maxSessionsBytes: number;
  maxCacheBytes: number;
  maxCacheItems: number;
  maxNotices: number;
  maxSessionDurationMs: number;
  maxSessionsWarn: number;
  renameRetries: number;
  renameRetryDelayMs: number;
  writeRetryBaseMs: number;
  writeRetryMaxMs: number;
  shutdownFlushTimeoutMs: number;
}

export type ReadOutcome<T> =
  | { kind: 'ok'; value: T; source: 'main' | 'backup' }
  | { kind: 'missing' }
  | { kind: 'empty' }
  | { kind: 'too-new'; version: number }
  | { kind: 'too-large'; bytes: number };
```

`AtomicJsonFile.read()` devolve `ReadOutcome<T>`; `too-new` e `too-large` não fazem quarentena, enquanto `empty` significa que o arquivo e o `.bak` falharam e foram preservados. O adaptador `NodeFileSystem` implementa `FileSystemPort` sobre `node:fs/promises`; o `FaultyFileSystem` de teste decora a mesma interface.

## 5. Contratos de API

O store não tem API pública de rede; o contrato é interno ao main e o formato dos arquivos. A IPC nunca acessa o store diretamente.

### 5.1 `LocalStore` — contrato interno

```ts
export interface LocalStore {
  /** Lê e valida os três arquivos; não escreve, exceto promoção de backup e migração. */
  load(): Promise<StoreLoadResult>;

  /** Atualiza foco, checkpoint e outbox; grava state.json e sessions.json. */
  commitFocus(change: FocusCommit): Promise<CommitOutcome>;

  /** Configuração é disco-primeiro: só muda em memória após gravar. */
  saveConfig(config: PersistedConfig): Promise<CommitOutcome>;

  /** Cache é memória-primeiro; falha de escrita não bloqueia a UI. */
  saveCache(data: PersistedCacheData): Promise<CommitOutcome>;

  /** No máximo uma pendência; memória-primeiro. */
  savePendingTransition(transition: PendingTransition | null): Promise<CommitOutcome>;

  /** Lista de avisos; memória-primeiro, limite de 20. */
  saveNotices(notices: readonly Notice[]): Promise<CommitOutcome>;

  /** Anexa o outbox ao sessions.json e limpa o outbox do state.json. */
  flushOutbox(): Promise<CommitOutcome>;

  /** Primeira conexão ou troca de organização. */
  initialize(scope: PersistedScope, config: PersistedConfig): Promise<CommitOutcome>;

  /** Troca de projeto na mesma organização; preserva sessões. */
  changeProject(scope: PersistedScope): Promise<CommitOutcome>;

  /** Aguarda a fila de escrita. */
  flush(): Promise<void>;

  /** Aguarda a fila e rejeita escritas futuras. */
  close(): Promise<void>;

  status(): StoreStatus;
  onStatusChange(listener: (status: StoreStatus) => void): Disposable;
}

export interface StoreLoadResult {
  state: PersistedState;
  sessions: readonly SessionRecord[];
  cache: PersistedCacheData;
  status: StoreStatus;
  warnings: readonly StoreWarning[];
}

export interface PersistedState {
  meta: {
    appVersion: string;
    createdAtUtc: string;
    updatedAtUtc: string;
    lastWriter: 'focus' | 'config' | 'transition' | 'notices' | 'recovery' | 'outbox' | 'init';
  };
  scope: PersistedScope | null;
  config: PersistedConfig;
  focus: PersistedFocus | null;
  pendingTransition: PendingTransition | null;
  notices: readonly Notice[];
}

export interface PersistedScope {
  organization: string;
  project: string;
  /** organization.trim().toLowerCase() */
  scopeKey: string;
  /** project.trim().toLowerCase() */
  projectKey: string;
}

export interface PersistedConfig {
  automationEnabled: boolean;
  /** null = usar o default definido em window-shortcut-manager.md (fase 3). */
  globalShortcut: string | null;
}

export interface PersistedCacheData {
  fetchedAtUtc: string | null;
  items: readonly CachedWorkItem[];
}

export interface CachedWorkItem {
  workItemId: number;
  /** Metadado confidencial; nunca é logado. */
  title: string;
  state: string;
  category: 'Proposed' | 'InProgress' | 'Resolved' | 'Completed' | 'Removed' | 'Unknown';
  workItemType: string;
  url: string;
  changedAtUtc: string | null;
}

export interface PendingTransition {
  workItemId: number;
  fromState: string;
  toState: string;
  lastErrorCode: string;
  attempts: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface Notice {
  id: string;
  code: string;
  severity: 'info' | 'warn' | 'error';
  createdAtUtc: string;
  dismissedAtUtc: string | null;
  context?: { workItemId?: number; errorCode?: string };
}
```

`FocusCommit`, `PersistedFocus`, `SessionRecord`, `StoreWarning`, `StoreStatus` e `CommitOutcome` são definidos no [LLD do Focus & Timer Engine](./focus-timer-engine.md) (§4.1 e §4.2) e reexportados por `src/shared/domain`.

`LocalStore` é construído com `{ fs, clock, logger, paths, appVersion, exclusive }`. Se `exclusive` for `false`, o construtor lança `STORE_NOT_EXCLUSIVE` antes de tocar em qualquer arquivo.

### 5.2 `state.json` — documento principal

- **Requisito:** FR-6, FR-8, NFR-3, NFR-7.
- **Auth:** somente main; nunca exposto à IPC.
- **Conteúdo:**

```json
{
  "schemaVersion": 1,
  "meta": {
    "appVersion": "1.0.0",
    "createdAtUtc": "2026-11-20T11:55:00.000Z",
    "updatedAtUtc": "2026-11-20T12:34:56.789Z",
    "lastWriter": "focus"
  },
  "scope": {
    "organization": "contoso",
    "project": "Portal",
    "scopeKey": "contoso",
    "projectKey": "portal"
  },
  "config": {
    "automationEnabled": true,
    "globalShortcut": null
  },
  "focus": {
    "workItemId": 1234,
    "pinnedAtUtc": "2026-11-20T12:00:00.000Z",
    "activeSession": {
      "id": "0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10",
      "workItemId": 1234,
      "startedAtUtc": "2026-11-20T12:00:00.000Z"
    },
    "checkpoint": {
      "sessionId": "0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10",
      "workItemId": 1234,
      "atUtc": "2026-11-20T12:34:30.000Z",
      "elapsedMs": 2070000,
      "suspended": false
    }
  },
  "pendingTransition": null,
  "notices": [],
  "pendingSessions": []
}
```

- **Semântica:** `pendingSessions` é o outbox de sessões encerradas ainda não anexadas ao `sessions.json`. Em regime normal está vazio. `scope` é `null` na primeira execução. `focus` pode ser `null` antes da primeira conexão. `config.globalShortcut` `null` significa “usar o default da fase 3”.
- **Tamanho máximo:** 5 MiB. Acima disso, `STORE_FILE_TOO_LARGE` e somente leitura.
- **Escrita:** a cada checkpoint (30 s), troca, suspensão, retomada, encerramento, mudança de configuração, pendência, avisos, outbox e reset. É o arquivo mais quente; por isso não contém sessões históricas nem cache.
- **Idempotência:** gravar o mesmo documento duas vezes é seguro; `meta.updatedAtUtc` muda, mas o conteúdo de negócio é o mesmo.
- **Versionamento:** `schemaVersion` inteiro. Versão maior que a suportada → somente leitura; versão menor → migração em memória e gravação.

### 5.3 `sessions.json` — histórico imutável

- **Requisito:** FR-4, FR-6, NFR-7 (via Focus).
- **Auth:** somente main.
- **Conteúdo:**

```json
{
  "schemaVersion": 1,
  "scopeKey": "contoso",
  "sessions": [
    {
      "id": "9a1b7c3d-2e4f-4a6b-8c0d-1e2f3a4b5c6d",
      "workItemId": 1234,
      "startedAtUtc": "2026-11-20T10:00:00.000Z",
      "endedAtUtc": "2026-11-20T10:30:00.000Z",
      "durationMs": 1800000,
      "endReason": "switch"
    }
  ]
}
```

- **Semântica:** registros imutáveis, ordenados por `startedAtUtc` e depois por `id`. O arquivo é a fonte de verdade do tempo acumulado. `scopeKey` identifica a organização; IDs de work item não são globais entre organizações.
- **Tamanho máximo:** 64 MiB. A 10 mil sessões, aproximadamente 1,8 MB.
- **Escrita:** apenas quando uma sessão termina (troca, encerramento, recuperação de crash). Não é tocado pelo checkpoint de 30 s.
- **Idempotência:** deduplicação por `id`; uma sessão já presente não é anexada de novo.
- **Retenção:** indefinida na v1. Aviso em 10 mil sessões (limiar da ADR-0005); sem expurgo automático.
- **Versionamento:** independente do `state.json`; migrações próprias.

### 5.4 `cache.json` — metadados de work items

- **Requisito:** FR-7, NFR-3, NFR-6.
- **Auth:** somente main.
- **Conteúdo:**

```json
{
  "schemaVersion": 1,
  "scopeKey": "contoso",
  "projectKey": "portal",
  "fetchedAtUtc": "2026-11-20T12:30:00.000Z",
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
}
```

- **Semântica:** apenas metadados; **não** contém descrição, critérios de aceite, comentários, anexos ou histórico. `category` é a categoria de processo (`Proposed`, `InProgress`, `Resolved`, `Completed`, `Removed`, `Unknown`). `url` é `https` e host permitido; é gravada para o link “abrir no Azure DevOps”.
- **Tamanho máximo:** 8 MiB; máximo de 5000 itens. Acima do limite de itens, mantém os 5000 com `changedAtUtc` mais recente e registra aviso.
- **Escrita:** a cada atualização bem-sucedida da lista; não é tocado pelo checkpoint.
- **Retenção:** substituído na próxima atualização; após 24 h é marcado como `stale` na leitura e continua visível offline com aviso. É limpo na troca de projeto ou organização.
  O limiar de 24 h é de **frescor**, não de expurgo: o cache antigo continua disponível para operação offline (NFR-4) e é exibido com aviso de indisponibilidade, coerente com o fluxo 5.2 do HLD.
- **Idempotência:** substituição integral; a última atualização vence.
- **Versionamento:** independente; pode ser descartado e reconstruído sem perda de tempo ou configuração.

### 5.5 Códigos de erro

| Código | Significado | Retry? |
|---|---|---|
| `STORE_NOT_EXCLUSIVE` | Instância única não confirmada | Não |
| `STORE_INVALID_SCHEMA` | Arquivo não passou no schema | Recupera do `.bak` |
| `STORE_FILE_TOO_LARGE` | Arquivo acima do limite de leitura/escrita | Não; somente leitura |
| `STORE_SCHEMA_TOO_NEW` | `schemaVersion` maior que a suportada | Não; somente leitura |
| `STORE_QUARANTINE_FAILED` | Não foi possível mover o arquivo inválido | Não; somente leitura |
| `STORE_WRITE_FAILED` | Falha de escrita (EACCES, ENOSPC, EIO, rename) | Sim, com backoff local |
| `STORE_READ_ONLY` | Store em somente leitura; escrita rejeitada | Sim, quando o backoff vencer |
| `STORE_SESSIONS_APPEND_FAILED` | Outbox gravado, mas `sessions.json` falhou | Sim, no próximo commit |
| `STORE_OUTBOX_CLEAR_FAILED` | Sessões gravadas, mas o outbox não foi limpo | Sim, no próximo commit (dedupe) |
| `STORE_NO_SCOPE` | Operação de cache sem escopo configurado | Não |
| `STORE_CLOSED` | Store fechado | Não |
| `STORE_INVALID_ARGUMENT` | Entrada inválida em uma operação | Não |

### 5.6 Semântica de cada operação

| Operação | Arquivos | Ordem | Em falha |
|---|---|---|---|
| `commitFocus` | `state.json`, `sessions.json` | memória → state com outbox → sessions → state sem outbox | `persisted=false`; outbox permanece; foco/timer continuam em memória |
| `saveConfig` | `state.json` | clone → disco → memória | Retorna erro; configuração em memória **não** muda |
| `saveCache` | `cache.json` | memória → disco | Mantém o cache novo em memória e emite aviso |
| `savePendingTransition` | `state.json` | memória → disco | Mantém a pendência em memória e emite aviso |
| `saveNotices` | `state.json` | memória → disco | Mantém os avisos em memória e emite aviso |
| `flushOutbox` | `sessions.json`, `state.json` | sessions → state | Mantém o outbox para a próxima tentativa |
| `initialize` | os três | state → sessions (se limpar) → cache | Escopo novo prevalece; na mesma organização preserva sessões/outbox; em outra, quarentena dos três arquivos antes de gravar |
| `changeProject` | `state.json`, `cache.json` | state → cache | Projeto novo prevalece; foco e `pendingTransition` limpos; outbox e sessões preservados; cache antigo é ignorado/quarentenado na próxima carga |
| `flush` | — | aguarda a fila | Não escreve nada novo |
| `close` | — | aguarda a fila e fecha | Escritas seguintes recebem `STORE_CLOSED` |

**`CommitOutcome.stateWritten`:** indica que o documento crítico da operação foi gravado, independentemente de etapas secundárias. Em `commitFocus`, `saveConfig`, `savePendingTransition`, `saveNotices`, `initialize` e `changeProject`, é o `state.json`; em `saveCache`, é o `cache.json`; em `flushOutbox`, é o `sessions.json`. Em `commitFocus`, `stateWritten=true` com `persisted=false` significa que o `state.json` (com o outbox) está durável e apenas o append de sessões ficou pendente. O `FocusEngine` usa essa distinção em `clearForScopeChange` para decidir entre prosseguir e restaurar o foco.

**Regra de escopo em `initialize`:** as sessões existentes são preservadas **somente** se `sessions.scopeKey === scope.scopeKey` (mesma organização). Caso contrário, `initialize` move os três arquivos antigos para `quarantine/` antes de gravar os novos; isso preserva inclusive o outbox que ainda estava no `state.json`. Se a quarentena falhar, `initialize` não grava nada e retorna `persisted=false` com `STORE_QUARANTINE_FAILED`. Isso permite reconectar à mesma organização após uma recuperação sem perder histórico, e limpa corretamente na troca de organização. Na mesma organização, o outbox é preservado e será anexado ao `sessions.json`; na troca de organização, o outbox antigo fica preservado no `state.json` em quarentena.

**Regra de configuração:** `saveConfig` é disco-primeiro. A UI só deve confirmar “salvo” após `persisted=true`. As demais operações são memória-primeiro porque o timer e a lista não podem esperar o disco.

### 5.7 Autorização, idempotência, paginação, rate limit e versionamento

| Dimensão | Decisão |
|---|---|
| Autorização | Apenas o processo main. Nenhum canal IPC expõe leitura ou escrita direta do store. A IPC da fase 2 chama casos de uso, não `LocalStore` |
| Idempotência | Sessões por `id`; `initialize` e `changeProject` idempotentes para o mesmo escopo; `saveConfig`/`saveCache`/`saveNotices` são last-write-wins |
| Duplicidade | Dedupe de sessões na união `sessions.json` + outbox; dedupe de IDs de work item no cache |
| Falha parcial | Outbox de sessões; gravação sequencial de arquivos; escopo como discriminador na carga |
| Paginação | Não se aplica: leitura única no startup; cache limitado a 5000 itens; histórico é carregado inteiro |
| Rate limit | Não se aplica ao store; o checkpoint de 30 s e a coalescência da fila limitam a frequência |
| Versionamento | `schemaVersion` por arquivo; migrações explícitas; versão futura → somente leitura |
| Segredos | Nenhum campo de segredo no schema; PAT nunca é passado ao `LocalStore` |

## 6. Modelo de dados

```mermaid
erDiagram
  STATE_DOC ||--o| SCOPE : "tem"
  STATE_DOC ||--|| CONFIG : "tem"
  STATE_DOC ||--o| FOCUS : "tem"
  STATE_DOC ||--o| PENDING_TRANSITION : "tem"
  STATE_DOC ||--o{ NOTICE : "tem"
  STATE_DOC ||--o{ OUTBOX_SESSION : "enfileira"
  FOCUS ||--o| ACTIVE_SESSION : "tem"
  FOCUS ||--o| CHECKPOINT : "tem"
  SESSIONS_DOC ||--o{ SESSION : "contém"
  CACHE_DOC ||--o{ CACHED_ITEM : "contém"
  SESSION }o--|| WORK_ITEM : "referencia"
  CACHED_ITEM }o--|| WORK_ITEM : "representa"

  STATE_DOC {
    int schemaVersion
    string appVersion
    string updatedAtUtc
    string lastWriter
  }
  SCOPE {
    string organization
    string project
    string scopeKey
    string projectKey
  }
  CONFIG {
    boolean automationEnabled
    string globalShortcut
  }
  FOCUS {
    int workItemId
    string pinnedAtUtc
  }
  ACTIVE_SESSION {
    string id
    int workItemId
    string startedAtUtc
  }
  CHECKPOINT {
    string sessionId
    int elapsedMs
    boolean suspended
  }
  PENDING_TRANSITION {
    int workItemId
    string fromState
    string toState
    string lastErrorCode
    int attempts
  }
  NOTICE {
    string id
    string code
    string severity
  }
  OUTBOX_SESSION {
    string id
    int workItemId
    int durationMs
  }
  SESSION {
    string id
    int workItemId
    string startedAtUtc
    string endedAtUtc
    int durationMs
    string endReason
  }
  CACHED_ITEM {
    int workItemId
    string title
    string state
    string category
    string workItemType
    string url
  }
  WORK_ITEM {
    int workItemId
  }
```

### 6.1 Arquivos e criticidade

| Arquivo | Conteúdo | Frequência de escrita | Tamanho típico | Crítico? | Perda aceitável? |
|---|---|---|---|---|---|
| `state.json` | Escopo, config, foco, checkpoint, pendência, avisos, outbox | 30 s + eventos | 2–5 KB | Sim (config/foco) | Config reentrável; foco recomponível; tempo coberto pelo checkpoint |
| `sessions.json` | Histórico imutável de sessões | Por troca/encerramento | 1,8 MB a 10 mil sessões | Sim (tempo) | Não; `.bak` e outbox eliminam a perda na janela de crash entre arquivos. Em corrupção do arquivo principal já commitado, o `.bak` pode perder a última sessão (uma versão atrás); desastre de disco perde o histórico |
| `cache.json` | Metadados de work items | Por refresh | 100–400 KB | Não | Sim; é reconstruível pela rede |

### 6.2 Campos e restrições

| Entidade | Campo | Tipo | Obrigatório | Restrição |
|---|---|---|---|---|
| `PersistedState` | `meta.appVersion` | string | Sim | Semver, 1–32 chars |
| | `meta.createdAtUtc` | ISO UTC | Sim | Imutável após a criação |
| | `meta.updatedAtUtc` | ISO UTC | Sim | Atualizado a cada escrita bem-sucedida |
| | `meta.lastWriter` | enum | Sim | `focus`, `config`, `transition`, `notices`, `recovery`, `outbox`, `init` |
| | `scope` | objeto \| null | Sim | `null` na primeira execução |
| `PersistedScope` | `organization` | string | Sim | 1–128 chars; sem normalização destrutiva |
| | `project` | string | Sim | 1–256 chars |
| | `scopeKey` | string | Sim | `organization.trim().toLowerCase()` |
| | `projectKey` | string | Sim | `project.trim().toLowerCase()` |
| `PersistedConfig` | `automationEnabled` | boolean | Sim | Default `true` |
| | `globalShortcut` | string \| null | Sim | 1–64 chars quando presente; `null` usa default da fase 3 |
| `PersistedFocus` | `workItemId` | int | Sim | Inteiro positivo seguro |
| | `pinnedAtUtc` | ISO UTC | Sim | Preservado no restore; atualizado ao fixar outra task |
| | `activeSession` | objeto \| null | Sim | Uma no máximo |
| | `checkpoint` | objeto \| null | Sim | Uma no máximo |
| `ActiveSessionRef` | `id` | UUID | Sim | Único |
| | `workItemId` | int | Sim | Igual ao foco em operação normal |
| | `startedAtUtc` | ISO UTC | Sim | Instante em que a sessão começou |
| `FocusCheckpoint` | `sessionId` | UUID | Sim | Igual ao `activeSession.id` |
| | `workItemId` | int | Sim | Igual ao `activeSession.workItemId` |
| | `atUtc` | ISO UTC | Sim | Instante do checkpoint |
| | `elapsedMs` | int | Sim | ≥ 0; ≤ 365 dias |
| | `suspended` | boolean | Sim | `true` quando grava durante suspensão |
| `SessionRecord` | `id` | UUID | Sim | Único |
| | `workItemId` | int | Sim | Positivo seguro |
| | `startedAtUtc` | ISO UTC | Sim | Ordenação primária |
| | `endedAtUtc` | ISO UTC | Sim | Pode ser menor que `startedAtUtc` se o relógio de parede recuou; logar, não descartar |
| | `durationMs` | int | Sim | ≥ 0; ≤ 365 dias; autoridade é o monotônico |
| | `endReason` | enum | Sim | `switch`, `app-exit`, `crash-recovery`, `scope-change` |
| `PendingTransition` | `workItemId` | int | Sim | Positivo seguro |
| | `fromState` | string | Sim | 1–64 chars |
| | `toState` | string | Sim | 1–64 chars |
| | `lastErrorCode` | string | Sim | 1–64 chars |
| | `attempts` | int | Sim | ≥ 1 |
| | `createdAtUtc` | ISO UTC | Sim | — |
| | `updatedAtUtc` | ISO UTC | Sim | — |
| `Notice` | `id` | UUID | Sim | Único |
| | `code` | string | Sim | 1–64 chars |
| | `severity` | enum | Sim | `info`, `warn`, `error` |
| | `createdAtUtc` | ISO UTC | Sim | — |
| | `dismissedAtUtc` | ISO UTC \| null | Sim | `null` enquanto ativo |
| | `context` | objeto \| null | Não | Apenas `workItemId` e `errorCode`; nunca título |
| `CachedWorkItem` | `workItemId` | int | Sim | Único no array |
| | `title` | string | Sim | 1–512 chars; metadado confidencial, nunca logado |
| | `state` | string | Sim | 1–64 chars |
| | `category` | enum | Sim | `Proposed`, `InProgress`, `Resolved`, `Completed`, `Removed`, `Unknown` |
| | `workItemType` | string | Sim | 1–64 chars |
| | `url` | string | Sim | HTTPS; host `dev.azure.com` ou `*.visualstudio.com`; ≤ 2048 chars |
| | `changedAtUtc` | ISO UTC \| null | Sim | Usado para truncar o cache |

`schemaVersion` e `pendingSessions` pertencem ao arquivo `state.json`, não ao tipo `PersistedState`: o `LocalStore` remove o outbox antes de devolver o estado ao chamador. O outbox tem o mesmo shape de `SessionRecord` e é sempre deduplicado por `id`.

### 6.3 Índices e consultas

Não há índice persistido. O volume e o padrão de acesso não justificam:

| Consulta | Estrutura | Complexidade |
|---|---|---|
| Deduplicar sessões por `id` | `Map<sessionId, SessionRecord>` no merge | O(n) |
| Somar por work item | `FocusTotals` no Focus | O(n) na carga, O(1) por consulta |
| Localizar item no cache | `Map<workItemId, CachedWorkItem>` no Gateway (fase 2) | O(1) |
| Ordenar histórico | `sort` por `startedAtUtc`, `id` | O(n log n) por escrita de sessões |

**Justificativa:** a leitura é única no startup e o histórico é reescrito apenas quando uma sessão termina. Um índice em disco adicionaria consistência a manter sem melhorar nenhuma consulta da v1.

**Partição:** um store por instalação/usuário do Windows, sem shard. O escopo lógico é a organização (`scopeKey`, usado em `state`, `sessions` e `cache`) e o projeto (`projectKey`, usado em `state` e `cache`). Não há múltiplas organizações simultâneas na v1; a troca de organização limpa o store.

### 6.4 Retenção e crescimento

| Dado | Retenção | Limite | Ação ao atingir |
|---|---|---|---|
| Sessões | Indefinida na v1 | Aviso em 10 mil | `store.sessions.growth` warn; reavaliar JSONL/SQLite ([ADR-0005](../../adr/0005-store-local-em-json-atomico.md)) |
| Cache | Até a próxima atualização; stale após 24 h | 5000 itens / 8 MiB | Trunca pelos mais recentes e avisa |
| Avisos | Até serem dispensados | 20 | Mantém os mais recentes e avisa |
| Outbox | Até o flush | 5 MiB no state | Se exceder, somente leitura e aviso |
| Quarentena | Indefinida; evidência para diagnóstico | Sem limite automático | Usuário pode limpar manualmente; nunca é apagada pelo app |

**Privacidade:** títulos são metadados confidenciais e ficam apenas no `cache.json`; descrição e critérios nunca são gravados. Logs não registram título. O cache é limpo na troca de escopo e pode ser descartado sem perda de tempo.

### 6.5 Migração e backfill

- Cada arquivo tem `schemaVersion` independente e um registro de migrações `MIGRATIONS[file][fromVersion]`.
- A migração é aplicada em memória sobre o JSON bruto; o resultado é validado pelo schema atual antes de qualquer escrita.
- Se a migração falhar, o arquivo é tratado como inválido: tenta o `.bak`, depois quarentena e estado vazio com aviso.
- A gravação pós-migração usa a rotação normal; o `.bak` fica com a versão anterior, servindo de rollback manual.
- Não há backfill na v1. Uma migração futura que derive campo de sessões deve ser idempotente e executar em memória.
- `schemaVersion` maior que a atual **não** é migrado para baixo: o store entra em somente leitura e o app avisa para atualizar.

**Exemplo de tabela de migrações (v1, vazia):**

| Arquivo | De | Para | Função | Backfill |
|---|---|---|---|---|
| `state.json` | 1 | 1 | — | Nenhum |
| `sessions.json` | 1 | 1 | — | Nenhum |
| `cache.json` | 1 | 1 | — | Nenhum |

### 6.6 Integridade

| Invariante | Violação | Ação |
|---|---|---|
| Schema estrito | Campo desconhecido, tipo errado ou JSON truncado | Arquivo inválido → `.bak` → quarentena → vazio com aviso |
| `scopeKey` derivado | `scopeKey != organization.trim().toLowerCase()` | Recalcula em memória, avisa e grava no próximo write |
| Escopo consistente | `sessions.scopeKey != state.scope.scopeKey` | Quarentena do `sessions.json`; inicia histórico vazio com aviso |
| Escopo do cache | `cache.scopeKey/projectKey` divergente | Quarentena do `cache.json`; cache vazio; refresh sob demanda |
| IDs de sessão únicos | Duplicata entre arquivo e outbox | Mantém a primeira ocorrência (arquivo tem precedência), avisa |
| Duração de sessão | Negativa, não inteira ou > 365 dias | Descarta a sessão, conta como inválida; > 10% inválidas → usa `.bak` |
| Ordem do histórico | Fora de ordem | Ordena por `startedAtUtc`, `id` antes de gravar |
| Um foco ativo | `focus.activeSession` e `focus.checkpoint` incoerentes | Reparo semântico no Focus (§6 do LLD irmão) |
| Uma pendência | Mais de uma | Schema só permite um objeto; lista é inválida |
| Limite de avisos | > 20 | Mantém os 20 mais recentes; avisa |
| Limite de cache | > 5000 itens | Mantém os 5000 mais recentes por `changedAtUtc`; avisa |
| Tamanho de arquivo | Acima do limite | `state`/`sessions` → somente leitura; `cache` → quarentena e vazio |
| Sem segredos | Campo `pat`, `authorization`, `description` ou `acceptance` | Schema estrito rejeita; teste de privacidade falha no CI |

## 7. Máquinas de estado

### 7.1 Modo do store

```mermaid
stateDiagram-v2
  [*] --> Loading
  Loading --> ReadWrite: main ou .bak válido
  Loading --> ReadWrite: ambos inválidos e quarentena ok
  Loading --> ReadOnly: schema futuro, quarentena falhou ou EACCES
  ReadWrite --> ReadOnly: falha de escrita
  ReadOnly --> ReadWrite: escrita bem-sucedida após backoff
  ReadWrite --> Closing: close()
  ReadOnly --> Closing: close()
  Closing --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Loading` | arquivo válido | `ReadWrite` | Não | Carrega normalmente |
| `Loading` | arquivo inválido + `.bak` válido | `ReadWrite` | Não | Promove o backup e avisa |
| `Loading` | ambos inválidos | `ReadWrite` (vazio) | Não | Quarentena + aviso explícito |
| `Loading` | versão futura | `ReadOnly` | Não | Não escreve; avisa para atualizar |
| `Loading` | quarentena falha | `ReadOnly` | Não | Preserva os arquivos; não escreve |
| `ReadWrite` | falha de escrita | `ReadOnly` | Não | Timer continua em memória |
| `ReadOnly` | backoff vencido + escrita ok | `ReadWrite` | Não | Limpa aviso; flush do outbox |
| `ReadOnly` | escrita antes do backoff | `ReadOnly` | Sim | `STORE_READ_ONLY` imediato |
| `Closing` | qualquer escrita | — | Sim | `STORE_CLOSED` |

### 7.2 Ciclo de um arquivo

```mermaid
stateDiagram-v2
  [*] --> Absent
  Absent --> Valid: primeira escrita
  Valid --> Invalid: falha de schema na carga
  Invalid --> Quarantined: move para quarantine/
  Invalid --> ReadOnly: quarentena falha
  Quarantined --> Valid: promove .bak ou inicia vazio
  Valid --> Valid: escrita atômica (rotação .bak)
```

### 7.3 Commit com outbox

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> StateWritten: grava state com outbox
  StateWritten --> SessionsWritten: anexa sessões
  SessionsWritten --> Cleared: grava state sem outbox
  Cleared --> [*]
  StateWritten --> StateWritten: falha no append; retry no próximo commit
  SessionsWritten --> SessionsWritten: falha ao limpar; dedupe na carga
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Idle` | `commitFocus` | `StateWritten` | Não | Atualiza memória e grava state |
| `StateWritten` | append ok | `SessionsWritten` | Não | Anexa ao histórico |
| `StateWritten` | append falha | `StateWritten` | Não | Retorna `persisted=false`; outbox permanece |
| `SessionsWritten` | clear ok | `Cleared` | Não | Retorna `persisted=true` |
| `SessionsWritten` | clear falha | `SessionsWritten` | Não | Retorna `persisted=true` com aviso; dedupe na carga |
| `Cleared` | novo commit | `Idle` | Não | — |

## 8. Fluxos detalhados

### 8.1 Carga

```mermaid
sequenceDiagram
  participant B as Bootstrap
  participant L as LocalStore
  participant A as AtomicJsonFile
  B->>L: load()
  L->>A: read state.json
  alt válido
    A-->>L: StateDoc
  else inválido
    A->>A: quarentena do main
    A->>A: lê e valida .bak
    alt .bak válido
      A->>A: promove .bak para main
      A-->>L: StateDoc (source=backup)
    else .bak inválido
      A->>A: quarentena do .bak (se existir)
      A-->>L: estado vazio + warning
    end
  end
  L->>A: read sessions.json (+ .bak)
  L->>A: read cache.json (+ .bak)
  L->>L: valida escopos, dedupe, ordena e aplica limites
  L->>L: define status (read-write/read-only)
  L-->>B: state + sessions + cache + warnings + status
```

- Os três arquivos são carregados de forma independente. A falha do cache não impede o uso do foco; a falha do `state` não impede a leitura do histórico, mas o app inicia sem configuração.
- O load pode escrever apenas em dois casos: promoção de um `.bak` válido e migração de schema. Nenhuma escrita é feita se o store estiver em somente leitura.
- Arquivos `.tmp` órfãos com o padrão dos três arquivos são removidos no startup (não são dados do usuário).
- A ordem de leitura é `state`, `sessions`, `cache`; o `state.scope` é a autoridade para validar os outros dois.

### 8.2 Commit de foco

```mermaid
sequenceDiagram
  participant E as FocusEngine
  participant L as LocalStore
  participant S as state.json
  participant H as sessions.json
  E->>L: commitFocus({focus, appendSessions, reason})
  L->>L: aplica foco e merge no outbox em memória
  L->>S: write(state + pendingSessions)
  alt falha
    S-->>L: erro
    L->>L: marca read-only, agenda backoff
    L-->>E: {persisted:false, warning}
  else ok
    L->>H: write(sessions mescladas)
    alt falha
      H-->>L: erro
      L->>L: outbox permanece no state
      L-->>E: {persisted:false, warning}
    else ok
      L->>S: write(state sem pendingSessions)
      L-->>E: {persisted:true}
    end
  end
```

O passo 1 é o que garante a durabilidade da sessão encerrada. Mesmo que o passo 2 falhe, o registro está no `state.json` e será anexado no próximo commit ou no `flushOutbox` do próximo startup.

**`stateWritten`:** no caminho de falha do passo 1, `stateWritten=false` (nada foi gravado); no caminho de falha do passo 2, `stateWritten=true` e `persisted=false` (o outbox está durável, o append ficou pendente). O `FocusEngine` usa essa distinção em `clearForScopeChange`.

### 8.3 Flush do outbox no startup

```mermaid
sequenceDiagram
  participant B as Bootstrap
  participant L as LocalStore
  participant H as sessions.json
  B->>L: load()
  L-->>B: state + sessions (união com outbox)
  Note over B: publica o primeiro snapshot
  B->>L: flushOutbox() (assíncrono)
  L->>H: write(sessions + outbox)
  alt ok
    L->>L: write(state sem outbox)
  else falha
    Note over L: outbox permanece; próxima escrita tenta de novo
  end
```

O flush é assíncrono para não atrasar NFR-3. Mesmo que falhe, a união em memória já contém os registros; não há perda.

### 8.4 Falha de escrita e recuperação

```mermaid
sequenceDiagram
  participant L as LocalStore
  participant F as FileSystemPort
  L->>F: write(tmp) / rename
  alt erro
    F-->>L: EACCES/ENOSPC/EIO/EPERM
    L->>L: mode=read-only; retryAt=now+30s; attempt++
    L->>L: emite onStatusChange
    L-->>L: operações seguintes devolvem persisted=false
  else após backoff
    L->>F: nova tentativa
    alt ok
      F-->>L: ok
      L->>L: mode=read-write; limpa erro
    else falha
      L->>L: backoff dobra (máx. 5 min)
    end
  end
```

O retry é local e não é o “retry em background” proibido pela [ADR-0007](../../adr/0007-transicao-de-estado-por-categoria.md), que se refere a escritas no Azure DevOps. O checkpoint de 30 s do Focus dispara tentativas naturais no ritmo do backoff.

### 8.5 Migração

```mermaid
sequenceDiagram
  participant L as LocalStore
  participant A as AtomicJsonFile
  L->>A: lê JSON bruto
  L->>L: inspeciona schemaVersion
  alt versão < atual
    L->>L: aplica migrações em memória
    L->>L: valida com schema atual
    alt válido
      L->>A: write (rotação .bak)
      A-->>L: ok
    else inválido
      L->>L: trata como arquivo inválido (bak/quarentena)
    end
  else versão > atual
    L-->>L: read-only + STORE_SCHEMA_TOO_NEW
  else versão igual
    L->>L: valida normalmente
  end
```

### 8.6 Troca de escopo

**Troca de organização (com confirmação):**

```mermaid
sequenceDiagram
  participant O as Orquestração (fase 3)
  participant F as FocusEngine
  participant S as SecretStore
  participant L as LocalStore
  O->>O: verifica store.status().mode == read-write
  O->>F: clearForScopeChange()
  alt cleared=true
    F-->>O: sessão encerrada; state.json durável
    O->>S: remove PAT da organização antiga
    O->>L: initialize(novoEscopo, config)
    L->>L: quarentena dos três arquivos antigos (scopeKey diferente)
    L->>L: state novo (foco/cache/pendência vazios)
    L->>L: sessions vazias (scopeKey diferente)
    L->>L: cache vazio
  else cleared=false
    F-->>O: foco restaurado; nada foi gravado
    O->>O: aborta a troca e mostra erro
  end
```

**Troca de projeto (mesma organização):**

```mermaid
sequenceDiagram
  participant O as Orquestração (fase 3)
  participant F as FocusEngine
  participant L as LocalStore
  O->>O: verifica store.status().mode == read-write
  O->>F: clearForScopeChange()
  alt cleared=true
    F-->>O: sessão encerrada; state.json durável
    O->>L: changeProject(novoProjeto)
    L->>L: state com projectKey novo; foco e pendingTransition limpos
    L->>L: cache vazio; sessions e outbox preservados
  else cleared=false
    F-->>O: foco restaurado; nada foi gravado
    O->>O: aborta a troca e mostra erro
  end
```

**Ordem obrigatória:** o foco é encerrado antes de o escopo ser trocado, e a troca só prossegue com `cleared=true`. Se `stateWritten=true` mas o append de sessões falhou (`persisted=false`), o registro está no outbox durável e a troca pode prosseguir. Se `stateWritten=false`, o motor restaura o foco e a orquestração aborta; nada foi perdido. Se o foco não for encerrado antes, o motor pode regravar o foco antigo depois da troca.

**Quarentena na troca de organização:** `initialize` só preserva `sessions.json` se o `scopeKey` for o mesmo. Se for diferente, move os três arquivos antigos (`state.json`, `sessions.json`, `cache.json`) para `quarantine/` antes de gravar os novos. Se a quarentena falhar, `initialize` retorna `persisted=false` e não sobrescreve o histórico (`STORE_QUARANTINE_FAILED`).

### 8.7 Encerramento

```mermaid
sequenceDiagram
  participant B as Bootstrap
  participant E as FocusEngine
  participant L as LocalStore
  E->>L: commitFocus({reason=shutdown})
  alt ok
    L-->>E: persisted=true
  else falha
    L-->>E: persisted=false; checkpoint/outbox anteriores permanecem
  end
  E-->>B: ShutdownResult
  B->>L: close()
  L->>L: drena write queue; marca closed
  B->>B: aguarda close() por até 2 s
  alt timeout
    Note over B: encerra o processo; último checkpoint limita a perda a 30 s
  end
```

## 9. Algoritmos

### 9.1 Escrita atômica

```text
writeJson(path, value, { rotate = true }):
  mkdir(dirname(path), recursive)
  bytes = utf8(JSON.stringify(value, null, 2) + "\n")
  se bytes.length > MAX_BYTES[path]: throw STORE_FILE_TOO_LARGE
  tmp = path + "." + pid + "." + uuid() + ".tmp"
  fh = open(tmp, "wx")
  try:
    write(fh, bytes)
    fsync(fh)          # EINVAL/ENOTSUP: warn uma vez e continua
  finally:
    close(fh)
  se rotate e exists(path):
    renameWithRetry(path, path + ".bak")
  renameWithRetry(tmp, path)
  fsyncDirBestEffort(dirname(path))
  em caso de erro:
    unlink(tmp) best effort
    se path ausente e bak existe: rename(bak, path) best effort
    throw STORE_WRITE_FAILED
```

**Pontos de crash e recuperação:**

| Ponto | Estado em disco | Recuperação |
|---|---|---|
| Antes de o tmp ser escrito | main + bak anteriores | Usa o main |
| Depois do tmp, antes da rotação | main + bak anteriores + tmp órfão | Usa o main; tmp é removido no próximo startup |
| Depois de `main → bak`, antes de `tmp → main` | main ausente, bak válido | Usa o bak e promove para main |
| Depois de `tmp → main` | main novo, bak anterior | Usa o main |
| Falha no `fsync` | tmp pode não estar durável | Trata como falha de escrita; não promove o tmp |

**`renameWithRetry`:** até 3 tentativas com 50 ms de intervalo para `EPERM`, `EBUSY` e `EACCES`, comuns no Windows por antivírus/indexador. Outros erros falham imediatamente.

**`fsync` de diretório:** não suportado no Windows; a chamada é ignorada. Em POSIX (CI de desenvolvimento), é best-effort.

**Complexidade:** O(n) no tamanho do JSON, dominado por serialização e I/O. Espaço O(n) para o buffer.

### 9.2 Leitura e recuperação

```text
loadDoc(path, schema):
  se !exists(path):
    se exists(path + ".bak"): return promoteBackup(path, schema)
    return { kind: "missing" }
  stat = stat(path)
  se stat.size > MAX_BYTES[path]: return { kind: "too-large" }
  raw = readFile(path)
  try:
    json = JSON.parse(raw)
    se json.schemaVersion > CURRENT: return { kind: "too-new", version }
    se json.schemaVersion < CURRENT: json = migrate(json)
    doc = schema.parse(json)
    return { kind: "ok", doc, source: "main" }
  catch:
    quarantine(path)              # falha aqui → STORE_QUARANTINE_FAILED
    se exists(path + ".bak"):
      try:
        bak = readAndValidate(path + ".bak")
        promoteBackup(path, bak)  # grava sem rotacionar; preserva o .bak bom
        return { kind: "ok", doc: bak, source: "backup" }
      catch:
        quarantine(path + ".bak")
    return { kind: "empty", source: "empty" }
```

- `too-new` não faz quarentena: o arquivo pode ser válido para uma versão mais nova do app. O store inteiro entra em somente leitura.
- `too-large` em `state`/`sessions` também não faz quarentena: o arquivo pode ser válido, apenas acima do suporte. Somente leitura.
- A promoção do backup grava os bytes validados no caminho principal **sem** rotacionar, para não substituir o `.bak` bom por um main corrompido.
- A quarentena usa `quarantine/<nome>-<timestamp>.json`; se o destino existir, acrescenta um contador. Nunca sobrescreve.
- Se a quarentena falhar, o store entra em somente leitura e os arquivos permanecem no lugar.

**Complexidade:** O(n) no tamanho do arquivo; O(n log n) para ordenar sessões.

### 9.3 Outbox de sessões

```text
commitFocus(change):
  doc.focus = change.focus
  doc.pendingSessions = mergeById(doc.pendingSessions, change.appendSessions)
  doc.pendingSessions = sortByStartedAt(doc.pendingSessions)
  writeState(doc)                    # passo 1
  se doc.pendingSessions não vazio:
    merged = mergeById(sessions.sessions, doc.pendingSessions)
    merged = sortByStartedAt(merged)
    writeSessions(merged)            # passo 2
    sessions.sessions = merged
    doc.pendingSessions = []
    writeState(doc)                  # passo 3
```

- `mergeById` mantém a primeira ocorrência. A ordem de merge é `sessions.json` primeiro, depois o outbox: um registro já commitado é autoritativo e não é sobrescrito.
- `sortByStartedAt` ordena por `startedAtUtc` e desempata por `id`.
- Se o passo 1 falhar, o estado em memória já tem foco e outbox; a próxima tentativa reenvia. O Focus mantém sua própria lista `unsent`, então nada se perde entre tentativas.
- Se o passo 2 falhar, o passo 3 não é executado; o outbox permanece. A próxima escrita tenta de novo.
- Se o passo 3 falhar, os dados já estão no `sessions.json`; o outbox redundante é deduplicado na próxima carga ou no próximo commit. Retorna `persisted=true` com aviso `STORE_OUTBOX_CLEAR_FAILED`.

**Complexidade:** O(n) no merge e O(n log n) na ordenação, com n sessões históricas. A 10 mil sessões, a ordenação é desprezível em relação à escrita do arquivo.

### 9.4 Reparos estruturais na carga

```text
loadSessions(raw):
  válidas = []
  inválidas = 0
  para cada item:
    try: válidas.push(SessionRecordSchema.parse(item))
    catch: inválidas++
  se inválidas > max(20, 10% do total): usa .bak
  válidas = dedupeById(válidas)        # primeira vence
  válidas = sortByStartedAt(válidas)
  se inválidas > 0: warning SESSIONS_PARTIALLY_INVALID
  return válidas
```

- Uma sessão inválida isolada não descarta o histórico inteiro; é ignorada com aviso.
- Se mais de 10% (ou mais de 20 registros) forem inválidos, há sinal de corrupção sistêmica; o `.bak` é preferível.
- `durationMs` acima de 365 dias, negativo ou não inteiro invalida o registro.
- `endedAtUtc < startedAtUtc` **não** invalida: o relógio de parede pode recuar; a duração monotônica continua válida. Loga `store.wallclock.anomaly`.
- O cache é validado item a item; itens inválidos são descartados; mais de 10% inválidos → cache vazio e refresh.
- Os reparos são aplicados em memória; a próxima escrita persiste o resultado. Não se escreve durante o load, exceto promoção de backup e migração.

### 9.5 Migração

```text
migrateFile(raw, file):
  vi = raw.schemaVersion
  enquanto vi < CURRENT[file]:
    fn = MIGRATIONS[file][vi]
    se fn == null: throw STORE_INVALID_SCHEMA
    raw = fn(raw)
    vi++
  raw.schemaVersion = CURRENT[file]
  return raw
```

- Migrações são funções puras, explícitas e versionadas; não dependem de rede ou de estado global.
- O resultado é validado pelo schema atual antes de ser gravado.
- Cada arquivo migra de forma independente; uma falha em `cache` não impede `state`/`sessions`.
- O `.bak` da rotação é a versão anterior à migração; um rollback manual é possível.

### 9.6 Complexidade e limites

| Operação | Tempo | Espaço | Limite |
|---|---|---|---|
| Checkpoint (`state` pequeno) | O(1) | O(1) | ≤ 20 ms p95 |
| Troca de sessão (`sessions` grande) | O(n log n) | O(n) | ≤ 100 ms p95 a 10 mil sessões |
| Carga inicial | O(n log n) | O(n) | ≤ 150 ms p95 a 10 mil sessões |
| Cache | O(m log m) | O(m) | ≤ 80 ms p95 a 1000 itens |

No volume típico da v1 (até ~2 mil sessões), a troca de sessão fica ≤ 20 ms p95, alinhada ao SLA de 20 ms do HLD §7; o limite de 100 ms é o pior caso no limiar de 10 mil sessões da ADR-0005. O checkpoint do `state.json` é sempre uma escrita pequena (≤ 20 ms).

## 10. Tratamento de erros

| Classe de erro | Detecção | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| JSON inválido/truncado | `JSON.parse` na carga | Quarentena; tenta `.bak`; senão vazio + aviso | Não | `warn` | Não |
| Schema inválido | Zod `.strict()` | Idem | Não | `warn` | Não |
| Versão futura | `schemaVersion > CURRENT` | Somente leitura; aviso para atualizar | Não | `error` | Sim (versão) |
| Arquivo acima do limite | `stat.size` ou bytes serializados | `state`/`sessions`: somente leitura; `cache`: quarentena | Não | `error` | Sim |
| Quarentena falha | `rename` para `quarantine/` | Somente leitura; arquivos preservados | Não | `error` | Sim |
| Escopo divergente | `scopeKey`/`projectKey` | Quarentena do arquivo divergente; aviso | Não | `warn` | Não |
| Escrita falha (EACCES/ENOSPC/EIO) | `write`/`rename`/`fsync` | Somente leitura; backoff 30 s → 5 min | Sim, local | `error` | Sim (disco) |
| Rename ocupado (EPERM/EBUSY) | `renameWithRetry` | 3 tentativas com 50 ms | Sim, 3x | `warn` | Não |
| `fsync` não suportado | `EINVAL`/`ENOTSUP` | Continua sem `fsync`; aviso uma vez | Não | `warn` | Não |
| Append de sessões falha | `writeSessions` | Outbox permanece; retorna `persisted=false` | Sim, próximo commit | `error` | Não |
| Limpeza do outbox falha | `writeState` final | Dados já duráveis; aviso; dedupe no próximo load | Sim, próximo commit | `warn` | Não |
| Sessões parcialmente inválidas | Contagem na validação | Mantém válidas; > 10% usa `.bak` | Não | `warn` | Não |
| Cache inválido | Validação por item | Descarta itens inválidos; > 10% esvazia o cache | Não | `warn` | Não |
| Store fechado | Flag `closed` | `STORE_CLOSED` | Não | `warn` | Não |
| Instância não exclusiva | Construtor | `STORE_NOT_EXCLUSIVE`; não abre arquivos | Não | `error` | Sim (bug) |
| Shutdown timeout | `close` com timeout | Encerra; próximo início recupera do checkpoint | Não | `error` | Não |

## 11. Concorrência e consistência

- **Escritor único.** O store só é instanciado no main, após `app.requestSingleInstanceLock()`. O construtor exige `exclusive: true`; sem isso, falha antes de abrir arquivos.
- **Fila FIFO.** Todas as operações de escrita passam por `WriteQueue`. Não há escrita concorrente entre slices. Uma escrita grande de `sessions.json` atrasa um checkpoint, mas o checkpoint usa o instante de execução, não o agendado.
- **Leitura apenas no startup.** Depois do `load`, o estado autoritativo é o objeto em memória; não há leitores de arquivo em runtime. Isso elimina a necessidade de lock de leitura.
- **Sem coalescência no foco.** `commitFocus` nunca é descartado nem coalescido: cada commit pode conter sessões encerradas diferentes e um checkpoint mais novo. O Focus já evita commits desnecessários no no-op.
- **Coalescência segura.** `saveCache` e `saveNotices` podem ser coalescidos por slice (último vence) se uma escrita anterior ainda estiver na fila. `saveConfig` não é coalescido: cada chamada precisa do seu resultado.
- **Ordem entre arquivos.** No `commitFocus`, `state` (com outbox) → `sessions` → `state` (sem outbox). A ordem é a garantia de que uma sessão encerrada nunca fica só em memória antes de o histórico ser atualizado.
- **Consistência entre arquivos.** `scopeKey` em `state`, `sessions` e `cache` detecta escrita parcial de um reset. A união `sessions + outbox` com dedupe por UUID detecta escrita parcial de um commit.
- **Atomicidade de leitura.** Não há leitor concorrente; mesmo assim, o rename atômico garante que um processo externo (antivírus, ferramenta de inspeção) nunca veja um JSON pela metade.
- **Backoff.** Falha de escrita → 30 s, 60 s, 120 s, 240 s, 300 s (máximo). Uma escrita bem-sucedida zera o contador. O backoff é em memória e reinicia no próximo processo.
- **Shutdown.** `close()` drena a fila com timeout de 2 s; depois marca `closed`. Escritas tardias recebem `STORE_CLOSED` e não tocam no disco.
- **Reset de escopo.** `initialize` e `changeProject` são serializados com os demais writes; a orquestração encerra o foco antes. Uma falha parcial é resolvida na próxima carga pelo `scopeKey`.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_DATA_DIR` | `app.getPath('userData')` | Não | Não | Diretório dos arquivos; override apenas em teste |
| `AWA_STATE_FILE` | `state.json` | Não | Não | Nome do documento principal |
| `AWA_SESSIONS_FILE` | `sessions.json` | Não | Não | Nome do histórico |
| `AWA_CACHE_FILE` | `cache.json` | Não | Não | Nome do cache |
| `AWA_QUARANTINE_DIR` | `quarantine` | Não | Não | Subdiretório de arquivos preservados |
| `AWA_FSYNC` | `true` | Não | Não | Desliga `fsync` apenas em teste |
| `AWA_RENAME_RETRIES` | `3` | Não | Não | Tentativas de rename no Windows |
| `AWA_RENAME_RETRY_DELAY_MS` | `50` | Não | Não | Intervalo entre tentativas |
| `AWA_WRITE_RETRY_BASE_MS` | `30000` | Não | Não | Backoff inicial de somente leitura |
| `AWA_WRITE_RETRY_MAX_MS` | `300000` | Não | Não | Backoff máximo |
| `AWA_MAX_STATE_BYTES` | `5242880` (5 MiB) | Não | Não | Limite de `state.json` |
| `AWA_MAX_SESSIONS_BYTES` | `67108864` (64 MiB) | Não | Não | Limite de `sessions.json` |
| `AWA_MAX_CACHE_BYTES` | `8388608` (8 MiB) | Não | Não | Limite de `cache.json` |
| `AWA_MAX_CACHE_ITEMS` | `5000` | Não | Não | Itens mantidos no cache |
| `AWA_MAX_SESSIONS_WARN` | `10000` | Não | Não | Limiar de aviso de crescimento ([ADR-0005](../../adr/0005-store-local-em-json-atomico.md)) |
| `AWA_MAX_SESSION_DURATION_MS` | `31536000000` (365 dias) | Não | Não | Limite de sanidade de uma sessão |
| `AWA_MAX_NOTICES` | `20` | Não | Não | Limite de avisos persistidos |
| `AWA_SHUTDOWN_FLUSH_TIMEOUT_MS` | `2000` | Não | Não | Timeout de `close()` |

Todas são constantes de build ou overrides de teste. Nenhuma é configurável pelo usuário e nenhuma é segredo. O caminho de `userData` herda a ACL do perfil do Windows; como não há segredo no store, não é necessária uma ACL adicional.

## 13. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `store.load.completed` | `info` | `sourceState`, `sourceSessions`, `sourceCache`, `schemaVersions`, `sessions`, `cacheItems`, `mode`, `durationMs` | Fim do `load` |
| `store.file.invalid` | `warn` | `file`, `reason`, `action` | JSON/schema inválido; `reason` é código, não conteúdo |
| `store.backup.restored` | `warn` | `file`, `durationMs` | `.bak` promovido |
| `store.quarantine` | `warn` | `file`, `target` | Arquivo movido para quarentena |
| `store.schema.tooNew` | `error` | `file`, `found`, `supported` | Versão futura; somente leitura |
| `store.schema.migrated` | `info` | `file`, `from`, `to`, `durationMs` | Migração concluída |
| `store.write.completed` | `debug` | `file`, `bytes`, `durationMs`, `reason` | Escrita atômica bem-sucedida |
| `store.write.failed` | `error` | `file`, `code`, `attempt`, `retryAtUtc` | Falha de escrita |
| `store.mode.changed` | `warn` | `mode`, `cause` | Transição read-write ↔ read-only |
| `store.outbox.pending` | `warn` | `count`, `oldestAtUtc` | Outbox não vazio após commit/load |
| `store.outbox.flushed` | `info` | `appended`, `duplicates`, `remaining` | Flush do outbox |
| `store.sessions.growth` | `warn` | `count`, `bytes` | ≥ 10 mil sessões |
| `store.cache.truncated` | `warn` | `kept`, `dropped` | Cache acima do limite |
| `store.scope.mismatch` | `warn` | `file`, `action` | `scopeKey`/`projectKey` divergente |
| `store.invariant.repaired` | `warn` | `rule`, `count` | Dedupe, ordenação, limite, escopo recalculado |
| `store.reset` | `info` | `kind`, `scopeKey` | `initialize` ou `changeProject` |
| `store.close` | `info` | `durationMs`, `persisted`, `pendingWrites` | `close()` |

**Métricas:** sem telemetria. As durações acima são logadas por escrita e usadas nos testes de NFR-3/NFR-7. Um `durationMs` acima do alvo gera `warn` com `slow=true`.

**Traces:** sem tracing distribuído. `commandId` correlaciona o commit com a interação do usuário; `sessionId` correlaciona outbox, checkpoint e recuperação.

**Privacidade dos logs:** apenas nomes de arquivo (basename), códigos, contagens e durações. Nunca título, descrição, critério, PAT, header ou caminho completo.

**Diagnóstico das falhas previstas:**

| Sintoma | Evidência |
|---|---|
| App abriu vazio | `store.file.invalid` + `store.quarantine` + `store.load.completed(source=empty)` |
| Tempo perdido após crash | `store.outbox.pending`/`store.backup.restored` + `focus.recovery.repaired` |
| Timer não persiste | `store.write.failed` + `store.mode.changed(read-only)` |
| Versão incompatível | `store.schema.tooNew` |
| Troca de projeto com histórico errado | `store.scope.mismatch` + `store.reset` |
| Performance de startup | `store.load.completed.durationMs` |

## 14. Testabilidade

**Seams e fakes:**

- `FileSystemPort` → `memfs` para unitários; adaptador real com diretório temporário para integração.
- `FaultyFileSystem` → decorador que falha na N-ésima chamada de `open`, `write`, `fsync`, `rename` ou `unlink`, por etapa nomeada.
- `FakeClock` → controla `updatedAtUtc` e o momento do backoff.
- `RecordingLogger` → captura eventos e campos para asserções de privacidade.
- `AtomicJsonFile` → testado isoladamente com fixtures de JSON válido, truncado, vazio, versão futura e tamanho excessivo.

**Fixtures obrigatórias:**

| Fixture | Conteúdo | Uso |
|---|---|---|
| `state-v1-valid.json` | Documento completo com foco e checkpoint | Roundtrip e carga |
| `state-v1-no-focus.json` | Primeira execução | Carga vazia |
| `state-v1-truncated.json` | JSON cortado no meio | Fallback para `.bak` |
| `state-v1-newer.json` | `schemaVersion: 2` | Somente leitura |
| `state-v1-unknown-field.json` | Campo `pat` | Schema estrito rejeita |
| `sessions-v1-10k.json` | 10 mil sessões válidas | Performance e ordenação |
| `sessions-v1-partial.json` | 5% de registros inválidos | Descarte parcial + aviso |
| `sessions-v1-scope-mismatch.json` | `scopeKey` de outra organização | Quarentena |
| `cache-v1-valid.json` | 1000 itens | Carga e link |
| `cache-v1-description.json` | Item com `description` | Rejeição de privacidade |
| `state-v1-with-outbox.json` | `pendingSessions` não vazio | Dedupe e flush |

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Roundtrip dos três arquivos | Conteúdo idêntico ao gravado; `meta.updatedAtUtc` atualizado |
| 2 | Crash antes do tmp | Main e bak antigos; carga usa o main |
| 3 | Crash após rotação, antes do rename | Main ausente; carga usa o bak e promove |
| 4 | Crash após o rename | Main novo; bak anterior |
| 5 | Main inválido + bak válido | Quarentena do main; promove bak; aviso |
| 6 | Main e bak inválidos | Quarentena dos dois; estado vazio; aviso; arquivos preservados |
| 7 | Quarentena falha | Somente leitura; nada é sobrescrito |
| 8 | Outbox gravado, append falha | `persisted=false`; outbox no state; próximo commit anexa |
| 9 | Append ok, clear do outbox falha | `persisted=true`; dedupe na próxima carga |
| 10 | Sessão duplicada entre outbox e sessions | Uma única ocorrência |
| 11 | Versão futura | Somente leitura; sem escrita |
| 12 | Migração v0→v1 (fixture futura) | Migra, valida e grava; `.bak` é a versão antiga |
| 13 | Falha de escrita EACCES | Read-only; retry após backoff; recuperação em sucesso |
| 14 | 100 commits concorrentes | Fila serializa; estado final é o último; sessões todas presentes |
| 15 | Troca de organização | `state`/`sessions`/`cache` limpos com o novo escopo |
| 16 | Troca de projeto | `sessions` preservadas; cache e foco limpos |
| 17 | Cache acima de 5000 | Trunca pelos mais recentes; aviso |
| 18 | Notices acima de 20 | Mantém os mais recentes; aviso |
| 19 | 10 mil sessões | Carga ≤ 150 ms p95; append ≤ 100 ms p95 |
| 20 | Varredura de privacidade | Sem PAT, título em log, descrição ou critério nos arquivos |
| 21 | `initialize` com mesma organização | Preserva sessões; limpa cache/foco/pendência |
| 22 | `initialize` com organização diferente | Sessões antigas vão para quarentena |
| 23 | `close` durante escrita | Escrita termina ou timeout; nenhuma escrita após `closed` |
| 24 | JSON com campo `description` | Arquivo inválido; não é lido para a memória |

**Testes de propriedade:**

- `write(doc)` seguido de `read()` devolve um documento semanticamente igual (exceto `meta.updatedAtUtc`).
- A união `sessions + outbox` nunca tem IDs duplicados após o merge.
- A ordem de `sessions` é estável e crescente por `startedAtUtc`.
- Nenhum arquivo produzido contém as chaves proibidas (`pat`, `authorization`, `description`, `acceptanceCriteria`, `acceptance`).

**Contract test:** a suíte de `LocalStore` cobre `FocusStorePort` e roda contra o adaptador real; o `InMemoryFocusStore` do Focus passa a mesma suíte, garantindo que o fake não divirja.

**Performance:** medir com `performance.now()` em diretório temporário no mesmo disco; usar 20 execuções e reportar p95. O teste falha se exceder os limites da §9.6.

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-6 — persistir config, foco e tempos | `LocalStore`, `AtomicJsonFile` | `state.json`, `sessions.json` | 1, 8, 9, 14, 19 |
| FR-6 — PAT fora do store | Schema estrito + `SecretStore` | Nenhum campo de segredo | 20, 24 |
| FR-7 — cache local de metadados | `saveCache`, `cache.json` | §5.4 | 1, 17, 19 |
| FR-8 — transição pendente | `savePendingTransition` | `pendingTransition` | Schema + fase 2 |
| NFR-3 — carga ≤ 3 s | `load`, cache | §8.1 | 19 |
| NFR-5 — sem segredo no disco | Schema estrito | §5.2–5.4 | 20, 24 |
| NFR-6 — sem descrição/critério | Schema do cache | §5.4 | 20, 24 |
| NFR-7 — crash sem corrupção | `AtomicJsonFile`, outbox | §9.1, §9.3 | 2–10 |
| NFR-7 — perda ≤ 30 s | Checkpoint do Focus + store | `commitFocus` | 8, 9, 23 |
| NFR-9 — schema versionado e testável | `schema.ts`, `migrations.ts` | §6.5 | 11, 12 |
| FR-10 — troca de escopo | `initialize`, `changeProject` | §5.6, §8.6 | 15, 16, 21, 22 |
| Privacidade de logs | `Logger` | §13 | 20 |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- A 10 mil sessões, reavaliar JSONL ou SQLite conforme [ADR-0005](../../adr/0005-store-local-em-json-atomico.md); o aviso `store.sessions.growth` dispara antes.
- A biblioteca do Credential Manager é decidida em `secret-store.md` (fase 2); não afeta o formato do store.
- A orquestração visual da troca de organização/projeto (confirmação e texto) é da fase 3; os contratos `initialize`/`changeProject` e a ordem “encerrar foco antes” já estão fixados.
- O default do atalho global é da fase 3; `config.globalShortcut: null` o representa.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0003](../../adr/0003-cliente-desktop-sem-backend.md) | Cliente desktop sem backend | Accepted | Store estritamente local; sem sincronização (§1) |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | Escritor único no main; sem acesso do renderer (§5, §11) |
| [0005](../../adr/0005-store-local-em-json-atomico.md) | Store local em JSON versionado com escrita atômica | Accepted | Mecanismo e formato detalhado em §6, §9.1 e §9.5 |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Nenhum segredo no schema; teste de privacidade (§6.6, §14) |
| [0007](../../adr/0007-transicao-de-estado-por-categoria.md) | Transição de estado por categoria | Accepted | `pendingTransition` é apenas persistência; retry de rede é da fase 2 (§5.2, §11) |
| [0008](../../adr/0008-semantica-do-timer-de-foco.md) | Semântica do timer de foco | Accepted | Checkpoint de 30 s, outbox e recuperação no último checkpoint (§5.2, §9.3) |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | Paths de `userData` e limites de build (§12) |
