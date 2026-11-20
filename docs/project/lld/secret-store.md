# LOW-LEVEL DESIGN (LLD): Secret Store

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Baseline compartilhado:** [README](./README.md)
> **Depende de:** [Persistence](./persistence.md), [Logger](./logging.md)

## 1. Escopo e baseline

Este documento cobre o componente **Secret Store**: o adaptador para o Windows Credential Manager que grava, lê e remove o PAT do Azure DevOps. Ele é a única parte do app que manipula o segredo em repouso e a única que conhece o binding nativo do cofre.

**Requisitos atendidos:**

| Requisito | Como este componente contribui |
|---|---|
| FR-1 | Fornece o PAT para a validação de conexão e para as chamadas do Gateway |
| FR-6 | Persiste o PAT fora do store JSON, por usuário do Windows, com alvo por organização |
| NFR-5 | Segredo nunca no renderer, no store, em logs ou em texto claro; sem fallback |
| NFR-9 | Adaptador isolado por porta, testável sem o cofre real |

**Critérios de aceite:**

1. Gravar, ler e remover o PAT funcionam por organização em Windows 10 21H2+ e Windows 11 x64.
2. Um PAT de uma organização não é retornado para outra organização.
3. Se o cofre estiver indisponível, a conexão falha e **não** há fallback para arquivo, variável de ambiente ou texto claro.
4. O PAT nunca aparece em log, mensagem de erro, IPC ou arquivo do store.
5. Remover um PAT inexistente é idempotente e não falha a operação de troca de organização.
6. O binding nativo carrega no app empacotado (NSIS) sem `electron-rebuild` e sem privilégio de administrador.
7. O app inicia normalmente mesmo se o binding nativo não puder ser carregado; o erro aparece só ao conectar.

**Fora do escopo:**

- Validação do PAT contra o Azure DevOps (é do [Gateway](./azure-devops-gateway.md)).
- Formulário e fluxo visual de conexão (`ui.md`, fase 3).
- Criptografia ou armazenamento alternativo; o cofre do Windows é a única opção ([ADR-0006](../../adr/0006-pat-no-windows-credential-manager.md)).

## 2. Convenções

- Código em `src/main/secrets`, sem importar Electron; o binding é encapsulado por `KeyringPort`.
- O PAT é tratado como `SecretString` (alias de `string`) e nunca é incluído em `JSON.stringify`, logs, erros ou objetos de estado.
- Toda operação é assíncrona (`AsyncEntry`), para não bloquear o event loop do main.
- Erros são `SecretError` com código `SECRET_*`; a mensagem nunca contém o valor do PAT.
- O alvo no cofre é estável e derivado apenas da organização normalizada.
- O adaptador real é carregado de forma lazy; testes usam `InMemoryKeyring`.
- Nenhuma leitura do PAT é exposta por IPC; a Settings UI só conhece `hasPat: boolean`.

## 3. Estrutura de módulos

```text
src/main/secrets/
├── secret-store.ts          # fachada SecretStore e casos de uso
├── secret-scope.ts          # normalização do alvo (service, username, target)
├── keyring-port.ts          # porta do cofre e tipos
├── napi-keyring.ts          # adaptador @napi-rs/keyring (AsyncEntry)
├── secret-errors.ts         # SecretError e códigos
└── secret-redaction.ts      # registro do segredo no redator do Logger
src/shared/domain/secret.ts  # tipos públicos sem valor de segredo
```

| Módulo | Propósito |
|---|---|
| `secret-store.ts` | Implementa `savePat`, `readPat`, `hasPat`, `deletePat`; serializa operações por alvo |
| `secret-scope.ts` | Constrói e valida o alvo `AWA/AzureDevOps/<scopeKey>` |
| `keyring-port.ts` | Isola o binding e permite fakes/falhas injetadas |
| `napi-keyring.ts` | Único módulo que importa `@napi-rs/keyring` |
| `secret-errors.ts` | Códigos e mapeamento de falhas do cofre |
| `secret-redaction.ts` | Registra o PAT no redator central do Logger |
| `src/shared/domain/secret.ts` | Tipos usados pelo Gateway e pela IPC; nenhum campo contém o PAT |

