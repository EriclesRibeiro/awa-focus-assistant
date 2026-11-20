# LOW-LEVEL DESIGN (LLD): Focus & Timer Engine

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **LLD irmão:** [Persistence](./persistence.md)
> **Baseline compartilhado:** [README](./README.md)

## 1. Escopo e baseline

Este documento cobre o componente **Focus & Timer Engine** do processo principal: a máquina de estado do foco, o relógio monotônico da sessão ativa, o agendamento de checkpoints, a recuperação após crash, a projeção de tempo acumulado e os eventos consumidos pela IPC e pelo Gateway.

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| FR-4 | Timer exclusivo por task, acumulado entre sessões, sem pausa por inatividade, sem edição manual; fechar o app encerra a sessão |
| FR-9 | Uma única task em foco; trocar de task encerra a sessão anterior; selecionar a mesma task é no-op |
| FR-5 | Emite `sessionStarted` para o Gateway tentar a transição (a escrita é da fase 2) |
| FR-6 | Entrega foco, sessão e checkpoint ao Persistence para gravação |
| FR-10 | Encerra o foco e o tempo da sessão antes de a orquestração trocar de organização/projeto (`clearForScopeChange`) |
| NFR-1 | Snapshot publicado imediatamente na troca; persistência com orçamento de 200 ms |
| NFR-3 | Restauração a partir do store sem rede; snapshot inicial em ≤ 3 s |
| NFR-7 | Relógio monotônico, checkpoint de 30 s e recuperação no último checkpoint |
| NFR-9 | Contratos tipados e testáveis sem Electron |

**Critérios de aceite que o design precisa satisfazer:**

1. Selecionar outra task encerra a sessão anterior no instante monotônico exato e inicia a nova.
2. Selecionar a task já em foco não reinicia o timer nem gera escrita.
3. Suspender o Windows pausa o relógio; bloquear a tela não pausa.
4. O checkpoint ocorre a cada 30 s e em suspensão, retomada, troca e encerramento.
5. Após crash, a sessão aberta termina no último checkpoint, nunca no horário da recuperação.
6. O acumulado por task é sempre a soma das sessões; não existe total persistido.
7. Existe no máximo uma sessão ativa, mesmo sob comandos concorrentes.
8. A troca de task é refletida na UI em ≤ 200 ms p95, mesmo com disco lento.
9. O snapshot inicial fica disponível em ≤ 3 s após o início do processo.
10. Nenhum log ou arquivo gerado por este componente contém título, descrição ou PAT.
11. Trocar de escopo encerra a sessão e exige `cleared=true` (foco limpo durável) antes de o projeto/organização mudar; caso contrário, o foco é restaurado e a troca é abortada.

**Fora do escopo deste documento:**

- Escrita no Azure DevOps e resolução de categoria de estado (fase 2, `azure-devops-gateway.md`).
- Autorização e validação de janela de origem na IPC (fase 2, `ipc-bridge.md`).
- Posicionamento de janelas, atalho global, bandeja e ciclo de vida do app (fase 3, `window-shortcut-manager.md`).
- Renderização da barra e do painel expandido (fase 3, `ui.md`).
- Armazenamento do PAT (fase 2, `secret-store.md`).
- Implementação do logger rotativo (fase 2, `logging.md`); aqui usa-se apenas o contrato `Logger`.

## 2. Convenções

