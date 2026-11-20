# LOW-LEVEL DESIGN (LLD): Logger

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Baseline compartilhado:** [README](./README.md)
> **Depende de:** [Persistence](./persistence.md)

## 1. Escopo e baseline

Este documento cobre o componente **Logger**: log local rotativo do processo principal, com formato estruturado, redação central de segredos e conteúdo sensível, correlação por comando/sessão/requisição e retenção limitada.

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| NFR-5 | Redação de PAT, headers, títulos, descrições e corpos; nenhum segredo em arquivo |
| NFR-6 | Sem telemetria; log estritamente local |
| NFR-9 | Diagnóstico de falhas dos módulos críticos com eventos padronizados |
| HLD §6 | Retenção de 7 dias ou 3 arquivos de 5 MB |
| HLD §9 | Marcos de startup, latência, chamadas e erros anexáveis a uma issue interna |

**Critérios de aceite:**

1. Todo evento de log é uma linha JSON válida com `ts`, `level`, `event` e `fields`.
2. O PAT, o header `Authorization`, títulos, descrições e critérios de aceite nunca aparecem no arquivo.
3. A rotação mantém no máximo 3 arquivos de 5 MB e remove arquivos com mais de 7 dias.
4. Falha de escrita no log nunca derruba, bloqueia ou atrasa o timer; o app continua e o erro vai para `stderr` uma vez.
5. A fila não cresce sem limite; em sobrecarga, `debug`/`info` são descartados e `warn`/`error` são preservados, com contagem.
6. O log é escrito de forma assíncrona; o caminho do foco não faz I/O de log síncrono.
7. `flush`/`close` no encerramento termina em ≤ 1 s.
8. Nenhum evento registra o conteúdo de um work item ou o corpo de uma resposta HTTP.

**Fora do escopo:**

- UI de visualização de logs (não existe na v1).
- Telemetria, envio remoto ou crash reporting.
- Logs do renderer. Erros não tratados do renderer serão encaminhados à IPC na fase 3 e registrados pelo main; o Logger não roda no renderer.
- Rotação de logs de outros processos do Electron.

## 2. Convenções