## 4. Classes e módulos

```mermaid
classDiagram
  class SecretStore {
    -keyring: KeyringPort
    -redactor: SecretRedactor
    -logger: Logger
    -locks: Map~string, Promise~void~~
    +savePat(scope, pat) Promise~void~
    +readPat(scope) Promise~string | null~
    +hasPat(scope) Promise~boolean~
    +deletePat(scope) Promise~boolean~
  }
  class KeyringPort {
    <<interface>>
    +setPassword(target, service, username, password) Promise~void~
    +getPassword(target, service, username) Promise~string | null~
    +deletePassword(target, service, username) Promise~boolean~
  }
  class NapiKeyring {
    -binding: typeof import('@napi-rs/keyring')
    +load() Promise~void~
    +setPassword(...) Promise~void~
    +getPassword(...) Promise~string | null~
    +deletePassword(...) Promise~boolean~
  }
  class InMemoryKeyring {
    -entries: Map~string, string~
  }
  class SecretRedactor {
    <<interface>>
    +register(value) void
  }
  class Logger {
    <<interface>>
  }
  SecretStore --> KeyringPort
  SecretStore --> SecretRedactor
  SecretStore --> Logger
  NapiKeyring ..|> KeyringPort
  InMemoryKeyring ..|> KeyringPort
```

| Classe/módulo | Responsabilidade | Padrão | Requisitos |
|---|---|---|---|
| `SecretStore` | Fachada e serialização por alvo | Facade + Adapter | FR-1, FR-6, NFR-5 |
| `KeyringPort` | Porta do cofre | Port | NFR-9 |
| `NapiKeyring` | Adaptador `@napi-rs/keyring` | Adapter | FR-6, NFR-5 |
| `InMemoryKeyring` | Fake de teste | Test double | NFR-9 |
| `SecretRedactor` | Registro do segredo para redação de logs | Observer | NFR-5 |
| `SecretScope` | Alvo normalizado | Value Object | FR-6 |

### 4.1 Biblioteca escolhida

**`@napi-rs/keyring` (v2.1.x), com `AsyncEntry.withTarget`.**

| Alternativa | Decisão | Motivo |
|---|---|---|
| `@napi-rs/keyring` | **Escolhida** | Binding N-API com binários pré-compilados para `win32-x64-msvc`, backend Windows Credential Manager, mantido e usado por ferramentas conhecidas; não exige `electron-rebuild` |
| `keytar` | Rejeitada | Projeto arquivado; binding NAN antigo; rebuild por ABI do Electron; sem binários atuais |
| `wincred` / `node-windows-credential` | Rejeitada | Manutenção antiga, sem binários pré-compilados confiáveis |
| `cmdkey` via `child_process` | Rejeitada | Não oferece leitura; o PAT passaria por argumento de processo, visível a outros processos |
| DPAPI em arquivo próprio | Rejeitada | Contraria a [ADR-0006](../../adr/0006-pat-no-windows-credential-manager.md) |

- O módulo é carregado por `await import('@napi-rs/keyring')` na primeira operação, não no startup.
- O adaptador usa `AsyncEntry.withTarget(target, service, username)` para fixar o nome do alvo e não depender da concatenação padrão da biblioteca.
- `getPassword` pode devolver `null` ou lançar `NoEntry`; ambos são tratados como “não encontrado”.
- `deletePassword` devolve `boolean`; `false` ou `NoEntry` são tratados como “já ausente” (idempotente).
- A escolha é um **gate de release**: o smoke test da §14.4 precisa passar antes de empacotar a v1.

## 5. Contratos de API

### 5.1 `SecretStore` — contrato interno

- **Requisito:** FR-1, FR-6, NFR-5.
- **Auth:** somente o main. Nenhum canal IPC expõe estes métodos; a IPC da fase 2 chama o Gateway/Settings, nunca o `SecretStore`.
- **Tipo:**

