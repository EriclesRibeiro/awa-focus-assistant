# ADR-0005: Store local em JSON versionado com escrita atômica

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md)

## Contexto

A v1 persiste configuração, foco atual, sessões de tempo, cache de metadados e eventuais transições pendentes. O volume é pequeno: um usuário, algumas dezenas de work items por dia e um histórico de sessões que cresce lentamente. O app é local, sem sincronização, e o main é o único escritor. A alternativa mais robusta seria SQLite, mas ela adiciona um módulo nativo que precisa ser recompilado para o ABI do Electron e migrado junto com o app.

## Decisão

Usar um **store JSON versionado**, escrito exclusivamente pelo main, com:

- arquivo temporário no mesmo diretório, `fsync` e rename atômico;
- cópia `.bak` da última versão válida;
- campo de versão de schema e migrações explícitas na carga;
- checkpoint do timer a cada 30 s e no encerramento;
- validação do conteúdo na leitura; em falha, tentar o `.bak` e, se ambos falharem, iniciar vazio com aviso, sem apagar os arquivos;
- escopo por organização: trocar de organização limpa o estado local após confirmação; trocar de projeto dentro da mesma organização preserva o histórico.

O formato e os campos exatos ficam para o LLD; esta ADR fixa o mecanismo e o modelo de consistência.

## Consequências

### Positivas

- Para o store, zero dependência nativa e zero rebuild por versão do Electron.
- Formato inspecionável e fácil de depurar em uma ferramenta interna.
- Escrita atômica e backup dão uma recuperação previsível para o volume da v1.
- Migrações simples, com schema versionado desde o primeiro release.

### Negativas / trade-offs

- Cada escrita reescreve o arquivo inteiro; o custo cresce com o histórico, embora seja irrelevante no volume esperado.
- Consultas e agregações são feitas em memória; não há índice nem transação relacional.
- Concorrência entre processos não é suportada; a instância única é um pré-requisito.
- Um arquivo maior aumenta a janela de escrita e o risco de corrupção se o processo for morto no meio — mitigado por temp + rename.

### Riscos e mitigação

- Crescimento do histórico: revisar a decisão se passar de aproximadamente 10 mil sessões ou se surgir relatório/exportação; migrar para SQLite é o caminho natural.
- Corrupção: `.bak`, validação de schema e aviso explícito; nunca sobrescrever silenciosamente.
- Escrita concorrente: `app.requestSingleInstanceLock()` e escritor único no main.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| SQLite via `better-sqlite3` | Rejeitada na v1: robustez maior, mas módulo nativo, rebuild por Electron e migrações mais pesadas para um volume pequeno. |
| `electron-store` ou wrapper equivalente | Aceitável como implementação, mas não muda a decisão: continua sendo JSON; a escolha de biblioteca fica para o LLD. |
| IndexedDB no renderer | Rejeitada: o renderer não deve ser dono de estado durável nem ter acesso ao disco; contraria a ADR-0004. |
| Arquivo JSON sem escrita atômica | Rejeitada: risco alto de arquivo truncado em crash ou queda de energia. |

## Rastreabilidade

- **Requisitos afetados:** FR-6, NFR-7.
- **Documentos que aplicam esta decisão:** [HLD §6](../project/hld.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md), [ADR-0008](./0008-semantica-do-timer-de-foco.md).
- **Questões em aberto:** Nenhuma.