Além do baseline da [§2 do README](./README.md#2-baseline-compartilhado):

- `src/main/focus` não importa `electron`, `fs`, `net` nem React.
- O tempo entra exclusivamente por `Clock`; timers entram por `TimerPort`. Nenhum `Date.now()` ou `setInterval` direto no domínio.
- O estado do engine é mutado apenas dentro da fila de comandos. Leituras de snapshot são síncronas e não mutam nada.
- Falha de persistência não lança exceção no caminho do foco; retorna `CommitOutcome` com aviso.
- Erros de programação (seleção antes de `restore`, `restore` duplicado, transição impossível) lançam `FocusError`.
- Sessões encerradas são imutáveis. O engine nunca altera um `SessionRecord` já criado.
- Logs usam eventos estruturados e jamais recebem título, descrição ou PAT.

## 3. Estrutura de módulos

```text
src/main/focus/
├── focus-engine.ts          # fachada, máquina de estado, casos de uso e timers
├── active-session-clock.ts  # relógio de segmentos com suspensão/retomada
├── focus-totals.ts          # projeção em memória do tempo acumulado por work item
├── command-queue.ts         # serialização assíncrona dos comandos
├── ports.ts                 # Clock, TimerPort, FocusStorePort, Logger
└── errors.ts                # FocusError e códigos
src/shared/domain/focus.ts   # tipos e schemas puros de foco, sessão e snapshot
```

| Módulo | Propósito |
|---|---|
| `focus-engine.ts` | Única porta de entrada para selecionar, suspender, retomar, fazer checkpoint e encerrar; mantém o estado em memória e publica eventos |
| `active-session-clock.ts` | Soma segmentos de tempo ativo usando relógio monotônico; suspensão fecha o segmento, retomada abre outro |
| `focus-totals.ts` | Mantém o acumulado encerrado por work item e deduplica por `sessionId` |
| `command-queue.ts` | Impede interleaving de comandos assíncronos (troca, checkpoint, shutdown) |
| `ports.ts` | Contratos injetados; permite testar sem Electron e sem disco |
| `errors.ts` | Códigos e classe de erro do componente |
| `src/shared/domain/focus.ts` | Tipos compartilhados com Persistence/IPC, sem dependência de runtime |

**Novo versus reutilizado:** todo o módulo é novo (projeto greenfield). Reutiliza apenas os contratos compartilhados `Clock`, `TimerPort` e `Logger` definidos no baseline; não há código legado a preservar.

## 4. Classes e módulos

```mermaid
classDiagram
  class FocusEngine {
    -focus: PersistedFocus | null
    -clock: ActiveSessionClock | null
    -totals: FocusTotals
    -unsent: Map~string, SessionRecord~
    -suspended: boolean
    -closing: boolean
    -revision: number
    +restore(input) Promise~RestoreResult~
    +select(cmd) Promise~SelectTaskResult~
    +suspend() Promise~void~
    +resume() Promise~void~
    +checkpoint(reason) Promise~void~
    +clearForScopeChange() Promise~ScopeChangeResult~
    +shutdown() Promise~ShutdownResult~
    +snapshot() FocusSnapshot
    +totalsFor(ids) WorkItemTotal[]
    +on(event, listener) Unsubscribe
  }
  class ActiveSessionClock {
    -accumulatedMs: number
    -segmentStartedAtMono: number | null
    +start(nowMono) void
    +suspend(nowMono) number
    +resume(nowMono) void
    +elapsed(nowMono) number
    +stop() void
  }
  class FocusTotals {
    -byWorkItem: Map~number, number~
    -seen: Set~string~
    +load(sessions) void
    +add(session) void
    +totalFor(workItemId) number
    +project(ids) WorkItemTotal[]
  }
  class CommandQueue {
    -tail: Promise~void~
    +run(fn) Promise~T~
  }
  class Clock {
    <<interface>>
    +nowMonoMs() number
    +nowUtc() string
  }
  class TimerPort {
    <<interface>>
    +every(ms, fn) Disposable
    +stop(handle) void
  }
  class FocusStorePort {
    <<interface>>
    +commitFocus(change) Promise~CommitOutcome~
    +status() StoreStatus
  }
  class Logger {
    <<interface>>
    +debug(event, fields) void
    +info(event, fields) void
    +warn(event, fields) void
    +error(event, fields) void
  }
  FocusEngine --> ActiveSessionClock
  FocusEngine --> FocusTotals
  FocusEngine --> CommandQueue
  FocusEngine --> Clock
  FocusEngine --> TimerPort
  FocusEngine --> FocusStorePort
  FocusEngine --> Logger
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `FocusEngine` | Orquestra a máquina de estado, publica snapshots/ticks e coordena a persistência | Facade + State | FR-4, FR-9, NFR-1, NFR-3, NFR-7 |
| `ActiveSessionClock` | Mede tempo ativo em segmentos, imune a mudança de horário e a suspensão | Value Object / domain service | FR-4, NFR-7 |
| `FocusTotals` | Projeta o acumulado das sessões encerradas, com deduplicação | Repository em memória | FR-4, NFR-7 |
| `CommandQueue` | Serializa comandos assíncronos sem locks do sistema operacional | Serializer / mutex assíncrono | FR-9, NFR-7 |
| `Clock` | Fonte de tempo monotônico e de parede | Port (Strategy) | NFR-7 |
| `TimerPort` | Agenda tick e checkpoint de forma testável | Port | NFR-1, NFR-7 |
| `FocusStorePort` | Persiste foco, checkpoint e sessões encerradas | Port (Repository) | FR-6 |
| `Logger` | Observabilidade estruturada sem PII | Port | NFR-9 |

Não há padrão decorativo: a máquina de estado resolve o ciclo de vida da sessão; as portas isolam tempo, timers, disco e log; a fila resolve a concorrência real entre comandos IPC, timers e eventos de energia.

### 4.1 Portas

```ts
export interface Clock {
  /** Milissegundos monotônicos, float, sem relação com horário de parede. */
  nowMonoMs(): number;
  /** ISO-8601 UTC com milissegundos e sufixo Z. */
  nowUtc(): string;
}

export interface Disposable {
  dispose(): void;
}

export interface TimerPort {
  every(intervalMs: number, callback: () => void): Disposable;
  after(delayMs: number, callback: () => void): Disposable;
}

export type StoreMode = 'read-write' | 'read-only';

export interface StoreStatus {
  mode: StoreMode;
  schemaVersion: number;
  lastErrorCode: string | null;
  retryAtUtc: string | null;
}

export interface StoreWarning {
  code: string;
  severity: 'info' | 'warn' | 'error';
  atUtc: string;
  file?: 'state' | 'sessions' | 'cache';
  /** Código ou contagem; nunca conteúdo de work item. */
  detail?: string;
}

export interface CommitOutcome {
  /** Operação completa: inclui append de sessões e limpeza do outbox. */
  persisted: boolean;
  /**
   * Documento crítico da operação foi gravado. Em commitFocus, significa
   * que state.json (com o outbox) está durável, mesmo que o append de
   * sessões ainda esteja pendente. Usado por clearForScopeChange.
   */
  stateWritten: boolean;
  mode: StoreMode;
  warning?: StoreWarning;
}

export interface FocusCommit {
  focus: PersistedFocus | null;
  appendSessions: readonly SessionRecord[];
  reason: 'select' | 'checkpoint' | 'suspend' | 'resume' | 'shutdown' | 'recovery' | 'scope-change';
  commandId?: string;
}

export interface FocusStorePort {
  /** Nunca lança para falha de disco: devolve persisted=false + warning. */
  commitFocus(change: FocusCommit): Promise<CommitOutcome>;
  status(): StoreStatus;
}
```

### 4.2 Tipos públicos

```ts
export type SessionEndReason = 'switch' | 'app-exit' | 'crash-recovery' | 'scope-change';

export interface ActiveSessionRef {
  id: string;
  workItemId: number;
  startedAtUtc: string;
}

export interface FocusCheckpoint {
  sessionId: string;
  workItemId: number;
  atUtc: string;
  elapsedMs: number;
  suspended: boolean;
}

export interface PersistedFocus {
  workItemId: number;
  pinnedAtUtc: string;
  activeSession: ActiveSessionRef | null;
  checkpoint: FocusCheckpoint | null;
}

export interface SessionRecord {
  id: string;
  workItemId: number;
  startedAtUtc: string;
  endedAtUtc: string;
  durationMs: number;
  endReason: SessionEndReason;
}

export interface FocusView {
  workItemId: number;
  sessionId: string;
  startedAtUtc: string;
  /** Tempo da sessão corrente. */
  elapsedMs: number;
  /** Acumulado histórico + sessão corrente. */
  totalMs: number;
  suspended: boolean;
}

export interface FocusSnapshot {
  /** Incrementa a cada publicação; reinicia em 1 por processo. */
  revision: number;
  focus: FocusView | null;
  updatedAtUtc: string;
}

export interface FocusTick {
  sessionId: string;
  workItemId: number;
  elapsedMs: number;
  totalMs: number;
  atUtc: string;
}

export interface WorkItemTotal {
  workItemId: number;
  totalMs: number;
}

export type FocusWarningCode =
  | 'FOCUS_STORE_READ_ONLY'
  | 'FOCUS_RECOVERY_REPAIRED'
  | 'FOCUS_CLOCK_ANOMALY'
  | 'FOCUS_CHECKPOINT_FAILED'
  | 'FOCUS_SESSION_DISCARDED';

export interface FocusWarning {
  code: FocusWarningCode;
  severity: 'warn' | 'error';
  message: string;
  atUtc: string;
  commandId?: string;
}

export interface SessionStartedEvent {
  sessionId: string;
  workItemId: number;
  startedAtUtc: string;
  cause: 'select' | 'restore';
  commandId?: string;
}

export interface SelectTaskCommand {
  workItemId: number;
  commandId: string;
  source: 'bar';
}

export interface SelectTaskResult {
  changed: boolean;
  snapshot: FocusSnapshot;
  endedSessionId?: string;
  persistence: 'persisted' | 'pending' | 'read-only';
  warning?: StoreWarning;
}

export interface RestoreInput {
  focus: PersistedFocus | null;
  sessions: readonly SessionRecord[];
  storeMode: StoreMode;
  warnings: readonly StoreWarning[];
}

export interface RestoreResult {
  restoredWorkItemId: number | null;
  startedSessionId: string | null;
  recoveredCrash: boolean;
  synthesizedSessionId: string | null;
  discardedMs: number;
}

export interface ShutdownResult {
  endedSessionId: string | null;
  durationMs: number;
  persisted: boolean;
}

export interface ScopeChangeResult {
  /** true = foco encerrado e state.json durável; a troca de escopo pode prosseguir. */
  cleared: boolean;
  /** true = outbox e sessões também foram anexados; false = outbox pendente. */
  persisted: boolean;
  warning?: StoreWarning;
}

export interface FocusEngineDeps {
  clock: Clock;
  timers: TimerPort;
  store: FocusStorePort;
  logger: Logger;
  timings?: Partial<FocusTimings>;
}

export interface FocusTimings {
  tickIntervalMs: number;
  checkpointIntervalMs: number;
  selectPersistBudgetMs: number;
  powerPersistBudgetMs: number;
  shutdownFlushTimeoutMs: number;
  recoveryMinSessionMs: number;
  tickGapWarnMs: number;
}
```

Adaptadores padrão, criados no bootstrap: `SystemClock` (`node:perf_hooks` para monotônico e `Date` para UTC) e `NodeTimerPort` (`node:timers`). O domínio nunca os instancia diretamente.

### 4.3 Eventos observáveis

```ts
export interface FocusEngineEvents {
  snapshot: FocusSnapshot;
  tick: FocusTick;
  warning: FocusWarning;
  sessionStarted: SessionStartedEvent;
}

export interface FocusEngine {
  on<K extends keyof FocusEngineEvents>(
    event: K,
    listener: (payload: FocusEngineEvents[K]) => void,
  ): Disposable;
}
```

Listeners são síncronos e não podem bloquear. O engine os envolve em `try/catch` e registra falha de listener sem interromper o timer. Trabalho assíncrono (como a escrita no Azure) deve ser iniciado pelo listener e não awaited.

## 5. Contratos de API

Os contratos abaixo são a forma interna que a IPC da fase 2 vai expor. A autorização por janela e a validação de origem entram em `ipc-bridge.md`; aqui o engine assume que o comando já foi autorizado.

### 5.1 `focus:select` — fixar ou trocar a task

- **Requisito:** FR-4, FR-9, NFR-1.
- **Auth:** apenas Bar UI (fase 2). A Settings UI não seleciona task.
- **Request:**

```json
{
  "workItemId": 1234,
  "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C",
  "source": "bar"
}
```

- **Response 200 (sucesso):**

```json
{
  "ok": true,
  "value": {
    "changed": true,
    "snapshot": {
      "revision": 42,
      "focus": {
        "workItemId": 1234,
        "sessionId": "0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10",
        "startedAtUtc": "2026-11-20T12:00:00.000Z",
        "elapsedMs": 0,
        "totalMs": 1800000,
        "suspended": false
      },
      "updatedAtUtc": "2026-11-20T12:00:00.000Z"
    },
    "endedSessionId": "9a1b7c3d-2e4f-4a6b-8c0d-1e2f3a4b5c6d",
    "persistence": "persisted"
  }
}
```

- **Campos de resposta:**

| Campo | Tipo | Semântica |
|---|---|---|
| `changed` | boolean | `false` quando o work item já estava em foco; nenhum timer é reiniciado |
| `snapshot` | objeto | Snapshot já publicado; a UI pode usá-lo diretamente |
| `endedSessionId` | string \| ausente | Sessão encerrada pela troca, se havia uma |
| `persistence` | `persisted` \| `pending` \| `read-only` | Resultado da tentativa de gravação no momento da resposta |
| `warning` | objeto \| ausente | Presente quando `persistence` é `read-only` ou houve reparo |

- **Erros:**

| Código | HTTP/IPC | Significado | Retry? |
|---|---|---|---|
| `FOCUS_INVALID_WORK_ITEM` | erro de validação | `workItemId` não é inteiro positivo seguro | Não |
| `FOCUS_NOT_RESTORED` | erro de estado | `select` antes de `restore` | Não (erro de programação) |
| `FOCUS_SHUTTING_DOWN` | erro de estado | Comando chegou durante o encerramento | Não |
| `FOCUS_ENGINE_CLOSED` | erro de estado | Engine já encerrado | Não |

- **Idempotência:** selecionar o mesmo `workItemId` é no-op e devolve `changed: false`. `commandId` serve para correlação de log, não para deduplicação: `ipcRenderer.invoke` não é reenviado automaticamente, e um duplo clique cai naturalmente no no-op da segunda chamada.
- **Corrida com push:** o `snapshot` devolvido pelo invoke pode ser mais antigo que um `focus:snapshot` recebido enquanto a chamada estava em andamento (por exemplo, outra barra trocou a task). A UI aplica sempre o snapshot de maior `revision`; o retorno do invoke não sobrescreve um push mais novo.
- **Paginação:** não se aplica.
- **Rate limit:** não se aplica; a UI desabilita o item durante o invoke e a fila do engine serializa chamadas concorrentes.
- **Versionamento:** contrato v1, congelado com a fase 2. Mudanças incompatíveis exigem novo canal (`focus:select.v2`) e migração de renderer.

### 5.2 `focus:snapshot` — estado completo do foco

- **Requisito:** FR-2, FR-3, FR-4, NFR-1.
- **Auth:** push para todas as barras; não contém segredo.
- **Payload:**

```json
{
  "revision": 42,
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
```

- **Semântica:** publicado após toda mudança de estado (restore, seleção, suspensão, retomada, recuperação) e em resposta a uma solicitação de snapshot da UI. `revision` incrementa a cada publicação e reinicia em 1 a cada processo; o renderer ignora snapshots com revisão menor ou igual à última que aplicou, exceto na primeira mensagem após se inscrever.
- **Idempotência:** o mesmo snapshot pode ser entregue mais de uma vez; a UI deve ser idempotente.
- **Erros:** não se aplica (evento).
- **Rate limit:** no máximo um snapshot por mudança de estado, mais um por solicitação explícita.
- **Paginação:** não se aplica.
- **Versionamento:** payload v1; o campo `revision` é de correlação, não de schema.

### 5.3 `focus:tick` — texto do timer

- **Requisito:** FR-4, NFR-2.
- **Auth:** push para todas as barras.
- **Payload:**

```json
{
  "sessionId": "0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10",
  "workItemId": 1234,
  "elapsedMs": 61000,
  "totalMs": 1861000,
  "atUtc": "2026-11-20T12:01:01.000Z"
}
```

- **Semântica:** emitido a cada 1 s apenas enquanto há sessão ativa e não suspensa. `elapsedMs` é o tempo da sessão corrente; `totalMs` inclui o acumulado encerrado. `sessionId` permite à UI descartar ticks atrasados de uma sessão anterior.
- **Idempotência:** o mesmo `sessionId` com `elapsedMs` menor deve ser ignorado pela UI.
- **Rate limit:** 1 Hz por processo, independentemente do número de monitores. O fan-out para N janelas é responsabilidade da IPC.
- **Paginação:** não se aplica.
- **Versionamento:** payload v1.

### 5.4 `focus:totals` — acumulado por task

- **Requisito:** FR-4.
- **Auth:** Bar UI (fase 2).
- **Request:**

```json
{ "workItemIds": [1234, 5678, 9012] }
```

- **Response 200:**

```json
{
  "ok": true,
  "value": {
    "revision": 42,
    "totals": [
      { "workItemId": 1234, "totalMs": 1861000 },
      { "workItemId": 5678, "totalMs": 0 },
      { "workItemId": 9012, "totalMs": 5400000 }
    ]
  }
}
```

- **Semântica:** devolve uma entrada para cada ID solicitado, com `0` quando não há histórico. Para o item em foco, `totalMs` inclui a sessão corrente no instante da consulta. Não é emitido por push; a lista atualiza o item em foco aplicando o `focus:tick`.
- **Erros:** `FOCUS_INVALID_ARGUMENT` se a lista tiver mais de 1000 IDs, IDs duplicados forem removidos silenciosamente ou algum ID for inválido.
- **Idempotência:** consulta pura; sem efeitos.
- **Paginação:** não se aplica (limite de 1000 IDs por chamada).
- **Rate limit:** sem limite explícito; a UI consulta ao abrir/expandir, não a cada tick.

### 5.5 `sessionStarted` — evento de domínio

- **Requisito:** FR-5 (consumo pelo Gateway, fase 2).
- **Auth:** interno; não atravessa a IPC diretamente.
- **Payload:**

```json
{
  "sessionId": "0f5c2a9e-6d1b-4c3a-9e7f-2b8d1a4c6e10",
  "workItemId": 1234,
  "startedAtUtc": "2026-11-20T12:00:00.000Z",
  "cause": "select",
  "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C"
}
```

- **Semântica:** emitido depois que a nova sessão está ativa em memória e o snapshot foi publicado. `cause` é `select` (interação do usuário) ou `restore` (abertura do app). O Gateway usa `select` para tentar a transição; em `restore` ele apenas recompõe o estado da pendência, sem escrita automática, respeitando a [ADR-0007](../../adr/0007-transicao-de-estado-por-categoria.md).
- **Idempotência:** um evento por sessão iniciada. O Gateway deve deduplicar por `sessionId` se processar em retry interno.
- **Erros:** falha de listener é logada e não afeta o timer.
- **Rate limit:** um por sessão iniciada.
- **Paginação:** não se aplica.
- **Versionamento:** evento interno v1.

### 5.6 `warning` — degradação do timer

- **Requisito:** FR-8 (superfície de aviso), NFR-7.
- **Auth:** push para todas as barras; não contém segredo nem conteúdo de work item.
- **Payload:**

```json
{
  "code": "FOCUS_STORE_READ_ONLY",
  "severity": "warn",
  "message": "O tempo continua contando, mas não está sendo gravado.",
  "atUtc": "2026-11-20T12:01:01.000Z",
  "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C"
}
```

- **Códigos:** `FOCUS_STORE_READ_ONLY`, `FOCUS_RECOVERY_REPAIRED`, `FOCUS_CLOCK_ANOMALY`, `FOCUS_CHECKPOINT_FAILED`, `FOCUS_SESSION_DISCARDED`.
- **Semântica:** aviso de degradação do registro de tempo. O engine continua funcionando em memória. A UI decide como exibir (banner discreto na barra). O aviso é emitido uma vez por transição de estado, não a cada checkpoint.
- **Idempotência:** o mesmo código pode ser reemitido apenas após uma nova tentativa que mude o estado.
- **Rate limit:** no máximo um aviso por transição; o fan-out para N janelas é da IPC.
- **Paginação:** não se aplica.
- **Versionamento:** payload v1.

### 5.7 `FocusStorePort` — contrato interno de persistência

- **Requisito:** FR-6, NFR-7.
- **Auth:** apenas o main; nunca exposto ao renderer.
- **Semântica:** `commitFocus` grava o foco, o checkpoint e as sessões encerradas de forma durável e idempotente. O port não conhece Azure, IPC ou UI.
- **Idempotência:** sessões são deduplicadas por `id`; um commit repetido com o mesmo estado não duplica histórico.
- **Falha parcial:** o port usa outbox interno (ver [persistence.md §9.3](./persistence.md#93-outbox-de-sessões)). Se o append de sessões falhar, o registro permanece no `state.json` e é retentado no próximo commit.
- **Versionamento:** o port é interno; a compatibilidade é verificada pelo contract test da fase 1, não por versionamento público.

### 5.8 `clearForScopeChange` — encerrar o foco por troca de escopo

- **Requisito:** FR-10 (orquestração da fase 3), FR-9.
- **Auth:** comando interno, chamado apenas pela orquestração de Settings; não é exposto à Bar UI na fase 3. Não atravessa a IPC pública.
- **Semântica:** encerra a sessão ativa com `endReason: 'scope-change'`, limpa `activeSession`, `checkpoint` e `focus`, publica um snapshot vazio e faz commit com `reason: 'scope-change'`. É usado antes de `LocalStore.changeProject` ou `LocalStore.initialize`.
- **Resultado:** `ScopeChangeResult` (§4.2). `cleared` indica que o foco foi encerrado e o `state.json` está durável; `persisted` indica que o outbox e as sessões também foram anexados. `warning` acompanha a falha.
- **Transacionalidade:** o estado em memória só é limpo de forma definitiva se `stateWritten=true` no `CommitOutcome`. Se o documento principal não foi gravado, o motor restaura o foco e a sessão anteriores (o relógio nunca parou) e devolve `cleared: false`. A orquestração **não deve** trocar o escopo nesse caso.
- **Sem orçamento de 200 ms:** diferentemente de `select`, este comando aguarda o commit até o store concluir ou falhar, porque precisa saber se o `state.json` foi gravado para decidir entre prosseguir e restaurar. A UI de Settings mostra progresso e desabilita o formulário durante a chamada.
- **Ordem obrigatória:** o foco é limpo antes da troca de projeto/organização; o Persistence também limpa o foco defensivamente, mas a sessão precisa ser encerrada pelo motor para não perder tempo.
- **Idempotência:** se não há foco, devolve `cleared: true` e não escreve.
- **Erros:** falha de disco não lança; vira `cleared: false` + `warning`. A orquestração mostra o erro e mantém o escopo atual.

## 6. Modelo de dados

O engine é dono semântico das entidades abaixo; a representação em arquivo é do Persistence.

```mermaid
erDiagram
  FOCUS ||--o| ACTIVE_SESSION : "sessão ativa"
  FOCUS ||--o| CHECKPOINT : "último checkpoint"
  ACTIVE_SESSION ||--o| CHECKPOINT : "mesmo id"
  FOCUS ||--o{ SESSION_RECORD : "workItemId"
  SESSION_RECORD ||--|| WORK_ITEM_TOTAL : "agrega"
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
    int workItemId
    string atUtc
    int elapsedMs
    boolean suspended
  }
  SESSION_RECORD {
    string id
    int workItemId
    string startedAtUtc
    string endedAtUtc
    int durationMs
    string endReason
  }
  WORK_ITEM_TOTAL {
    int workItemId
    int totalMs
  }
```

| Entidade | Campos | Restrições | Origem |
|---|---|---|---|
| `PersistedFocus` | `workItemId`, `pinnedAtUtc`, `activeSession`, `checkpoint` | `workItemId` inteiro positivo; `pinnedAtUtc` ISO UTC | Memória → Persistence |
| `ActiveSessionRef` | `id`, `workItemId`, `startedAtUtc` | `id` UUID; `workItemId` igual ao foco; `startedAtUtc` ISO UTC | Engine |
| `FocusCheckpoint` | `sessionId`, `workItemId`, `atUtc`, `elapsedMs`, `suspended` | `sessionId` igual ao ativo; `elapsedMs` inteiro ≥ 0 | Engine |
| `SessionRecord` | `id`, `workItemId`, `startedAtUtc`, `endedAtUtc`, `durationMs`, `endReason` | `id` UUID único; `durationMs` inteiro ≥ 0 e ≤ 365 dias (validado pelo Persistence); `endReason` em `switch`/`app-exit`/`crash-recovery`/`scope-change` | Engine |
| `WorkItemTotal` | `workItemId`, `totalMs` | Derivado; nunca persistido | `FocusTotals` |

**Invariantes do componente:**

| ID | Invariante | Violação |
|---|---|---|
| F-1 | No máximo uma sessão ativa | Comando concorrente é serializado; transição inválida é rejeitada |
| F-2 | `activeSession.workItemId == focus.workItemId` em operação normal | Na recuperação, a sessão ativa é encerrada sob seu próprio `workItemId` e o foco é preservado; reparo logado |
| F-3 | `checkpoint.sessionId == activeSession.id` | Checkpoint é descartado; sessão ativa é encerrada com duração 0; reparo logado |
| F-4 | `checkpoint.elapsedMs` reflete o relógio monotônico no instante do checkpoint | Valor negativo ou acima do limite de sanidade é descartado |
| F-5 | Duração nunca é derivada de `endedAtUtc - startedAtUtc` | O horário de parede pode mudar; a duração vem do relógio monotônico |
| F-6 | `SessionRecord.id` é único | Deduplicação por `id` no engine e no Persistence |
| F-7 | `SessionRecord` é imutável após a criação | Nenhum caminho de código altera um registro existente |
| F-8 | Sessões não se sobrepõem | Uma nova sessão só começa depois de a anterior ser encerrada |
| F-9 | `totalMs` = soma das durações das sessões do work item | Recalculado a partir das sessões; nunca persistido |
| F-10 | Foco sobrevive ao shutdown; sessão ativa não | Shutdown encerra a sessão e mantém `focus.workItemId` |
| F-11 | Selecionar o foco atual não cria sessão | `changed: false`, sem escrita e sem evento `sessionStarted` |
| F-12 | Só `switch`, `app-exit`, `crash-recovery` e `scope-change` encerram sessão | Qualquer outro motivo é erro de programação |

**Reparo na carga:** o engine recebe `PersistedFocus` e `sessions` já validados estruturalmente pelo Persistence e aplica os reparos semânticos de F-2/F-3/F-4. O resultado é um estado em memória válido; a próxima escrita persiste o reparo. Nenhum arquivo é apagado.

## 7. Máquinas de estado

### 7.1 Foco

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> Pinned: restore(foco) | select()
  Pinned --> Pinned: select(outro) / encerra sessão anterior
  Pinned --> Pinned: select(mesmo) / no-op
  Pinned --> Pinned: suspend | resume
  Pinned --> Empty: clearForScopeChange() / sessão encerrada
  Pinned --> [*]: shutdown / foco preservado no store
```

Não existe “desafixar” na v1: o foco só deixa de existir por reset de escopo (troca de organização/projeto) ou primeira execução. Um work item que sai do cache continua em foco; o timer não depende da lista.

### 7.2 Sessão

```mermaid
stateDiagram-v2
  [*] --> Running: start
  Running --> Suspended: suspend
  Suspended --> Running: resume
  Running --> Ended: select(outro) | shutdown | clearForScopeChange
  Suspended --> Ended: shutdown | clearForScopeChange
  Ended --> [*]
```

| Estado atual | Evento | Próximo estado | Inválido? | Resposta |
|---|---|---|---|---|
| `Running` | `select(outro)` | `Ended` + nova `Running` | Não | Registra a anterior e inicia a nova |
| `Running` | `select(mesmo)` | `Running` | Não (no-op) | Sem escrita, sem evento |
| `Running` | `suspend` | `Suspended` | Não | Congela `elapsedMs`, para ticks, checkpoint imediato |
| `Suspended` | `resume` | `Running` | Não | Abre novo segmento, retoma ticks |
| `Running`/`Suspended` | `clearForScopeChange` | `Ended` + foco vazio | Não | Encerra com `scope-change`; limpa foco; snapshot vazio |
| `Suspended` | `suspend` | `Suspended` | Sim, idempotente | Log `debug`, sem escrita |
| `Running` | `resume` | `Running` | Sim (anômalo) | Log `warn`, sem alteração de tempo |
| `Ended` | `select` | nova `Running` | Não | Cria nova sessão |
| `Ended` | `suspend`/`resume`/`checkpoint` | `Ended` | Sim | No-op |
| `Empty` | `clearForScopeChange` | `Empty` | Não (idempotente) | No-op |
| — | `select` com `workItemId` inválido | — | Sim | `FOCUS_INVALID_WORK_ITEM` |
| `Empty` | `shutdown` | `Empty` | Não | Encerra sem sessão |

## 8. Fluxos detalhados

### 8.1 Restauração e início

```mermaid
sequenceDiagram
  participant B as Bootstrap
  participant E as FocusEngine
  participant T as FocusTotals
  participant S as FocusStorePort
  B->>E: restore({focus, sessions, storeMode})
  E->>T: load(sessions)
  alt activeSession presente (crash anterior)
    E->>E: valida checkpoint contra a sessão ativa
    alt checkpoint válido, sessão ainda não commitada e elapsed >= 1 s
      E->>E: sintetiza SessionRecord(crash-recovery)
      E->>T: add(sessão sintética)
    else checkpoint inválido ou sessão já commitada
      E->>E: descarta checkpoint / não duplica; loga reparo
    end
    E->>E: limpa activeSession e checkpoint
  end
  E->>E: inicia nova sessão para o foco preservado
  E->>E: publica snapshot (revision=1)
  E->>E: inicia timers de tick e checkpoint
  E->>S: commitFocus({focus, appendSessions: sintéticas, reason=recovery})
  S-->>E: persisted | read-only
```

- A nova sessão começa no instante da abertura, não no fim do checkpoint. O intervalo entre o crash e a reabertura não é contado.
- Se o store estiver `read-only`, a sessão começa mesmo assim; o snapshot é publicado e um aviso é emitido.
- `restore` é chamado uma única vez por processo. Uma segunda chamada lança `FOCUS_ALREADY_RESTORED`.

### 8.2 Selecionar e trocar a task

```mermaid
sequenceDiagram
  participant U as Bar UI
  participant E as FocusEngine
  participant C as ActiveSessionClock
  participant S as FocusStorePort
  U->>E: select(workItemId, commandId)
  E->>E: valida e entra na CommandQueue
  alt mesmo workItemId do foco atual
    E-->>U: changed=false (sem escrita)
  else troca
    E->>C: elapsed(nowMono)
    E->>E: encerra sessão anterior, totals.add, unsent.add
    E->>E: cria nova sessão + novo ActiveSessionClock
    E->>U: snapshot imediato (revision++)
    E->>E: emite sessionStarted(cause=select)
    E->>S: commitFocus(foco, appendSessions=unsent)
    Note over E,S: aguarda no máximo 200 ms
    alt commit concluído
      S-->>E: persisted=true
      E-->>U: changed=true, persistence=persisted
    else orçamento esgotado
      E-->>U: changed=true, persistence=pending
      Note over E,S: commit continua; próxima escrita inclui unsent
    else store somente leitura
      S-->>E: persisted=false, mode=read-only
      E-->>U: changed=true, persistence=read-only + warning
    end
  end
```

**Ordem deliberada:** o snapshot e o evento `sessionStarted` precedem a confirmação de disco. Se o app morrer nessa janela, o estado persistido ainda aponta para o foco antigo e para o checkpoint anterior; a recuperação encerra a sessão antiga no último checkpoint (≤ 30 s de perda) e restaura o foco antigo. Não há sessão perdida por inteiro nem tempo inflado. O usuário perde apenas a seleção nova, que não chegou a ser confirmada.

### 8.3 Suspensão e retomada

```mermaid
sequenceDiagram
  participant P as bootstrap (powerMonitor)
  participant E as FocusEngine
  participant C as ActiveSessionClock
  participant S as FocusStorePort
  P->>E: suspend()
  E->>C: suspend(nowMono)
  C-->>E: elapsed acumulado
  E->>E: suspended=true; checkpoint(suspended=true); para ticks
  E->>E: publica snapshot (suspended=true)
  E->>S: commitFocus(reason=suspend) [orçamento 500 ms]
  P->>E: resume()
  E->>C: resume(nowMono)
  E->>E: suspended=false; checkpoint(suspended=false); retoma ticks
  E->>E: publica snapshot (suspended=false)
  E->>S: commitFocus(reason=resume)
```

- O intervalo suspenso não é contado: `suspend` fecha o segmento, `resume` abre outro.
- Lock e unlock da tela **não** pausam; são registrados em `debug` e ignorados.
- O checkpoint de suspensão é best-effort: o Windows pode suspender antes de o disco confirmar. O checkpoint periódico anterior limita a perda a 30 s.
- Se a máquina hibernar e perder energia, a recuperação trata como crash e encerra no último checkpoint gravado.

### 8.4 Recuperação após crash

```mermaid
sequenceDiagram
  participant B as Bootstrap
  participant P as Persistence
  participant E as FocusEngine
  B->>P: load()
  P-->>B: focus + sessions + warnings
  B->>E: restore(...)
  E->>E: totals.load(sessions)
  alt activeSession e checkpoint coerentes
    E->>E: duração = checkpoint.elapsedMs; fim = checkpoint.atUtc
    E->>E: sessão sintética com endReason=crash-recovery
  else checkpoint ausente ou incoerente
    E->>E: descarta checkpoint; duração = 0; loga reparo
  end
  E->>E: limpa activeSession; inicia nova sessão para o foco
  E->>P: commitFocus(reason=recovery)
```

Regras de recuperação:

1. Se `activeSession.id` já existe em `sessions`, a sessão foi commitada antes do crash: não sintetizar, apenas limpar o ativo.
2. Se `activeSession` e `checkpoint` são coerentes e `elapsedMs >= 1000`, sintetizar um `SessionRecord` com `endedAtUtc = checkpoint.atUtc`, `durationMs = checkpoint.elapsedMs` e `endReason = crash-recovery`.
3. Se `elapsedMs < 1000`, descartar a sessão (ruído de menos de 1 s) e logar `FOCUS_SESSION_DISCARDED`.
4. Se o checkpoint está ausente, tem `sessionId` diferente ou `workItemId` diferente, descartar o checkpoint e encerrar com duração 0; logar `FOCUS_RECOVERY_REPAIRED`.
5. Se `focus.workItemId` difere de `activeSession.workItemId`, encerrar a sessão sob o `workItemId` dela (preservando o tempo) e manter o foco; logar reparo.
6. Em nenhum caso usar `now` como fim da sessão recuperada.

### 8.5 Encerramento

```mermaid
sequenceDiagram
  participant A as app
  participant E as FocusEngine
  participant S as FocusStorePort
  A->>E: shutdown()
  E->>E: closing=true; rejeita novos select; para timers
  E->>E: drena CommandQueue (comandos em voo)
  E->>E: encerra sessão (endReason=app-exit); unsent.add
  E->>S: commitFocus(reason=shutdown) [aguarda até 2 s]
  alt concluído
    S-->>E: persisted=true
    E-->>A: ShutdownResult{persisted:true}
  else timeout ou falha
    S-->>E: persisted=false ou pendente
    E-->>A: ShutdownResult{persisted:false}
    Note over A,E: último checkpoint limita a perda a 30 s
  end
  A->>S: close() [bootstrap, timeout 2 s]
  S->>S: drena write queue; marca closed
```

- Fechar o app encerra a sessão; nenhum tempo é contado com o app fechado.
- O foco (`workItemId`, `pinnedAtUtc`) permanece no store; a sessão ativa e o checkpoint são removidos no commit de encerramento.
- `shutdown` é idempotente: a segunda chamada devolve o mesmo resultado e não cria sessão.
- O `FocusEngine` não fecha o `LocalStore`: o bootstrap aguarda `close()` por até 2 s depois de receber o `ShutdownResult`. Se o `close()` estourar, o processo é encerrado e o próximo início recupera do checkpoint.
- Em `powerMonitor.on('shutdown')` do Windows, o bootstrap pode chamar `event.preventDefault()` uma vez, executar este fluxo e então encerrar. O orçamento total de 2 s evita bloquear o desligamento do sistema; se estourar, o app encerra e o próximo início recupera do checkpoint.

### 8.6 Store somente leitura

```mermaid
sequenceDiagram
  participant E as FocusEngine
  participant S as FocusStorePort
  E->>S: commitFocus(...)
  S-->>E: persisted=false, mode=read-only, warning
  E->>E: mantém estado em memória; emite warning uma vez
  E->>E: continua ticks e trocas normalmente
  Note over E,S: o store tenta retry local com backoff; não é retry de rede
  E->>S: próximo commit inclui todas as sessões não persistidas
```

O foco nunca é bloqueado por falha de disco. Se o store voltar a escrever, o próximo commit persiste o estado corrente e todas as sessões pendentes; o aviso de leitura é limpo na UI do app (fase 2/3).

### 8.7 Troca de escopo (organização ou projeto)

```mermaid
sequenceDiagram
  participant O as Orquestração de Settings (fase 3)
  participant E as FocusEngine
  participant S as FocusStorePort
  O->>O: verifica store.status().mode == read-write
  O->>E: clearForScopeChange()
  E->>E: encerra sessão (endReason=scope-change); totals.add; unsent.add
  E->>E: limpa focus/active/checkpoint no candidato
  E->>S: commitFocus({focus:null, reason=scope-change})
  alt stateWritten=true
    S-->>E: state.json durável (outbox pode estar pendente)
    E->>E: publica snapshot vazio
    E-->>O: cleared=true
    O->>O: chama LocalStore.changeProject ou initialize
  else stateWritten=false
    S-->>E: nada foi gravado
    E->>E: restaura foco/sessão/relógio anteriores
    E-->>O: cleared=false + warning
    O->>O: aborta a troca de escopo; mostra erro
  end
```

- A sessão em andamento é registrada com `endReason: 'scope-change'`; o histórico não perde o tempo.
- O motor não decide o novo escopo; apenas encerra o foco antes da troca. A ordem é obrigatória para evitar que um commit tardio regrave o foco antigo.
- **Falha parcial:** se `stateWritten=true` mas o append de sessões falhou (`persisted=false`), o registro está no outbox durável e a troca pode prosseguir; `store.outbox.pending` fica para o próximo flush. Se `stateWritten=false`, nada foi gravado; o motor restaura o foco e a sessão, o relógio continua e a troca é abortada.
- Se a orquestração chamar `initialize`/`changeProject` mesmo com `cleared=false`, o Persistence limpa o foco no arquivo, mas o motor continuaria com a sessão antiga em memória; a ordem e a checagem de `cleared` são obrigatórias.

## 9. Algoritmos

### 9.1 Relógio de sessão

```
elapsed(nowMono):
  total = accumulatedMs
  if segmentStartedAtMono != null:
    delta = max(0, nowMono - segmentStartedAtMono)
    total += delta
  return total

suspend(nowMono):
  if segmentStartedAtMono != null:
    accumulatedMs += max(0, nowMono - segmentStartedAtMono)
    segmentStartedAtMono = null
  return accumulatedMs

resume(nowMono):
  if segmentStartedAtMono == null:
    segmentStartedAtMono = nowMono
```

- **Complexidade:** O(1) por operação.
- **Casos de borda:** delta negativo (proteção contra relógio não monotônico) vira 0 e é logado; `resume` duplicado não abre dois segmentos; `suspend` duplicado não soma duas vezes.
- **Critério de parada:** nenhum loop; a sessão termina por evento explícito.

### 9.2 Troca de foco

```
select(id, commandId):
  validar id inteiro positivo seguro
  se closing: erro FOCUS_SHUTTING_DOWN
  queue.run:
    se focus?.workItemId == id:
      return {changed:false, snapshot: snapshotAtual}
    agoraMono = clock.nowMonoMs()
    agoraUtc = clock.nowUtc()
    se sessão ativa:
      duracao = round(clock.elapsed(agoraMono))
      registro = {id, workItemId, startedAtUtc, endedAtUtc: agoraUtc,
                  durationMs: duracao, endReason:'switch'}
      totals.add(registro); unsent.set(registro.id, registro)
    focus = {workItemId:id, pinnedAtUtc:agoraUtc,
             activeSession:{id:uuid(), workItemId:id, startedAtUtc:agoraUtc},
             checkpoint:{sessionId, workItemId:id, atUtc:agoraUtc,
                         elapsedMs:0, suspended:false}}
    clock = new ActiveSessionClock().start(agoraMono)
    suspended = false; garantirTimers()
    snapshot = publicarSnapshot()
    emitir sessionStarted(cause='select')
    outcome = commitComOrcamento(focus, unsent, 'select', 200ms)
    se outcome.persisted: unsent limpa os ids incluídos
    return {changed:true, snapshot, persistence: ...}
```

- **Complexidade:** O(1) em memória; a escrita do histórico é O(n) no número de sessões (ver [persistence.md §9.3](./persistence.md#93-outbox-de-sessões)).
- **Casos de borda:** troca durante suspensão (não ocorre por input humano, mas se ocorrer, a nova sessão começa `running`); troca com store read-only (foco muda, aviso); troca com commit pendente (a próxima escrita deduplica).
- **Critério de parada:** o comando termina após o commit ou após o orçamento de 200 ms; o commit pendente não é cancelado.

### 9.3 Recuperação

```
restore(input):
  totals.load(input.sessions)
  se focus == null:
    se active != null: reparar/descartar; logar
    return {restored:null}
  sinteticas = []
  se focus.activeSession != null:
    se sessions contém active.id:
      // já commitada; nada a sintetizar
    senão se checkpoint coerente e elapsed >= 1000:
      registro = {id:active.id, workItemId:active.workItemId,
                  startedAtUtc:active.startedAtUtc,
                  endedAtUtc:checkpoint.atUtc,
                  durationMs:checkpoint.elapsedMs,
                  endReason:'crash-recovery'}
      sinteticas.push(registro); totals.add(registro)
    senão:
      discardedMs = checkpoint?.elapsedMs ?? 0
      logar FOCUS_RECOVERY_REPAIRED/FOCUS_SESSION_DISCARDED
    focus.activeSession = null; focus.checkpoint = null
  iniciarNovaSessao(focus.workItemId, preservar pinnedAtUtc)
  publicarSnapshot()
  emitir sessionStarted(cause='restore')
  commitComOrcamento(focus, sinteticas, 'recovery', 500ms)
```

- **Complexidade:** O(n) para `totals.load`, O(1) para a recuperação.
- **Casos de borda:** sessão commitada mas ativo não limpo; checkpoint de outra sessão; foco nulo com ativo; store read-only na recuperação.
- **Critério de parada:** sempre inicia uma nova sessão para o foco restaurado, ou retorna vazio.

### 9.4 Totais

```
load(sessions): reset; for s in sessions: add(s)
add(s): if seen.add(s.id): byWorkItem[s.workItemId] += s.durationMs
totalFor(id, activeElapsed = 0): (byWorkItem[id] ?? 0) + activeElapsed
project(ids): [{workItemId:id, totalMs:totalFor(id, id==foco?elapsed:0)}]
```

- **Complexidade:** carga O(n); consulta O(1); projeção O(k) para k IDs.
- **Casos de borda:** sessão duplicada não soma duas vezes; duração negativa já foi descartada na validação; overflow é limitado a `Number.MAX_SAFE_INTEGER` com log de anomalia.
- **Critério de parada:** todos os IDs solicitados recebem uma entrada, mesmo com total 0.

### 9.5 Checkpoint

```
checkpoint(reason):
  queue.run:
    se não há sessão ativa: return
    elapsed = round(clock.elapsed(nowMono))
    focus.checkpoint = {sessionId, workItemId, atUtc:nowUtc,
                        elapsedMs:elapsed, suspended}
    commitComOrcamento(focus, unsent, reason, 500ms)
```

- **Complexidade:** O(1) em memória + escrita pequena do `state.json`.
- **Casos de borda:** checkpoint durante suspensão (elapsed congelado); checkpoint atrasado pelo event loop (usa o instante de execução, não o agendado); checkpoint concorrente com troca (a fila serializa e o checkpoint enxerga a sessão corrente).
- **Critério de parada:** um checkpoint por disparo; sem retry em loop.

### 9.6 Limpeza por troca de escopo

```
clearForScopeChange():
  queue.run:
    se focus == null: return {cleared:true, persisted:true}
    snapshot = estadoAtual(focus, clock, suspended)
    agoraMono = clock.nowMonoMs(); agoraUtc = clock.nowUtc()
    registro = {id, workItemId, startedAtUtc, endedAtUtc: agoraUtc,
                durationMs: round(clock.elapsed(agoraMono)),
                endReason:'scope-change'}
    unsent.set(registro.id, registro)
    parar timers; focus = null; clock = null; suspended = false
    outcome = commitSemOrcamento(null, unsent, 'scope-change')
    se outcome.stateWritten:
      totals.add(registro)
      publicarSnapshot()          # foco vazio
      se outcome.persisted: unsent.delete(registro.id)
      return {cleared:true, persisted:outcome.persisted, warning:outcome.warning}
    senão:
      restaurar(snapshot)         # foco, clock e suspended
      unsent.delete(registro.id)
      publicarSnapshot()          # estado anterior
      return {cleared:false, persisted:false, warning:outcome.warning}
```

- **Complexidade:** O(1) em memória + escrita de uma sessão no histórico.
- **Casos de borda:** sem foco (no-op); `stateWritten=true` com append pendente (troca prossegue; outbox flush depois; a sessão entra em `totals` uma única vez e permanece em `unsent` até o append); `stateWritten=false` (motor restaura o foco; troca abortada); chamada durante suspensão (a sessão é encerrada com o tempo congelado).
- **Critério de parada:** `cleared=true` apenas quando o `state.json` com o foco limpo está durável.

## 10. Tratamento de erros

| Classe de erro | Detecção | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| `workItemId` inválido | Validação síncrona em `select` | `FOCUS_INVALID_WORK_ITEM`; nenhum estado alterado | Não | `warn` | Não |
| `select` antes de `restore` | Flag `restored` | `FOCUS_NOT_RESTORED`; erro de programação | Não | `error` | Sim (bug) |
| `restore` duplicado | Flag `restored` | `FOCUS_ALREADY_RESTORED` | Não | `error` | Sim (bug) |
| Comando após `shutdown` | Flag `closing` | `FOCUS_SHUTTING_DOWN`/`FOCUS_ENGINE_CLOSED` | Não | `warn` | Não |
| Checkpoint incoerente na carga | Validação de `activeSession`/`checkpoint` | Descarta checkpoint, repara em memória, emite `FOCUS_RECOVERY_REPAIRED` | Não | `warn` | Não |
| Sessão recuperada < 1 s | `elapsedMs` do checkpoint | Descarta sessão, emite `FOCUS_SESSION_DISCARDED` | Não | `info` | Não |
| Store somente leitura | `CommitOutcome.mode` | Mantém estado em memória, emite `FOCUS_STORE_READ_ONLY` uma vez | Retry local do store, não do engine | `warn` | Não |
| Commit excedeu 200 ms | Corrida com timeout | Retorna `persistence=pending`; commit continua | Próximo commit inclui `unsent` | `warn` | Não |
| Commit falhou | `CommitOutcome.persisted=false` | Mantém `unsent`, emite `FOCUS_CHECKPOINT_FAILED`/`FOCUS_STORE_READ_ONLY` | Próximo commit | `error` | Não |
| `clearForScopeChange` sem `stateWritten` | `CommitOutcome.stateWritten=false` | Restaura foco/sessão; `cleared=false`; orquestração aborta | Não | `error` | Não |
| Suspensão sem sessão ativa | `suspend()` | No-op | Não | `debug` | Não |
| Retomada sem suspensão | `resume()` | No-op + aviso `FOCUS_CLOCK_ANOMALY` | Não | `warn` | Não |
| Intervalo de tick > 5 s | Comparação no tick | Tempo continua pelo monotônico; loga | Não | `warn` | Não |
| Relógio monotônico com delta negativo | `ActiveSessionClock` | Clampa em 0; loga | Não | `warn` | Não |
| Listener de evento lança | `try/catch` no emit | Isola falha; timer continua | Não | `error` | Não |
| Shutdown não conclui em 2 s | Timeout do commit/close no encerramento | Encerra mesmo assim; próximo início recupera do checkpoint | Não | `error` | Não |

## 11. Concorrência e consistência

- **Fila única.** `select`, `suspend`, `resume`, `checkpoint` e `shutdown` passam por `CommandQueue`. Não há locks de SO; a serialização é uma cadeia de promises.
- **Leituras sem fila.** `snapshot()` e `totalsFor()` leem o estado consolidado de forma síncrona. Como o Node é single-threaded e as mutações são atômicas dentro de uma task da fila, não há leitura de estado intermediário.
- **Timers não mutam.** O tick lê o relógio e publica; o checkpoint entra na fila. Um checkpoint agendado para a sessão antiga que executa depois de uma troca faz checkpoint da sessão nova (ele lê o estado no momento da execução).
- **Orçamento de persistência.** A troca publica o snapshot antes do commit. O commit é aguardado por no máximo 200 ms; se estourar, a resposta é `pending` e o commit segue no write queue do store. `unsent` permanece até a confirmação; qualquer commit posterior o inclui, e o store deduplica por UUID.
- **Ordem de eventos.** Para cada mudança: (1) mutação em memória, (2) `snapshot`, (3) `sessionStarted` (quando aplicável), (4) commit. `sessionStarted` nunca é emitido para um no-op.
- **Revisão de snapshot.** `revision` incrementa a cada publicação. A UI descarta revisões menores ou iguais. Ticks usam `sessionId` para descartar atrasos.
- **Encerramento.** `shutdown` marca `closing` antes de entrar na fila; comandos novos são rejeitados, os já enfileirados terminam, o último encerra a sessão. O `flush` tem timeout de 2 s.
- **Instância única.** O engine assume que só há um processo escrevendo. A garantia é de `window-shortcut-manager.md` (fase 3); o Persistence falha fechado se a exclusividade não for confirmada.
- **Rede.** Nenhuma chamada de rede cruza o caminho do timer. O listener de `sessionStarted` que fala com o Azure (fase 2) é assíncrono e não é awaited.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_CHECKPOINT_INTERVAL_MS` | `30000` | Não | Não | Intervalo do checkpoint periódico |
| `AWA_TICK_INTERVAL_MS` | `1000` | Não | Não | Intervalo do evento `focus:tick` |
| `AWA_SELECT_PERSIST_BUDGET_MS` | `200` | Não | Não | Tempo máximo que `select` aguarda o commit antes de responder `pending` |
| `AWA_POWER_PERSIST_BUDGET_MS` | `500` | Não | Não | Tempo máximo de espera no checkpoint de suspensão/retomada |
| `AWA_SHUTDOWN_FLUSH_TIMEOUT_MS` | `2000` | Não | Não | Orçamento total do encerramento |
| `AWA_RECOVERY_MIN_SESSION_MS` | `1000` | Não | Não | Sessão de crash abaixo disso é descartada |
| `AWA_TICK_GAP_WARN_MS` | `5000` | Não | Não | Gap entre ticks que gera aviso de event loop bloqueado |

Todas são constantes de build ou overrides de teste; nenhuma é configurável pelo usuário na v1. Nenhuma é segredo.

## 13. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `focus.restore.completed` | `info` | `restoredWorkItemId`, `recoveredCrash`, `synthesizedSessionId`, `discardedMs`, `storeMode`, `durationMs` | Fim da restauração |
| `focus.session.started` | `info` | `sessionId`, `workItemId`, `cause`, `commandId` | Nova sessão (select/restore) |
| `focus.session.ended` | `info` | `sessionId`, `workItemId`, `durationMs`, `endReason`, `commandId` | Troca ou encerramento |
| `focus.select.noop` | `debug` | `workItemId`, `commandId` | Seleção da task já em foco |
| `focus.select.slow` | `warn` | `commandId`, `durationMs` | `select` acima de 200 ms |
| `focus.checkpoint.written` | `debug` | `sessionId`, `elapsedMs`, `reason`, `durationMs` | Checkpoint concluído |
| `focus.checkpoint.failed` | `warn` | `sessionId`, `code`, `reason` | Commit falhou ou ficou pendente |
| `focus.suspend` | `info` | `sessionId`, `elapsedMs` | Suspensão do Windows |
| `focus.resume` | `info` | `sessionId`, `elapsedMs` | Retomada |
| `focus.recovery.repaired` | `warn` | `rule`, `workItemId`, `discardedMs` | Invariante F-2/F-3/F-4 violada na carga |
| `focus.session.discarded` | `info` | `sessionId`, `workItemId`, `elapsedMs` | Sessão de crash < 1 s descartada |
| `focus.clock.anomaly` | `warn` | `monoDeltaMs`, `wallDeltaMs` | Delta negativo ou gap anômalo |
| `focus.shutdown.completed` | `info` | `endedSessionId`, `durationMs`, `persisted` | Fim do encerramento |
| `focus.scopeChange.cleared` | `info` | `endedSessionId`, `durationMs`, `persisted` | Troca de escopo autorizada |
| `focus.scopeChange.reverted` | `warn` | `workItemId`, `code` | `state.json` não gravado; foco restaurado |

**Métricas:** não há telemetria nem métrica exportada (NFR-6). NFR-1 e NFR-3 são verificados por testes e pelos logs `focus.select.slow`/`focus.restore.completed` durante o desenvolvimento. Uma futura tela de diagnóstico pode ler contadores em memória, mas isso não faz parte da v1.

**Traces:** não há tracing distribuído. A correlação é feita por `commandId` (interação do usuário) e `sessionId` (timer e persistência). O `commandId` nasce na IPC (fase 2) e é propagado ao `FocusCommit`.

**Diagnóstico das falhas previstas:**

- Tempo errado após crash → `focus.recovery.repaired`/`focus.session.discarded` mostram a regra e os ms descartados.
- Timer não anda → `focus.suspend`/`focus.resume` e `focus.tick` ausentes; verificar `suspended`.
- Troca lenta → `focus.select.slow` com `durationMs` e `persistence`.
- Perda de histórico → `store.outbox.pending` do Persistence, correlacionado por `sessionId`.

## 14. Testabilidade

**Seams e fakes:**

- `Clock` → `FakeClock` com avanço de mono e parede independentes, salto de NTP e congelamento.
- `TimerPort` → `FakeTimerPort` que registra callbacks e permite dispará-los manualmente.
- `FocusStorePort` → `InMemoryFocusStore` com injeção de modo read-only, falha e atraso por commit.
- `Logger` → `RecordingLogger` que captura eventos e campos para asserções.
- Persistence real → `LocalStore` em diretório temporário, para o contract test do port.

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Primeira seleção | Nova sessão, snapshot, sessão `Running` |
| 2 | Selecionar a mesma task | `changed=false`, nenhum commit, nenhum `sessionStarted` |
| 3 | Troca simples | Sessão anterior `switch` com duração exata; nova começa |
| 4 | 10 trocas concorrentes | Fila serializa; uma sessão ativa; sem sobreposição |
| 5 | Suspender | `elapsed` congela; ticks param; checkpoint `suspended=true` |
| 6 | Retomar | Novo segmento; tempo suspenso não conta |
| 7 | Lock/unlock | Nenhum efeito no timer |
| 8 | Shutdown | Sessão `app-exit`; foco preservado; ativo/checkpoint limpos |
| 9 | Crash com checkpoint de 15 min | Sessão sintética de 15 min; nova sessão começa agora |
| 10 | Crash antes do primeiro checkpoint (0 ms) | Sessão descartada; nova começa |
| 11 | Sessão já commitada e ativo não limpo | Sem duplicata; apenas limpa |
| 12 | Checkpoint de outra sessão | Checkpoint descartado; reparo logado |
| 13 | Store read-only | Foco muda; `persistence=read-only`; aviso; timer continua |
| 14 | Commit pendente > 200 ms | Resposta `pending`; commit conclui; sem perda |
| 15 | 24 h simuladas | `elapsed == 86_400_000`; total igual à soma |
| 16 | 48 h com 8 h de suspensão | `elapsed == 40 h` |
| 17 | Mudança de horário de parede | Duração mono inalterada; sessão aceita |
| 18 | 10 mil sessões | Carga e totais dentro do limite de NFR-3 |
| 19 | Duplicata de sessão | Somada uma única vez |
| 20 | Shutdown com commit lento | Retorna no timeout; recuperação usa checkpoint |
| 21 | `workItemId` inválido | `FOCUS_INVALID_WORK_ITEM`; estado intacto |
| 22 | `select` após `shutdown` | `FOCUS_SHUTTING_DOWN`; nenhuma sessão criada |
| 23 | `restore` duplicado | `FOCUS_ALREADY_RESTORED` |
| 24 | Listener lança | Timer continua; erro logado |
| 25 | Troca de escopo com sessão ativa e store saudável | Sessão `scope-change`; foco limpo; snapshot vazio; `cleared=true` |
| 26 | Troca de escopo sem foco | No-op; `cleared=true`; nenhuma escrita |
| 27 | Troca de escopo com `stateWritten=false` | Motor restaura foco e sessão; `cleared=false`; troca abortada |
| 28 | Troca de escopo com append pendente (`stateWritten=true`, `persisted=false`) | `cleared=true`; outbox durável; troca pode prosseguir |

**Testes de propriedade (determinísticos, PRNG com semente):**

- `sum(session.durationMs por work item) == totalFor(workItemId)`.
- Enquanto `Running`, `elapsed(t2) >= elapsed(t1)` para `t2 > t1`.
- Nunca existe mais de uma sessão `Running`/`Suspended` no estado.
- Toda sessão encerrada tem `endReason` válido e `durationMs >= 0`.
- O total nunca diminui após uma sessão ser adicionada.

**Contract tests:** a suíte de `FocusStorePort` roda contra `InMemoryFocusStore` e `LocalStore`; cobre commit, deduplicação, read-only, outbox e recuperação. O fake só é aceito se passar a mesma suíte.

**Performance:** com 10 mil sessões e 500 work items, `restore` ≤ 150 ms (p95 de 20 execuções) e `select` ≤ 200 ms com store local. Medir com `performance.now()` no teste, não no código de produção.

**Privacidade:** os logs capturados por `RecordingLogger` são varridos por `title`, `description`, `acceptance`, `pat` e pelo valor do PAT de teste. Nenhum campo pode aparecer.

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-4 — timer exclusivo, acumulado, sem edição | `FocusEngine`, `ActiveSessionClock`, `FocusTotals` | `focus:select`, `focus:snapshot`, `focus:tick` | 1, 3, 5, 6, 15, 16 |
| FR-4 — fechar o app encerra a sessão | `FocusEngine.shutdown` | `FocusCommit(reason=shutdown)` | 8, 20 |
| FR-9 — uma única task em foco | `FocusEngine`, `CommandQueue` | `focus:select` | 2, 4, 22 |
| FR-5 — evento para o Gateway | `FocusEngine` | `sessionStarted` | 1, 3 |
| FR-6 — persistir foco e tempos | `FocusStorePort` | `commitFocus` | 8, 9, 10, 11, 19 |
| NFR-1 — troca ≤ 200 ms | `FocusEngine`, snapshot imediato | `focus:select` | 3, 4, 14, performance |
| NFR-3 — restauração ≤ 3 s | `FocusEngine.restore` | `FocusCommit(reason=recovery)` | 9, 18, performance |
| NFR-7 — erro ≤ 1 s/dia, perda ≤ 30 s | `ActiveSessionClock`, checkpoint | `focus:tick`, `FocusCommit` | 5, 6, 9, 10, 15, 16, 17 |
| NFR-7 — instância única | Fase 3 | `window-shortcut-manager.md` | Gate da fase 3 |
| NFR-9 — contratos tipados e testáveis | `ports.ts`, `src/shared/domain/focus.ts` | Tipos exportados | Cobertura e contract tests |
| NFR-5/NFR-6 — sem PII em logs | `Logger` | Eventos da §13 | Varredura de privacidade |
| FR-8 — aviso de degradação | `FocusEngine` | `focus:warning` | 13, 14 |
| FR-10 — troca de escopo | `FocusEngine.clearForScopeChange` | `FocusCommit(reason=scope-change)` | 25, 26, 27, 28 |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Decisões deliberadamente adiadas, com dono:

- Valor do atalho global padrão — `window-shortcut-manager.md` (fase 3). O schema já reserva a chave.
- Indicação visual de sessão suspensa — `ui.md` (fase 3). O snapshot já expõe `suspended`.
- Exibição do acumulado na lista de tasks — `ui.md` (fase 3). `focus:totals` já existe.
- Validação do evento `powerMonitor.on('shutdown')` em Windows real — gate de implementação da fase 1.
- Biblioteca do Credential Manager — `secret-store.md` (fase 2).
- Tratamento da pendência de transição ao restaurar — `azure-devops-gateway.md` (fase 2); o evento `sessionStarted` distingue `select` de `restore`.
- Texto e confirmação da troca de organização/projeto — `ui.md` (fase 3); o contrato `clearForScopeChange` e a ordem “foco antes do escopo” já estão fixados.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado e do timer | Accepted | Engine no main; renderers sem estado de negócio (§4, §11) |
| [0005](../../adr/0005-store-local-em-json-atomico.md) | Store local em JSON versionado com escrita atômica | Accepted | `FocusStorePort` e outbox de sessões (§4.1, §5.7) |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Nenhum segredo no engine, nos logs ou no store (§2, §13) |
| [0007](../../adr/0007-transicao-de-estado-por-categoria.md) | Transição de estado por categoria | Accepted | `sessionStarted` com `cause` distinto; sem escrita automática no restore (§5.5) |
| [0008](../../adr/0008-semantica-do-timer-de-foco.md) | Semântica do timer de foco | Accepted | Relógio monotônico, suspensão pausa, lock não pausa, checkpoint de 30 s (§7.2, §8.3, §9.1) |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | Paths de `userData` e build (README §2.1) |