```ts
export interface SecretScope {
  /** Nome exibido da organização, como configurado. */
  organization: string;
  /** organization.trim().toLowerCase(); usado no alvo. */
  scopeKey: string;
}

export interface SecretStore {
  /** Valida o formato, grava e registra o valor no redator. Idempotente. */
  savePat(scope: SecretScope, pat: string): Promise<void>;
  /** Devolve null quando não há entrada. */
  readPat(scope: SecretScope): Promise<string | null>;
  /** Não expõe o valor; internamente lê e descarta. */
  hasPat(scope: SecretScope): Promise<boolean>;
  /** Idempotente; devolve true se removeu, false se já estava ausente. */
  deletePat(scope: SecretScope): Promise<boolean>;
}
```

- **Alvo no cofre:**

| Campo | Valor |
|---|---|
| `target` | `AWA/AzureDevOps/<scopeKey>` |
| `service` | `AWA` |
| `username` | `<scopeKey>` |
| Tipo de credencial | Genérica (Windows Credential Manager) |
| Escopo | Usuário do Windows; não é compartilhado entre usuários |

- **Validação do PAT:** `trim()`; rejeita vazio, mais de 512 caracteres ou caracteres de controle (`\u0000`–`\u001F`, `\u007F`). Não valida o formato do token: o Azure DevOps é a autoridade.
- **Idempotência:** gravar o mesmo PAT sobrescreve; remover um inexistente devolve `false`; ler um inexistente devolve `null`.
- **Erros:** `SecretError` com os códigos da §10.
- **Paginação / rate limit:** não se aplica. O volume é de poucas operações por conexão; a serialização por alvo evita corrida.
- **Versionamento:** contrato interno v1; a compatibilidade é garantida pelo contract test com o fake e pelo smoke test do binding.

### 5.2 `KeyringPort` — porta do cofre

```ts
export interface KeyringPort {
  setPassword(target: string, service: string, username: string, password: string): Promise<void>;
  getPassword(target: string, service: string, username: string): Promise<string | null>;
  deletePassword(target: string, service: string, username: string): Promise<boolean>;
}
```

O `NapiKeyring` implementa a porta com `AsyncEntry`; o `InMemoryKeyring` usa um `Map<string, string>` indexado por `target`. A porta não conhece organização, PAT ou Azure DevOps.

### 5.3 `SecretRedactor` — integração com o Logger

```ts
export interface SecretRedactor {
  /** Registra um valor para ser substituído por [REDACTED] em qualquer campo de log. */
  register(value: string): void;
}
```

- `SecretStore.savePat` e `readPat` chamam `register(pat)` após obter o valor.
- O valor registrado fica apenas em memória; o Logger nunca o escreve. O registro é limitado a 5 valores (PAT atual e anteriores recentes) para não crescer indefinidamente.
- Se o Logger concreto não implementar `SecretRedactor`, o bootstrap injeta um `NoopSecretRedactor` e a proteção principal continua sendo “nunca passar o PAT ao logger”.

## 6. Modelo de dados

Não há entidade persistida pelo app. O único dado durável é a credencial no Windows Credential Manager.

```mermaid
erDiagram
  SECRET_SCOPE ||--o| CREDENTIAL : "aponta para"
  SECRET_SCOPE {
    string organization
    string scopeKey
  }
  CREDENTIAL {
    string target
    string service
    string username
    string secret
  }
```

| Campo | Onde | Regra |
|---|---|---|
| `organization` | Configuração (`state.json`) | Nome exibido; 1–128 caracteres |
| `scopeKey` | Configuração (`state.json`) | `organization.trim().toLowerCase()`; 1–64 caracteres; usado no alvo |
| `target` | Credential Manager | `AWA/AzureDevOps/<scopeKey>` |
| `service` | Credential Manager | `AWA` |
| `username` | Credential Manager | `<scopeKey>` |
| `secret` | Credential Manager | PAT; nunca lido pelo renderer, nunca logado |

**Retenção:** até o PAT ser substituído, removido na troca de organização ou removido pelo usuário no Windows. Não há backup, exportação ou sincronização.

**Privacidade:** o alvo contém o nome da organização, que não é segredo; o valor é o segredo. O Windows protege a credencial por usuário; o app não tem como ler a credencial de outro usuário.