- `src/main/logging` não importa Electron; recebe `LogFileSystemPort`, `Clock` e `LogPaths` por injeção.
- A interface `Logger` é a do baseline ([README §2.8](./README.md#28-logging)); o Logger concreto adiciona `child`, `registerSecret`, `flush` e `close`.
- **Taxonomia:** eventos em inglês, em `domain.action`, minúsculos, sem espaços; `_` é aceito dentro de um segmento para eventos internos documentados, como `log.invalid_event`. Campos primitivos (`string | number | boolean | null`).
- Nenhuma interpolação de conteúdo de work item; nada de `console.log` no código de produção.
- O Logger é síncrono na chamada (enfileira) e assíncrono na escrita. Nunca lança para o chamador.
- Redação é central e obrigatória; o chamador não decide o que é seguro.
- O arquivo é JSONL (uma linha JSON por registro), UTF-8, sem BOM.
- Arquivos de log não são dados do usuário: a retenção pode removê-los (diferente do store, que usa quarentena).

## 3. Estrutura de módulos

```text
src/main/logging/
├── logger.ts             # fachada Logger, child e níveis
├── log-record.ts         # schema e serialização do registro
├── redactor.ts           # denylist, redação de valores e truncamento
├── log-sink.ts           # porta LogSink
├── file-log-sink.ts      # escrita assíncrona, rotação e retenção
├── memory-log-sink.ts    # sink de teste
├── log-queue.ts          # fila limitada, backpressure e flush
└── log-paths.ts          # diretório e nomes dos arquivos
src/shared/contracts/logging.ts  # tipos de evento e campos compartilhados (sem segredo)
```

| Módulo | Propósito |
|---|---|
| `logger.ts` | Implementa `Logger`; aplica nível, child context e encaminha ao sink |
| `log-record.ts` | Valida/normaliza o registro e serializa JSONL |
| `redactor.ts` | Remove chaves proibidas, substitui segredos registrados e trunca valores |
| `log-sink.ts` | Porta de destino (arquivo, memória ou no-op) |
| `file-log-sink.ts` | Append em lote, rotação de 5 MB, retenção de 7 dias e fallback para `stderr` |
| `memory-log-sink.ts` | Captura registros para testes |
| `log-queue.ts` | Fila limitada com descarte por nível e `flush` |
| `log-paths.ts` | `userData/logs/awa.log`, `awa.1.log`, `awa.2.log` |

**Novo versus reutilizado:** todo o módulo é novo. Reutiliza `Clock` e o padrão de portas da fase 1; a porta de arquivo é própria (`LogFileSystemPort`), porque o log é append-only e não usa escrita atômica.

## 4. Classes e módulos

```mermaid
classDiagram
  class Logger {
    -level: LogLevel
    -context: LogFields
    -sink: LogSink
    -redactor: Redactor
    +debug(event, fields) void
    +info(event, fields) void
    +warn(event, fields) void
    +error(event, fields) void
    +child(fields) Logger
    +registerSecret(value) void
    +flush() Promise~void~
    +close() Promise~void~
  }
  class LogSink {
    <<interface>>
    +write(record) void
    +flush() Promise~void~
    +close() Promise~void~
  }
  class FileLogSink {
    -queue: LogQueue
    -path: string
    -maxBytes: number
    -maxFiles: number
    -retentionDays: number
    +write(record) void
    +flush() Promise~void~
    +close() Promise~void~
    -rotate() Promise~void~
    -prune() Promise~void~
  }
  class LogQueue {
    -items: LogRecord[]
    -max: number
    -dropped: number
    +push(record) void
    +drain() Promise~void~
    +close() Promise~void~
  }
  class Redactor {
    -secrets: Set~string~
    +register(value) void
    +redact(fields) LogFields
  }
  class MemoryLogSink {
    -records: LogRecord[]
  }
  Logger --> LogSink
  Logger --> Redactor
  FileLogSink --> LogQueue
  FileLogSink --> LogFileSystemPort
  FileLogSink --> Clock
  MemoryLogSink ..|> LogSink
  FileLogSink ..|> LogSink
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `Logger` | API de logging, níveis e contexto | Facade | NFR-5, NFR-9 |
| `LogSink` | Destino plugável | Port | NFR-9 |
| `FileLogSink` | Escrita, rotação, retenção e fallback | Adapter | NFR-5, HLD §6 |
| `LogQueue` | Backpressure e flush | Producer/Consumer | NFR-5 |
| `Redactor` | Redação central | Interceptor | NFR-5 |
| `MemoryLogSink` | Captura em testes | Test double | NFR-9 |

### 4.1 Porta de arquivo

```ts
export interface LogFileStat {
  size: number;
  mtimeMs: number;
}

export interface LogFileSystemPort {
  appendFile(path: string, data: string): Promise<void>;
  stat(path: string): Promise<LogFileStat>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  mkdir(path: string, options: { recursive: true }): Promise<void>;
  exists(path: string): Promise<boolean>;
}
```

O `NodeLogFileSystem` implementa a porta sobre `node:fs/promises`; o `FaultyLogFileSystem` de teste falha por operação/etapa. A porta é separada da `FileSystemPort` do store porque o log é append-only e não usa escrita atômica.

```ts
export interface LogPaths {
  dir: string;
  current: string;
  archived: readonly [string, string];
}

export interface LogRecord {
  ts: string;
  level: LogLevel;
  event: string;
  pid: number;
  appVersion: string;
  fields: LogFields;
  truncated?: boolean;
}
```

## 5. Contratos de API

### 5.1 `Logger` — contrato público

```ts
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
  /** Registra um valor para substituição por [REDACTED]. */
  registerSecret(value: string): void;
  flush(): Promise<void>;
  close(): Promise<void>;
}
```

- **Requisito:** NFR-5, NFR-9.
- **Auth:** apenas main; o renderer não recebe o Logger nem acesso ao arquivo.
- **Semântica:** `debug/info/warn/error` enfileiram um registro se o nível for habilitado. `child` herda nível/sink e mescla contexto; campos do filho sobrescrevem os do pai. `registerSecret` adiciona o valor ao redator. `flush` aguarda o sink; `close` faz flush e marca fechado.
- **Idempotência:** eventos repetidos são permitidos; não há deduplicação. `close` é idempotente.
- **Erros:** o chamador nunca recebe exceção. Falha de escrita é tratada pelo sink e reportada em `stderr`/evento interno.
- **Rate limit:** o Logger não impõe limite por evento; a fila e os níveis controlam o volume. Eventos de tick não são logados.
- **Versionamento:** contrato v1; o formato do arquivo é estável dentro da v1.

### 5.2 Registro de log

```json
{
  "ts": "2026-11-20T12:00:00.000Z",
  "level": "info",
  "event": "ado.refresh.succeeded",
  "pid": 12345,
  "appVersion": "1.0.0",
  "fields": {
    "durationMs": 120,
    "items": 42,
    "commandId": "01JD0Z3Q6K9V8Q4M2T7R5X1B8C"
  }
}
```

| Campo | Tipo | Obrigatório | Regra |
|---|---|---|---|
| `ts` | ISO UTC | Sim | `Clock.nowUtc()` no momento da chamada |
| `level` | enum | Sim | `debug`, `info`, `warn`, `error` |
| `event` | string | Sim | `^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$`, 1–96 chars |
| `pid` | int | Sim | `process.pid` |
| `appVersion` | string | Sim | Semver do `package.json` |
| `fields` | objeto | Sim | Apenas primitivos; após redação/truncamento |

- **Tamanho máximo por linha:** 8 KB depois da redação/truncamento. Linhas maiores são truncadas no campo `fields` e recebem `truncated: true` no topo.
- **Serialização:** `JSON.stringify` de um objeto com ordem estável; `undefined` é omitido; `null` é preservado.
- **Encoding:** UTF-8, sem BOM, terminado por `\n`.

### 5.3 Redação

| Regra | Exemplo | Resultado |
|---|---|---|
| Chave proibida | `pat`, `token`, `authorization`, `password`, `secret`, `credential`, `cookie`, `set-cookie` | Campo removido |
| Conteúdo de work item | `title`, `description`, `acceptance`, `acceptanceCriteria`, `body`, `requestBody`, `responseBody` | Campo removido |
| Stack | `stack` | Campo removido do arquivo; usar `errorName`, `errorCode`, `errorMessage` |
| Segredo registrado | Valor do PAT em qualquer string | `[REDACTED]` |
| Header Basic/Bearer | `Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==` | `[REDACTED]` |
| String longa | > 2048 chars | Truncada com `…[truncated]` |
| Tipo inválido | função, objeto, array | Campo removido; contador `invalidFields` |

- A denylist é comparada em minúsculas e ignora `_`/`-` (`acceptance_criteria` e `acceptanceCriteria` são equivalentes).
- O redator não tenta adivinhar títulos; a proteção é a denylist + a disciplina de eventos. Testes de privacidade varrem o arquivo.
- O PAT é registrado pelo `SecretStore` (`registerSecret`); o Logger nunca o escreve, apenas o usa para substituição em memória.

## 6. Modelo de dados

Não há entidade de negócio. O Logger mantém arquivos de texto e uma fila em memória.

| Arquivo | Conteúdo | Limite | Retenção |
|---|---|---|---|
| `awa.log` | Registros correntes (JSONL) | 5 MB | 7 dias / rotação |
| `awa.1.log` | Arquivo anterior | 5 MB | 7 dias / rotação |
| `awa.2.log` | Arquivo mais antigo | 5 MB | 7 dias / rotação |

- **Total máximo:** 3 arquivos × 5 MB = 15 MB (HLD §6).
- **Rotação:** antes de uma escrita que ultrapassaria 5 MB, `awa.2.log` é removido, `awa.1.log` → `awa.2.log`, `awa.log` → `awa.1.log`, e um novo `awa.log` é aberto.
- **Retenção:** no startup e após cada rotação, arquivos `awa*.log` com `mtime` anterior a 7 dias são removidos, exceto o corrente.
- **Partição:** por usuário do Windows, em `userData/logs`; sem sincronização.
- **Privacidade:** nenhum título, descrição, critério, PAT ou corpo de resposta. O nome da organização pode aparecer em `scopeKey`; é metadado de negócio, não segredo.
- **Migração:** não há schema persistido de log; formatos antigos podem ser lidos por ferramentas de inspeção, mas o app não os interpreta.

## 7. Máquinas de estado

### 7.1 Ciclo do Logger

```mermaid
stateDiagram-v2
  [*] --> Open
  Open --> Rotating: limite de 5 MB
  Rotating --> Open: rotação ok
  Rotating --> Degraded: rotação falhou
  Open --> Degraded: diretório/arquivo indisponível
  Degraded --> Open: nova tentativa bem-sucedida
  Open --> Closing: close()
  Degraded --> Closing: close()
  Closing --> [*]
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Open` | escrita | `Open` | Não | Enfileira |
| `Open` | limite de bytes | `Rotating` | Não | Rotaciona antes de escrever |
| `Open` | falha de escrita | `Degraded` | Não | `stderr` uma vez; continua sem arquivo |
| `Degraded` | nova escrita | `Degraded` | Não | Tenta; se falhar, descarta com contador |
| `Degraded` | escrita ok | `Open` | Não | Retoma |
| `Closing` | escrita | — | Sim | Descarta; não reabre |

### 7.2 Fila

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> Filling: push
  Filling --> Flushing: flush/limite de lote
  Flushing --> Empty: drenou
  Filling --> Overflow: max itens
  Overflow --> Filling: descarta low severity
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Filling` | `push` | `Filling` | Não | Adiciona |
| `Filling` | tamanho = max | `Overflow` | Não | Descarta `debug`/`info` mais antigos |
| `Overflow` | `push` warn/error | `Overflow` | Não | Mantém, descarta low severity |
| `Flushing` | drenou | `Empty` | Não | Resolve `flush` |
| `Closing` | `push` | — | Sim | Descarta; incrementa `dropped` |

## 8. Fluxos detalhados

### 8.1 Escrita normal

```mermaid
sequenceDiagram
  participant C as Chamador
  participant L as Logger
  participant R as Redactor
  participant Q as LogQueue
  participant F as FileLogSink
  C->>L: info(event, fields)
  L->>L: nível habilitado?
  L->>R: redact(fields + contexto)
  R-->>L: fields seguros
  L->>Q: push(record)
  Q->>F: write em lote (assíncrono)
  F->>F: append no awa.log
```

- O chamador não espera o disco. `write` apenas enfileira; o sink drena em lotes de até 64 KB ou 100 ms.
- Se o nível não estiver habilitado, o Logger retorna antes de redigir/serializar (custo mínimo).

### 8.2 Rotação

```mermaid
sequenceDiagram
  participant F as FileLogSink
  participant FS as LogFileSystemPort
  F->>FS: stat(awa.log)
  alt size + linha > 5 MB
    F->>FS: unlink(awa.2.log) (se existir)
    F->>FS: rename(awa.1.log, awa.2.log)
    F->>FS: rename(awa.log, awa.1.log)
    F->>FS: open(awa.log, 'a')
    F->>F: prune() por idade
  end
```

- A rotação é feita antes da escrita que ultrapassaria o limite; a linha não é dividida.
- Se qualquer rename falhar, o sink continua no arquivo atual (pode passar de 5 MB) e registra `log.rotate.failed` em `stderr`; a próxima tentativa ocorre no próximo lote.
- A poda remove `awa*.log` com mais de 7 dias, exceto o corrente. Falha de poda é logada, não bloqueia.

### 8.3 Falha de arquivo

```mermaid
sequenceDiagram
  participant F as FileLogSink
  participant FS as LogFileSystemPort
  participant E as stderr
  F->>FS: append
  alt EACCES/ENOSPC/EIO
    FS-->>F: erro
    F->>E: "awa logger disabled: <code>" (uma vez)
    F->>F: modo degraded; descarta registros
  end
```

O app continua; o timer, o foco e o store não dependem do log. O Logger nunca lança.

### 8.4 Encerramento

```mermaid
sequenceDiagram
  participant B as Bootstrap
  participant L as Logger
  participant F as FileLogSink
  B->>L: close()
  L->>F: flush()
  F->>F: drena fila e fecha arquivo
  alt > 1 s
    F-->>L: timeout
    L-->>B: retorna mesmo assim
  end
```

## 9. Algoritmos

### 9.1 Redação

```text
redact(fields, context):
  resultado = {}
  para cada (k, v) em merge(context, fields):
    se chaveProibida(k): continue
    se v == null: resultado[k] = null
    senão se typeof v in {string, number, boolean}:
      se string:
        v = substituirSegredos(v)
        v = substituirBasicBearer(v)
        v = truncar(v, 2048)
      resultado[k] = v
    senão:
      invalidFields++
  se JSON.stringify(resultado).length > 8192: truncar fields e marcar truncated
  return resultado
```

- **Complexidade:** O(k · s), k = campos, s = segredos registrados (≤ 5).
- **Casos de borda:** chave em camelCase/snake_case; valor nulo; segredo repetido; string já truncada; campo com objeto (descartado).
- **Critério de parada:** um registro por chamada; sem recursão.

### 9.2 Rotação e retenção

```text
write(record):
  linha = serializar(record)
  se bytes(awa.log) + bytes(linha) > MAX_BYTES:
    rotate()
  append(awa.log, linha)
  se now - lastPrune > 24h: prune()
```

- **Complexidade:** O(1) por escrita + O(n) na rotação (3 arquivos).
- **Casos de borda:** arquivo inexistente; rename ocupado (retry 3×50 ms); linha maior que 5 MB (truncada antes, máximo 8 KB); disco cheio.
- **Critério de parada:** a linha é escrita ou descartada com contador; nunca fica em loop.

### 9.3 Backpressure

```text
push(record):
  se queue.length < MAX: queue.push(record); return
  se record.level in {warn, error}:
    remover o primeiro debug/info; queue.push(record)
  senão:
    dropped[level]++
  se dropped > 0 e passou 60s: stderr("awa logger dropped N")
```

- **Complexidade:** O(n) no pior caso para remover o primeiro low severity; a fila é limitada (10 mil).
- **Casos de borda:** fila cheia de errors; tudo é mantido e a fila pode exceder o limite? Para não crescer sem limite, se não houver low severity para remover, descarta o registro novo e incrementa `dropped` (mesmo error). O importante é não bloquear o timer.
- **Critério de parada:** a fila tem no máximo `MAX` itens; o chamador não espera.

## 10. Tratamento de erros

| Classe de erro | Detecção | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| Diretório indisponível | `mkdir` falha | `stderr` uma vez; modo degradado | Sim, na próxima escrita | `error` em `stderr` | Não |
| Arquivo indisponível | `appendFile` falha | Descarta; contador; `stderr` uma vez | Sim, na próxima | `error` em `stderr` | Não |
| Rotação falha | `rename` falha | Continua no arquivo atual; `stderr` | Sim, próximo lote | `warn` em `stderr` | Não |
| Retenção falha | `readdir/unlink` falha | Mantém arquivos antigos; `stderr` | Sim, próximo dia | `warn` em `stderr` | Não |
| Fila cheia | `length >= MAX` | Descarta low severity; contador | Não | `warn` no próximo registro | Não |
| Registro inválido | Tipo de campo inválido | Campo descartado; `invalidFields` | Não | — | Não |
| Evento inválido | Regex falha | Substitui por `log.invalid_event`; não inclui o nome original | Não | `warn` | Não |
| `close` timeout | 1 s | Retorna; processo pode encerrar | Não | — | Não |

## 11. Concorrência e consistência

- **Fila única.** Todas as chamadas enfileiram na mesma fila; a ordem de chamada é preservada.
- **Escrita assíncrona.** O sink drena em lotes; nunca há `appendFileSync` no caminho do timer.
- **Rotação serializada.** A rotação acontece dentro do dreno da fila; não há duas rotações concorrentes.
- **Flush/close.** `flush` aguarda o dreno; `close` marca fechado e faz flush com timeout de 1 s. Chamadas após `close` são descartadas.
- **Múltiplos `child`.** Cada child compartilha o mesmo sink/fila; o contexto é imutável por instância.
- **Sem locks de arquivo.** O app é instância única; o log é append-only. Um segundo processo não suportado pode intercalar linhas, mas o JSONL continuaria válido por linha.
- **Falha não propaga.** Nenhum erro do Logger chega ao chamador.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_LOG_DIR` | `userData/logs` | Não | Não | Diretório dos arquivos |
| `AWA_LOG_LEVEL` | `info` | Não | Não | Nível mínimo (`debug` em dev) |
| `AWA_LOG_MAX_BYTES` | `5242880` (5 MiB) | Não | Não | Tamanho máximo por arquivo |
| `AWA_LOG_MAX_FILES` | `3` | Não | Não | Arquivos totais (corrente + 2) |
| `AWA_LOG_RETENTION_DAYS` | `7` | Não | Não | Idade máxima dos arquivos |
| `AWA_LOG_QUEUE_MAX` | `10000` | Não | Não | Itens máximos na fila |
| `AWA_LOG_BATCH_BYTES` | `65536` | Não | Não | Tamanho do lote de escrita |
| `AWA_LOG_BATCH_INTERVAL_MS` | `100` | Não | Não | Intervalo máximo para drenar |
| `AWA_LOG_FLUSH_TIMEOUT_MS` | `1000` | Não | Não | Timeout de `close` |
| `AWA_LOG_MAX_FIELD_CHARS` | `2048` | Não | Não | Truncamento por campo |
| `AWA_LOG_MAX_LINE_BYTES` | `8192` | Não | Não | Truncamento por linha |

Nenhuma é segredo. O nível `debug` não deve ser o default em produção (volume e detalhe).

## 13. Observabilidade

O Logger observa a si mesmo com cuidado para não criar recursion:

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `log.started` | `info` | `level`, `file`, `maxBytes`, `maxFiles` | Inicialização |
| `log.rotated` | `info` | `from`, `to`, `bytes` | Rotação concluída |
| `log.rotate.failed` | `warn` | `code` | Falha de rotação; vai para `stderr` |
| `log.retention.removed` | `info` | `count`, `oldestAtUtc` | Poda por idade |
| `log.write.failed` | `error` | `code`, `bytes` | Falha de append; vai para `stderr` |
| `log.dropped` | `warn` | `count`, `level` | Sobrecarga da fila |
| `log.invalid_event` | `warn` | `length` | Evento fora do padrão |
| `log.closed` | `info` | `durationMs`, `pending` | `close` |

**Métricas:** sem telemetria. `log.dropped` e `log.write.failed` são os indicadores de saúde; ambos aparecem em `stderr` quando o arquivo não está disponível.

**Traces:** sem tracing. A correlação é feita pelos campos `commandId`, `sessionId`, `requestId` e `workItemId` fornecidos pelos chamadores.

**Privacidade:** o Logger é a última barreira, não a primeira. Os chamadores não devem passar conteúdo de work item; a denylist e o `registerSecret` são defesa em profundidade.

## 14. Testabilidade

**Seams e fakes:**

- `LogSink` → `MemoryLogSink` captura registros em memória; `FaultySink` falha por operação.
- `LogFileSystemPort` → `memfs`/diretório temporário; `FaultyLogFileSystem` falha em `appendFile`, `rename`, `unlink`, `readdir`.
- `Clock` → `FakeClock` para `ts`, rotação e retenção.
- `Redactor` → testado isoladamente com fixtures de campos e segredos.

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | `info` com campos | Linha JSON válida; contexto correto |
| 2 | `child` | Campos herdados e sobrescritos |
| 3 | Nível `warn` com `info` desabilitado | Nada escrito para `info` |
| 4 | PAT no campo `pat` | Campo removido |
| 5 | PAT em campo de nome inocente | Valor substituído por `[REDACTED]` |
| 6 | `title`, `description`, `acceptanceCriteria` | Campos removidos |
| 7 | `Authorization: Basic ...` | Valor `[REDACTED]` |
| 8 | String de 10 KB | Truncada em 2048 |
| 9 | Objeto/array em field | Descartado; `invalidFields` |
| 10 | Rotação após 5 MB | 3 arquivos; conteúdo na ordem |
| 11 | Retenção 8 dias | Arquivo antigo removido; corrente mantido |
| 12 | Falha de append | `stderr` uma vez; app continua |
| 13 | Fila cheia com info | Info descartado; error preservado |
| 14 | 1000 logs concorrentes | Todas as linhas JSON válidas; sem intercalação |
| 15 | `close` | Flush ≤ 1 s; escritas posteriores descartadas |
| 16 | Varredura de privacidade | Sem PAT, título, descrição, header ou corpo |
| 17 | Performance | 10 mil chamadas de enqueue < 100 ms; flush < 1 s |

**Contract tests:** o `FileLogSink` é testado com um diretório temporário real; o `MemoryLogSink` valida a interface. A mesma suíte de privacidade roda sobre os dois.

**Dados de teste:** PAT fictício `awa-test-pat-...`, HTML de descrição, título `CONFIDENCIAL`, header Basic, string longa, objeto aninhado.

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| NFR-5 — sem PAT/título/descrição | `Redactor`, `SecretRedactor` | §5.3 | 4–7, 16 |
| NFR-5 — sem corpo/header | Denylist | §5.3 | 6, 7, 16 |
| NFR-6 — sem telemetria | `FileLogSink` local | §1, §6 | 16 |
| NFR-9 — diagnóstico | Eventos estruturados | §13 | 1, 2, 10, 14 |
| HLD §6 — 7 dias / 3 × 5 MB | `FileLogSink` | §6, §9.2 | 10, 11 |
| HLD §9 — anexável a issue | JSONL local | §5.2 | 1, 10 |
| Startup/timer não bloqueiam | Fila assíncrona | §11 | 12, 17 |
| Encerramento ≤ 1 s | `close` | §8.4 | 15 |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- O transporte de erros do renderer para o main será definido em `ipc-bridge.md`/`ui.md` (fase 3); o Logger já aceita o evento `renderer.error`.
- A visualização/exportação de logs não existe na v1; o usuário anexa o arquivo manualmente.
- A rotação é por tamanho; se o volume diário for baixo, os 3 arquivos podem durar mais de 7 dias e a poda por idade os remove. O comportamento está dentro do “7 dias ou 3 arquivos”.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | Logger só no main; escritas assíncronas |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Redação central e `registerSecret`; nunca logar o PAT |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | `userData/logs`; retenção e diagnóstico para issue interna |