## 7. Máquinas de estado

### 7.1 Disponibilidade do binding

```mermaid
stateDiagram-v2
  [*] --> NotLoaded
  NotLoaded --> Loading: primeira operação
  Loading --> Ready: import ok
  Loading --> Unavailable: import falhou
  Unavailable --> Loading: nova tentativa explícita
  Ready --> Ready: operações
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `NotLoaded` | `save/read/delete` | `Loading` | Não | Carrega o binding |
| `Loading` | import ok | `Ready` | Não | Executa a operação |
| `Loading` | import falhou | `Unavailable` | Não | `SECRET_UNAVAILABLE`; o app continua |
| `Unavailable` | nova conexão | `Loading` | Não | Tenta de novo (o usuário pode ter reinstalado) |
| `Ready` | operação | `Ready` | Não | — |

### 7.2 Ciclo do PAT por organização

```mermaid
stateDiagram-v2
  [*] --> Absent
  Absent --> Present: savePat
  Present --> Present: savePat (substitui)
  Present --> Present: readPat
  Present --> Absent: deletePat
  Absent --> Absent: deletePat (idempotente)
```

| Estado | Evento | Próximo | Inválido? | Resposta |
|---|---|---|---|---|
| `Absent` | `savePat` | `Present` | Não | Grava |
| `Present` | `savePat` | `Present` | Não | Sobrescreve |
| `Present` | `deletePat` | `Absent` | Não | Remove; `true` |
| `Absent` | `deletePat` | `Absent` | Sim, idempotente | `false`, sem erro |
| `Absent` | `readPat` | `Absent` | Não | `null` |

## 8. Fluxos detalhados

### 8.1 Conectar e gravar o PAT

```mermaid
sequenceDiagram
  participant O as Orquestração de Settings
  participant S as SecretStore
  participant K as KeyringPort
  participant R as SecretRedactor
  O->>S: savePat(scope, pat)
  S->>S: valida formato; normaliza alvo
  S->>K: setPassword(target, 'AWA', scopeKey, pat)
  alt ok
    K-->>S: ok
    S->>R: register(pat)
    S-->>O: ok
  else falha do cofre
    K-->>S: erro
    S-->>O: SecretError(SECRET_WRITE_FAILED/SECRET_UNAVAILABLE)
  end
```

**Ordem do fluxo de conexão (HLD §5.1):** o Gateway valida organização/projeto/PAT na rede **antes** de chamar `savePat`. Se `savePat` falhar, a configuração não é persistida e o usuário precisa reentrar. Se a persistência da configuração falhar depois do `savePat`, a orquestração executa a compensação `deletePat` (best effort) e reporta o erro; se a remoção também falhar, o PAT válido permanece no cofre e pode ser reutilizado.

### 8.2 Ler no startup ou antes de uma chamada

```mermaid
sequenceDiagram
  participant G as Gateway
  participant S as SecretStore
  participant K as KeyringPort
  G->>S: readPat(scope)
  S->>K: getPassword(target, 'AWA', scopeKey)
  alt encontrado
    K-->>S: pat
    S->>S: register(pat)
    S-->>G: pat
  else ausente
    K-->>S: null / NoEntry
    S-->>G: null
  else erro
    K-->>S: erro
    S-->>G: SecretError(SECRET_READ_FAILED)
  end
```

O Gateway mantém o PAT em memória durante a sessão de conexão e o descarta ao trocar de organização, ao receber 401 ou ao desconectar. O `SecretStore` não faz cache.

### 8.3 Remover na troca de organização

```mermaid
sequenceDiagram
  participant O as Orquestração de Settings
  participant F as FocusEngine
  participant S as SecretStore
  participant L as LocalStore
  O->>O: usuário confirma
  O->>F: clearForScopeChange()
  F-->>O: cleared=true
  O->>S: deletePat(scopeAntigo)
  alt removido ou já ausente
    S-->>O: true/false
    O->>L: initialize(novoEscopo, config)
  else falha
    S-->>O: SecretError
    O->>O: aborta a troca; mostra erro
  end
```

A remoção do PAT é feita **antes** do `initialize`, para que a organização antiga não continue autenticada. Se a remoção falhar, a troca é abortada; o usuário pode tentar novamente. Se o `initialize` falhar depois da remoção, a organização antiga fica sem PAT, mas o histórico é preservado; o usuário reconfigura.

### 8.4 Cofre indisponível

```mermaid
sequenceDiagram
  participant O as Orquestração
  participant S as SecretStore
  O->>S: savePat(...)
  S->>S: load binding
  alt binding indisponível
    S-->>O: SECRET_UNAVAILABLE
    O->>O: mostra erro; conexão não é salva; nenhum fallback
  end
```

O app continua rodando: o timer, o foco e o cache funcionam offline. A conexão e a renovação do PAT ficam bloqueadas até o binding voltar.

## 9. Algoritmos

### 9.1 Construção do alvo

```text
scopeKey = organization.trim().toLowerCase()
validar scopeKey: 1..64 chars, sem caracteres de controle
target  = "AWA/AzureDevOps/" + scopeKey
service = "AWA"
username = scopeKey
```

- **Complexidade:** O(1).
- **Casos de borda:** organização com espaços nas bordas (trim); mudança de caixa (mesmo alvo); organização com `/` ou `\` (rejeitada antes pelo Gateway; aqui só caracteres de controle são rejeitados); alvo acima de 256 caracteres (rejeitado).
- **Critério de parada:** operação única; sem retry automático no Secret Store.

### 9.2 Serialização por alvo

```text
withLock(target, fn):
  anterior = locks.get(target) ?? Promise.resolve()
  atual = anterior.then(fn, fn)
  locks.set(target, atual.catch(() => {}))
  return atual
```

- **Complexidade:** O(1) por operação; fila curta.
- **Casos de borda:** falha anterior não bloqueia a próxima; `delete` e `save` concorrentes são serializados na ordem de chegada.
- **Critério de parada:** a promise da operação resolve/rejeita; o lock é liberado.

### 9.3 Mapeamento de erros do binding

| Erro do keyring (código/mensagem) | Código do app |
|---|---|
| `NoEntry` / “no entry” / `null` | `null` em `readPat`; `false` em `deletePat` |
| `Ambiguous` | `SECRET_AMBIGUOUS` |
| `BadEncoding`, `TooLong`, `Invalid` | `SECRET_INVALID_INPUT` |
| `PlatformFailure`, `NoStorageAccess`, `NotSupportedByStore` | `SECRET_UNAVAILABLE` |
| `Io` | `SECRET_WRITE_FAILED`/`SECRET_READ_FAILED` conforme a operação |
| Desconhecido | Código da operação + `SECRET_*_FAILED`; loga o código bruto, nunca o PAT |

## 10. Tratamento de erros

| Classe de erro | Detecção | Resposta | Retry? | Log level | Alerta? |
|---|---|---|---|---|---|
| Binding indisponível | `import` falhou | `SECRET_UNAVAILABLE`; conexão não salva | Manual, na próxima tentativa | `error` | Sim (gate de release) |
| PAT inválido (formato) | Validação local | `SECRET_INVALID_INPUT` | Não | `warn` | Não |
| Falha de escrita | `setPassword` rejeita | `SECRET_WRITE_FAILED`; conexão não salva | Não automático | `error` | Não |
| Falha de leitura | `getPassword` rejeita | `SECRET_READ_FAILED`; Gateway marca `missing-secret` | Não automático | `error` | Não |
| Entrada ambígua | `Ambiguous` | `SECRET_AMBIGUOUS`; pede ao usuário para limpar a credencial no Windows | Não | `error` | Sim (raro) |
| Entrada ausente | `null`/`NoEntry` | `null`/`false`; não é erro | — | `debug` | Não |
| Falha ao remover | `deletePassword` rejeita | `SECRET_DELETE_FAILED`; aborta a troca de organização | Não automático | `error` | Não |
| Alvo inválido | Validação | `SECRET_INVALID_INPUT` | Não | `warn` | Não |

## 11. Concorrência e consistência

- **Serialização por alvo.** `savePat`, `readPat` e `deletePat` do mesmo `target` passam por um lock assíncrono; operações em organizações diferentes não se bloqueiam.
- **Sem cache.** O `SecretStore` não mantém o PAT em memória; cada leitura vai ao cofre. O Gateway decide o cache de sessão.
- **Idempotência.** `savePat` sobrescreve; `deletePat` é idempotente; `readPat` é puro.
- **Ordem na troca de organização.** `deletePat` acontece antes de `initialize`; o Focus já foi limpo. Uma falha em qualquer etapa aborta a troca, sem estado parcial no cofre (a remoção é a única escrita e é atômica do ponto de vista do app).
- **Concorrência com o Gateway.** Se uma chamada do Gateway estiver em andamento durante a troca de organização, o Gateway deve cancelar/ignorar a resposta ao detectar a mudança de `scopeKey`; o PAT é lido por requisição ou mantido por sessão e descartado. O Secret Store não gerencia isso.
- **Instância única.** O cofre é por usuário; duas instâncias do app não são suportadas ([ADR-0005](../../adr/0005-store-local-em-json-atomico.md)). A instância única é garantida na fase 3.

## 12. Configuração

| Chave | Default | Obrigatória | Segredo? | Efeito |
|---|---|---|---|---|
| `AWA_SECRET_SERVICE` | `AWA` | Não | Não | Service name no Credential Manager |
| `AWA_SECRET_TARGET_PREFIX` | `AWA/AzureDevOps/` | Não | Não | Prefixo do target |
| `AWA_SECRET_MAX_PAT_LENGTH` | `512` | Não | Não | Limite de sanidade do PAT |
| `AWA_SECRET_MAX_TARGET_LENGTH` | `256` | Não | Não | Limite do target |
| `AWA_SECRET_LOCK_TIMEOUT_MS` | `10000` | Não | Não | Tempo máximo de espera no lock por alvo |

Nenhuma dessas chaves é segredo. O PAT nunca é configuração.

## 13. Observabilidade

| Evento | Nível | Campos | Quando |
|---|---|---|---|
| `secret.binding.loaded` | `info` | `durationMs` | Primeira importação bem-sucedida |
| `secret.binding.failed` | `error` | `code`, `durationMs` | Importação falhou |
| `secret.write.succeeded` | `info` | `targetKey`, `durationMs` | PAT gravado |
| `secret.write.failed` | `error` | `targetKey`, `code`, `durationMs` | Falha de escrita |
| `secret.read.succeeded` | `debug` | `targetKey`, `found`, `durationMs` | Leitura |
| `secret.read.failed` | `error` | `targetKey`, `code`, `durationMs` | Falha de leitura |
| `secret.delete.succeeded` | `info` | `targetKey`, `found`, `durationMs` | Remoção |
| `secret.delete.failed` | `error` | `targetKey`, `code`, `durationMs` | Falha de remoção |

**Métricas:** sem telemetria. `durationMs` é logado; operações acima de 50 ms geram `warn` com `slow=true` (o alvo é ≤ 10 ms local).

**Traces:** sem tracing distribuído. `targetKey` correlaciona a operação com a organização; o `commandId` da conexão é propagado pela orquestração, não pelo Secret Store.

**Privacidade:** `targetKey` é `scopeKey` (nome da organização), nunca o PAT. Nenhum evento inclui o valor lido/gravado, o header ou o corpo de uma requisição.

## 14. Testabilidade

**Seams e fakes:**

- `KeyringPort` → `InMemoryKeyring` (mapa) e `FaultyKeyring` (falha por operação/código).
- `SecretRedactor` → `RecordingRedactor` que registra os valores recebidos (em memória) e permite verificar que o Logger os substitui.
- `Logger` → `RecordingLogger`.
- O binding real é testado apenas no smoke test manual/CI Windows; nenhum teste unitário depende do cofre.

**Cenários obrigatórios:**

| # | Cenário | Esperado |
|---|---|---|
| 1 | Save → read | Mesmo PAT; alvo `AWA/AzureDevOps/<scopeKey>` |
| 2 | Save duas vezes | Último valor vence; sem duplicata |
| 3 | Read ausente | `null`; sem erro |
| 4 | Delete presente | `true`; read seguinte → `null` |
| 5 | Delete ausente | `false`; sem erro |
| 6 | Organizações diferentes | Valores isolados por alvo |
| 7 | Mudança de caixa da organização | Mesmo alvo; valor preservado |
| 8 | PAT vazio/controle/>512 | `SECRET_INVALID_INPUT` |
| 9 | Binding indisponível | `SECRET_UNAVAILABLE`; nenhuma escrita |
| 10 | Falha de escrita | `SECRET_WRITE_FAILED`; sem fallback |
| 11 | Falha de leitura | `SECRET_READ_FAILED`; sem fallback |
| 12 | Entrada ambígua | `SECRET_AMBIGUOUS`; log sem valor |
| 13 | Save/delete concorrentes | Serializados; estado final consistente |
| 14 | Log com PAT registrado | Valor substituído por `[REDACTED]` |
| 15 | IPC/preload | Nenhum getter de PAT; apenas `hasPat` |
| 16 | Store em disco | Nenhuma ocorrência do PAT |

**Contract tests:** a suíte de `SecretStore` roda contra `InMemoryKeyring`; o `NapiKeyring` é validado pelo smoke test e por um contract test opcional marcado `@windows-only`/`@manual`, que não roda no CI comum.

**Smoke test do binding (gate de release):**

1. Em Windows 10 21H2 x64 e Windows 11 x64, rodar `pnpm secret:smoke`.
2. O script grava um valor aleatório em `AWA/AzureDevOps/awa-smoke`, lê de volta, compara e remove.
3. Rodar também no app empacotado (NSIS) instalado por usuário, sem privilégio de administrador.
4. Verificar que o `.node` foi incluído e desempacotado do `app.asar` (`asarUnpack`).
5. Falha em qualquer etapa bloqueia o release.

**Privacidade:** varrer os logs e os três arquivos do store por `pat`, `authorization`, o valor do PAT de teste e o header Basic; nenhum pode aparecer.

## 15. Rastreabilidade

| Requisito / critério de aceite | Módulo | Contrato/API | Teste |
|---|---|---|---|
| FR-1 — PAT para validar conexão | `SecretStore.readPat` | §5.1 | 1, 3, 9, 11 |
| FR-6 — PAT no Credential Manager | `NapiKeyring` | §5.2 | 1, 2, 6, 7; smoke test |
| NFR-5 — sem exposição ao renderer | IPC sem getter; `hasPat` | §5.1, §14 | 15 |
| NFR-5 — sem log/arquivo | `SecretRedactor`, `Logger` | §5.3, §13 | 14, 16 |
| NFR-5 — sem fallback | `SecretStore` | §8.4, §10 | 9, 10 |
| NFR-9 — testável sem cofre | `KeyringPort`, fakes | §5.2, §14 | 1–13 |
| Troca de organização | `deletePat` + orquestração | §8.3 | 4, 5 |
| Packaging | `@napi-rs/keyring` + `asarUnpack` | §4.1 | Smoke test |

## 16. Questões abertas

**Nenhuma questão bloqueante.** Itens de acompanhamento:

- Validar a versão exata de `@napi-rs/keyring` (v2.1.x) no início da implementação e fixá-la no lockfile; o smoke test é o gate.
- Confirmar o nome do pacote opcional da plataforma (`@napi-rs/keyring-win32-x64-msvc`) no lockfile e no `electron-builder`.
- O texto e o fluxo visual de “cofre indisponível” são da fase 3; o código de erro e a ausência de fallback já estão fixados.

## 17. ADRs aplicadas

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0003](../../adr/0003-cliente-desktop-sem-backend.md) | Cliente desktop sem backend | Accepted | Sem serviço de segredos próprio; cofre local |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado | Accepted | `SecretStore` só no main; renderer sem getter |
| [0005](../../adr/0005-store-local-em-json-atomico.md) | Store local em JSON versionado | Accepted | PAT fora do store; instância única como premissa |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Decisão central: alvo por organização, sem fallback, validação antes de gravar |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | `asarUnpack` do binding; smoke test no instalador |
