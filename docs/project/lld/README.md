# LOW-LEVEL DESIGN (LLD) — AWA

> **Status:** final
> **Versão:** 1.4
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **HLD de referência:** [HLD](../hld.md)
> **Brief:** [Product Brief](../brief.md)

## 1. Organização deste LLD

O HLD define sete componentes no processo principal, dois containers de UI e um store local. Um documento único esconderia decisões atrás de seções longas e dificultaria a implementação módulo a módulo. Por isso, este diretório mantém **um LLD por componente coeso**, na ordem em que podem ser implementados e testados.

O README é o contrato compartilhado: convenções, layout, erros, tempo, persistência, segurança, logging e testes. Cada documento de componente detalha apenas o que é específico dele e referencia este baseline em vez de repeti-lo.

### 1.1 Documentos e fases

| Fase | Documento | Componentes do HLD | Depende de | Status |
|---|---|---|---|---|
| 1 | [focus-timer-engine.md](./focus-timer-engine.md) | Focus & Timer Engine | Este README | final |
| 1 | [persistence.md](./persistence.md) | Persistence (Local Store) | Este README | final |
| 2 | [secret-store.md](./secret-store.md) | Secret Store | Fase 1 | final |
| 2 | [logging.md](./logging.md) | Logger | Este README | final |
| 2 | [azure-devops-gateway.md](./azure-devops-gateway.md) | Azure DevOps Gateway | Fase 1, Secret Store, Logger | final |
| 2 | [ipc-bridge.md](./ipc-bridge.md) | IPC Bridge (main + preload) | Fase 1, Gateway, Secret Store, Logger | final |
| 3 | [window-shortcut-manager.md](./window-shortcut-manager.md) | Window & Shortcut Manager, bandeja, instância única | Fase 1, IPC | final |
| 3 | [ui.md](./ui.md) | Bar UI e Settings UI | Fase 2 | final |

**Ajuste ao plano inicial.** O plano original previa Focus & Timer + Persistence, depois Gateway + IPC e, por fim, Window & Shortcut + UI. Foram incluídos dois componentes do HLD que não podem ficar sem contrato, e a UI foi consolidada:

- **Secret Store** entra na fase 2 porque o Gateway depende dele para autenticar e porque a escolha da biblioteca do Windows Credential Manager é um gate de release ([ADR-0006](../../adr/0006-pat-no-windows-credential-manager.md)).
- **Logger** entra na fase 2 porque IPC e Gateway produzem os logs mais sensíveis (PAT, corpos de resposta, títulos) e a redação precisa ser definida antes de ligar a rede.
- **UI** cobre Bar UI e Settings UI em um único documento porque compartilham stack, preload e contratos. Se o documento passar de aproximadamente 600 linhas, divide-se em `bar-ui.md` e `settings-ui.md`.

**Por que a ordem foi mantida.** O timer e a persistência definem a única fonte de verdade do app; todos os outros componentes consomem seus contratos. O Gateway e a IPC transformam essa verdade em experiência (lista, transição, comandos); sem eles, a UI não tem o que exibir. A UI e as janelas vêm por último porque podem ser construídas contra contratos já estáveis e porque concentram os testes manuais de DPI, monitores e atalho global.

### 1.2 Decisões da fase 1 para revisão

Estas são as decisões de implementação que mais afetam o restante do projeto. Todas estão dentro do que o HLD e as ADRs delegaram ao LLD — o formato do store na [ADR-0005](../../adr/0005-store-local-em-json-atomico.md) e a semântica do timer na [ADR-0008](../../adr/0008-semantica-do-timer-de-foco.md).

1. **Store em três arquivos.** `state.json` (configuração, escopo, foco, checkpoint, pendência, avisos e outbox de sessões), `sessions.json` (histórico imutável) e `cache.json` (metadados de work items). O mecanismo é o mesmo da ADR-0005 (temporário + `fsync` + rename + `.bak` + schema versionado), mas o checkpoint de 30 s não reescreve o histórico nem o cache. Detalhe em [persistence.md §6](./persistence.md#6-modelo-de-dados).
2. **Outbox de sessões.** Ao encerrar uma sessão, o registro é gravado primeiro no `state.json` e só depois anexado ao `sessions.json`. Se o app morrer entre os dois passos, o registro é recuperado do outbox e deduplicado pelo UUID. Isso elimina a perda de uma sessão inteira numa janela de crash. Detalhe em [persistence.md §9.3](./persistence.md#93-outbox-de-sessões).
3. **Foco é memória-primeiro; configuração é disco-primeiro.** O timer e a troca de task nunca esperam o disco: o estado muda em memória, o snapshot é publicado e a persistência acontece em seguida. Já uma configuração só é confirmada ao usuário depois de gravada. Detalhe em [persistence.md §11](./persistence.md#11-concorrência-e-consistência).
4. **Checkpoint de 30 s mais eventos.** Além do intervalo de 30 s, há checkpoint na troca de task, na suspensão, na retomada e no encerramento. Suspender o Windows pausa o relógio; bloquear a tela não pausa. Detalhe em [focus-timer-engine.md §8.3](./focus-timer-engine.md#83-suspensão-e-retomada).
5. **Seleção publica o snapshot antes de persistir.** A UI reflete a troca em milissegundos; a persistência tem um orçamento de 200 ms antes de a resposta ser devolvida como pendente, mas continua em background. Um crash nessa janela perde no máximo o último checkpoint (≤ 30 s), nunca a sessão inteira. Detalhe em [focus-timer-engine.md §8.2](./focus-timer-engine.md#82-selecionar-e-trocar-a-task).
6. **Quarentena em vez de exclusão.** Arquivo corrompido ou de escopo divergente é movido para `userData/quarantine/`; nunca apagado. Versão de schema futura não é tocada: o store entra em somente leitura. Se a quarentena falhar, o store também entra em somente leitura para não sobrescrever evidência. Detalhe em [persistence.md §9.2](./persistence.md#92-leitura-e-recuperação).
7. **Sessões imutáveis e idempotentes por UUID.** Um registro de sessão nunca é alterado; a deduplicação é sempre por `id`. O acumulado é derivado das sessões, nunca persistido como total. Detalhe em [focus-timer-engine.md §6](./focus-timer-engine.md#6-modelo-de-dados).

### 1.3 Decisões da fase 2 para revisão

1. **Credential Manager via `@napi-rs/keyring` v2.1.x.** `AsyncEntry.withTarget` com alvo `AWA/AzureDevOps/<scopeKey>`, binários N-API pré-compilados e `asarUnpack`; sem `keytar`, sem fallback e com smoke test como gate de release. Detalhe em [secret-store.md §4.1](./secret-store.md#41-biblioteca-escolhida).
2. **Log JSONL assíncrono com redação central.** Fila limitada, 3 arquivos de 5 MB, retenção de 7 dias, denylist de conteúdo sensível e substituição de segredos registrados. Detalhe em [logging.md §5.3](./logging.md#53-redação).
3. **Descrição e critérios como texto puro.** O Gateway converte HTML em texto (`html-to-text`), remove scripts/iframes/imagens e nunca entrega HTML ao renderer. Detalhe em [azure-devops-gateway.md §9.5](./azure-devops-gateway.md#95-html-para-texto).
4. **Categoria pela API de estados do tipo, não pelo nome do estado.** O alvo é o primeiro estado `InProgress`; se não existir, nada é escrito. Detalhe em [azure-devops-gateway.md §5.4](./azure-devops-gateway.md#54-estados-do-tipo-categorias).
5. **Transição serializada, uma pendência e nenhum retry automático.** Só 429/5xx/rede/timeout/escrita ambígua viram pendência; 400/401/403/404/409 são permanentes. Detalhe em [azure-devops-gateway.md §9.3](./azure-devops-gateway.md#93-classificação-da-transição).
6. **IPC por papel, preload nomeado e estados separados.** A Bar recebe foco/cache; Settings recebe configuração/conexão; nenhum dos dois recebe o PAT. Sem `invoke` genérico. Detalhe em [ipc-bridge.md §5.20](./ipc-bridge.md#520-preload-api).
7. **URL externa construída no main.** O renderer envia apenas `workItemId`; o main monta a URL do Azure DevOps e valida host/protocolo antes de `shell.openExternal`. Detalhe em [ipc-bridge.md §9.4](./ipc-bridge.md#94-abertura-externa).
8. **CSP estrita, sandbox e navegação bloqueada.** `connect-src 'none'` em produção, sem `window.open`, sem webviews e com permissões do Chromium negadas. Detalhe em [ipc-bridge.md §2](./ipc-bridge.md#2-convenções).

A ordem de leitura da fase 2 segue as dependências: [Secret Store](./secret-store.md) e [Logger](./logging.md) primeiro, [Gateway](./azure-devops-gateway.md) depois e [IPC Bridge](./ipc-bridge.md) por último.

### 1.4 Decisões da fase 3 para revisão

1. **Uma barra por display, ancorada na workArea.** 56 DIP compacta, 584 DIP expandida (clamp), `showInactive`, no máximo uma expandida; o resize da janela é a fonte de verdade do estado expandido. Detalhe em [window-shortcut-manager.md §4.1](./window-shortcut-manager.md#41-decisões-de-janela).
2. **Atalho padrão `Ctrl+Alt+A`, com conflito explícito e rollback.** O usuário troca em Settings; a bandeja e o menu de contexto da barra cobrem o fallback. Detalhe em [window-shortcut-manager.md §5.3](./window-shortcut-manager.md#53-shortcutmanager-atalho-global).
3. **Instância única antes do store; shutdown com orçamento de 2 s.** O app vive na bandeja; fechar não encerra; “Sair” e o desligamento do Windows passam pelo mesmo fluxo. Detalhe em [window-shortcut-manager.md §5.6](./window-shortcut-manager.md#56-startup-e-shutdown).
4. **Dois entry points de renderer.** `bar.html` e `settings.html` separados; a barra não carrega o bundle de Settings e vice-versa. Detalhe em [ui.md §3](./ui.md#3-estrutura-de-módulos).
5. **Tick isolado e lista paginada.** Apenas o timer e a linha em foco assinam o tick; a lista usa páginas de 100; o Settings não recebe ticks. Detalhe em [ui.md §9.2](./ui.md#92-lista-e-paginação).
6. **Somente texto para conteúdo de work item.** Título, estado, descrição e critérios são nós de texto; sem `dangerouslySetInnerHTML`; o link é um `workItemId` e a URL é construída no main. Detalhe em [ui.md §2](./ui.md#2-convenções).
7. **PAT transitório no formulário.** O campo nunca é pré-preenchido, não vai para storage e é limpo após sucesso; Settings só conhece `hasPat`. Detalhe em [ui.md §8.6](./ui.md#86-settings-conexão).
8. **`bar:openSettings` é uma adição aditiva à IPC v1.1.** A barra abre Settings a partir de um aviso; nenhum contrato existente muda. Detalhe em [ipc-bridge.md §5.10.1](./ipc-bridge.md#5101-baropensettings-abrir-configurações).

A fase 3 foi concluída. O checklist de release foi fechado em 22/11/2026 com ressalvas aprovadas: matriz física executada em 1 monitor a 100%; soak de 8 h/1 monitor no lugar de 24 h/2 monitores; e matriz física de 2/3 monitores não executada. O smoke do Credential Manager no app empacotado, o shutdown coordenado, a instância única, a bandeja, o Narrator e os testes de CSP/XSS passaram.

## 2. Baseline compartilhado

### 2.1 Stack

| Item | Decisão |
|---|---|
| Runtime | Electron na versão estável vigente no início da implementação, fixada no `package.json` e no lockfile |
| UI | React + TypeScript |
| Build | `electron-vite` para desenvolvimento e build; `electron-builder` para NSIS x64 por usuário ([ADR-0009](../../adr/0009-empacotamento-e-distribuicao-interna.md)) |
| Pacotes | pnpm com lockfile commitado |
| Validação | Zod para schemas de borda (IPC, arquivos e payloads do Azure DevOps) |
| Testes | Vitest, com testes de integração em diretório temporário e cobertura para os módulos críticos |
| Qualidade | TypeScript `strict`, `noUncheckedIndexedAccess`, ESLint e Prettier |
| Processos | ESM no main e no preload; `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` |

O projeto é greenfield: não há código existente para ditar convenções. As convenções abaixo passam a ser vinculantes para as próximas fases.

### 2.2 Layout

```text
src/
├── main/
│   ├── bootstrap/        # composição, ciclo de vida e ordem de startup
│   ├── focus/            # Fase 1 — Focus & Timer Engine
│   ├── persistence/      # Fase 1 — Local Store
│   ├── secrets/          # Fase 2 — Secret Store
│   ├── azure/            # Fase 2 — Azure DevOps Gateway
│   ├── ipc/              # Fase 2 — IPC Bridge (main)
│   ├── windows/          # Fase 3 — Window & Shortcut Manager
│   ├── tray/             # Fase 3 — bandeja
│   └── logging/          # Fase 2 — Logger
├── preload/              # Fase 2 — API tipada exposta ao renderer
├── renderer/
│   ├── bar/              # Fase 3 — Bar UI
│   ├── settings/         # Fase 3 — Settings UI
│   └── shared/           # componentes e hooks comuns
└── shared/
    ├── contracts/        # tipos e schemas de IPC (sem segredos)
    └── domain/           # tipos puros (focus, work item, store)
```

Regras de dependência:

- `src/shared/domain` não importa Electron, `fs`, React nem nada de `src/main`.
- `src/main/focus` e `src/main/persistence` não importam Electron; recebem portas (`Clock`, `TimerPort`, `FileSystemPort`) por injeção.
- O renderer nunca importa código do main; consome apenas `src/shared/contracts` e a API do preload.
- Nenhum componente fora de `src/main/secrets` manipula o PAT.

### 2.3 Convenções de código

- Identificadores de código em inglês; documentação e textos de UI em pt-BR.
- Arquivos em `kebab-case`; tipos em `PascalCase`; funções e variáveis em `camelCase`; constantes em `SCREAMING_SNAKE_CASE`.
- Sem `any`. Em fronteiras, o valor entra como `unknown` e é validado por Zod.
- Módulos de domínio são puros e determinísticos; efeitos ficam nos adaptadores.
- Um arquivo exporta preferencialmente uma responsabilidade; sem barrels que escondam dependências.
- Comentários explicam decisões e invariantes, não o óbvio.

### 2.4 Erros

```ts
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AppError';
  }
}
```

- Erros internos são lançados como `AppError` com código namespaced (`FOCUS_*`, `STORE_*`, `ADO_*`, `IPC_*`, `SECRET_*`, `WINDOW_*`).
- Na borda IPC, o handler captura e devolve um resultado discriminado:

```ts
export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string; retryable: boolean } };
```

- Falhas de persistência que não devem bloquear o foco não são lançadas: são devolvidas como `CommitOutcome` com aviso.
- Mensagens de erro são curtas, sem conteúdo de work item, sem PAT e sem caminho completo de arquivo.

### 2.5 Tempo, IDs e unidades

- **Horário de parede:** string ISO-8601 em UTC com milissegundos e sufixo `Z` em todo estado persistido e contrato.
- **Relógio monotônico:** `performance.now()` (ms, float) apenas em memória. Nunca é persistido.
- **Durações:** inteiro de milissegundos em JSON e contratos. Arredondamento apenas na borda (fim de sessão ou snapshot).
- **IDs de sessão:** UUID v4 via `crypto.randomUUID()`.
- **IDs de work item:** inteiro positivo e seguro (`Number.isSafeInteger`).
- **Formatação de tempo:** responsabilidade da UI; o main entrega milissegundos.

### 2.6 Persistência

- Escritor único: o main. Renderers nunca escrevem o store.
- Três arquivos JSON versionados: `state.json`, `sessions.json` e `cache.json`.
- Escrita atômica: arquivo temporário no mesmo diretório, `fsync`, rename com retry e `.bak` da versão anterior.
- Leitura valida schema e invariantes; em falha, tenta o `.bak`; se ambos falharem, faz quarentena e inicia vazio com aviso, sem apagar os arquivos.
- Falha de escrita coloca o store em somente leitura, com retry local em backoff; isso não é retry de rede e não contraria a [ADR-0007](../../adr/0007-transicao-de-estado-por-categoria.md).
- Nenhum segredo no store. Nenhuma descrição ou critério de aceite no disco.

Detalhes em [persistence.md](./persistence.md).

### 2.7 Segurança e privacidade

- O PAT existe apenas no main e no Windows Credential Manager; o renderer recebe somente o resultado da validação.
- Comandos que alteram credenciais só serão aceitos da Settings UI; a Bar UI não tem getter nem setter do PAT (fase 2).
- Conteúdo de work item é não confiável: descrição e critérios são renderizados como texto ou sanitizados com allowlist, sem HTML ativo (fase 3).
- Links externos passam por allowlist de hosts, incluindo `dev.azure.com` (fase 3).
- Logs nunca registram PAT, header de autorização, título, descrição, critérios, corpo de resposta ou caminho completo de arquivo.
- Sem telemetria. Sem envio de dados para fora do Azure DevOps.

### 2.8 Logging

```ts
export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}
```

- Eventos em inglês, em `domain.action` (`focus.session.started`, `store.write.failed`).
- Campos estruturados; nada de interpolação de conteúdo de work item.
- `commandId` correlaciona uma interação do usuário; `sessionId` correlaciona timer e persistência.
- A implementação concreta (arquivo rotativo, redação, retenção) fica em `logging.md` (fase 2). Até lá, o contrato acima é o que os módulos recebem.

### 2.9 Testes

- **Unitários:** domínio puro com `FakeClock`, `FakeTimerPort` e fakes das portas.
- **Contrato:** a mesma suíte roda contra o fake e contra o adaptador real, para impedir que o fake divirja.
- **Integração:** `LocalStore` em diretório temporário real, com injeção de falhas por etapa da escrita.
- **Crash:** simulação de interrupção em cada passo do commit e recarga a partir dos arquivos.
- **Performance:** limites de NFR-3 e NFR-1 medidos com fixtures representativas.
- **Privacidade:** varredura textual dos arquivos e dos logs em busca de PAT, título, descrição e critérios.
- Cobertura mínima para `src/main/focus` e `src/main/persistence`: 90% de linhas e 85% de branches.
- Nenhum teste unitário acessa a rede.

### 2.10 Nomenclatura de contratos

- Canais IPC de comando: `focus:select`, `focus:totals`, `settings:save`.
- Eventos de push: `focus:snapshot`, `focus:tick`, `focus:warning`.
- Códigos de erro: `NAMESPACE_MOTIVO` (`FOCUS_INVALID_WORK_ITEM`, `STORE_READ_ONLY`).
- Motivos de encerramento de sessão: `switch`, `app-exit`, `crash-recovery`.
- Modos do store: `read-write`, `read-only`.

## 3. Invariantes transversais

| ID | Invariante | Onde é garantido | Consequência em violação |
|---|---|---|---|
| I-1 | Uma única instância do app | `app.requestSingleInstanceLock()` (fase 3), verificado antes de abrir o store | Segunda instância encerra sem tocar no store |
| I-2 | O main é o único escritor do estado durável | IPC sem acesso a disco; `LocalStore` só no main | Escrita rejeitada por construção |
| I-3 | No máximo uma sessão ativa | `FocusEngine` + fila de comandos | Transição inválida rejeitada |
| I-4 | Sessões são a fonte de verdade do tempo | `FocusTotals` deriva das sessões; total não é persistido | Divergência é recalculada a partir das sessões |
| I-5 | PAT só no main e no Credential Manager | `Secret Store`, IPC sem getter | Conexão não é salva |
| I-6 | Sem descrição ou critério de aceite no disco | Schema do cache só com metadados | Campo desconhecido é descartado e teste falha |
| I-7 | UTC no repouso; monotônico para duração | `Clock`, `SessionRecord` | Duração nunca é derivada do horário de parede |
| I-8 | Rede nunca bloqueia foco ou timer | Timer no main; escrita no Azure assíncrona | Foco continua e gera pendência (fase 2) |
| I-9 | Operação offline funciona com cache | Store local + cache | UI mostra cache com aviso |
| I-10 | Toda mutação é idempotente ou deduplicada | UUID de sessão; seleção da mesma task é no-op | Registro duplicado é ignorado |
| I-11 | Nenhum dado é apagado silenciosamente | Quarentena de arquivos inválidos | Store entra em somente leitura se não puder preservar |
| I-12 | Schema versionado e forward-compatible | `schemaVersion` por arquivo | Versão futura → somente leitura, sem sobrescrever |

## 4. Gates de fase

| Fase | Gate para avançar |
|---|---|
| 1 | Suíte de focus e persistence verde; matriz de crash dos três arquivos; simulação de 24 h e de suspensão; teste de performance com 10 mil sessões; varredura de privacidade; nenhuma questão aberta bloqueante |
| 2 | Contract tests do Gateway com API mockada; testes de autorização por janela na IPC; smoke test do binding do Credential Manager no app empacotado; teste de redação de logs; testes de HTML hostil convertido para texto; CSP de produção verificada; nenhuma chamada de rede no main bloqueando o timer |
| 3 | Matriz manual de monitores e DPI; hot-plug; conflito e troca de atalho global; bandeja e menu de contexto; instância única; shutdown e suspensão; 24 h de CPU e memória; CSP e testes de XSS com conteúdo hostil; acessibilidade e teclado; teste do campo de PAT e das confirmações de troca de escopo |

> **Status em 22/11/2026:** fases 1–3 concluídas. O gate da fase 3 foi validado com as ressalvas registradas no [release checklist](../release-checklist.md): 1 monitor a 100%, soak de 8 h/1 monitor e matriz física multi-monitor não executada.

## 5. Rastreabilidade macro

| Requisito | Documento(s) | Fase |
|---|---|---|
| FR-1 | `azure-devops-gateway.md`, `secret-store.md`, `ui.md` | 2, 3 |
| FR-2 | `window-shortcut-manager.md`, `ui.md` | 3 |
| FR-3 | `ui.md`, `azure-devops-gateway.md` | 2, 3 |
| FR-4 | `focus-timer-engine.md` | 1 |
| FR-5 | `focus-timer-engine.md` (evento), `azure-devops-gateway.md` | 1, 2 |
| FR-6 | `persistence.md`, `secret-store.md` | 1, 2 |
| FR-7 | `azure-devops-gateway.md`, `persistence.md` | 1, 2 |
| FR-8 | `azure-devops-gateway.md`, `ipc-bridge.md`, `ui.md` | 2, 3 |
| FR-9 | `focus-timer-engine.md`, `window-shortcut-manager.md` | 1, 3 |
| FR-10 | `window-shortcut-manager.md`, `ui.md`, `focus-timer-engine.md` (`clearForScopeChange`), `persistence.md` (`initialize`/`changeProject`) | 1, 2, 3 |
| NFR-1 | `focus-timer-engine.md`, `ipc-bridge.md`, `window-shortcut-manager.md` | 1, 2, 3 |
| NFR-2 | `ui.md`, `window-shortcut-manager.md` | 3 |
| NFR-3 | `persistence.md`, `focus-timer-engine.md` | 1 |
| NFR-4 | `persistence.md`, `azure-devops-gateway.md`, `focus-timer-engine.md` | 1, 2 |
| NFR-5 | `secret-store.md`, `ipc-bridge.md`, `logging.md`, `persistence.md` | 1, 2 |
| NFR-6 | `persistence.md`, `azure-devops-gateway.md` | 1, 2 |
| NFR-7 | `focus-timer-engine.md`, `persistence.md` | 1 |
| NFR-8 | `window-shortcut-manager.md` | 3 |
| NFR-9 | Todos | 1, 2, 3 |
| NFR-10 | `azure-devops-gateway.md`, `secret-store.md` | 2 |

## 6. ADRs

| ADR | Título | Status | Aplicação neste LLD |
|---|---|---|---|
| [0001](../../adr/0001-electron-react-como-runtime-desktop.md) | Electron + React + TypeScript como runtime desktop | Accepted | Stack e layout da §2 |
| [0002](../../adr/0002-uma-janela-de-barra-por-monitor.md) | Uma janela de barra por monitor | Accepted | Fase 3 (`window-shortcut-manager.md`, `ui.md`) |
| [0003](../../adr/0003-cliente-desktop-sem-backend.md) | Cliente desktop sem backend | Accepted | Gateway e operação offline (fase 2) |
| [0004](../../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado e do timer | Accepted | Fases 1 e 2; invariantes I-2 e I-3 |
| [0005](../../adr/0005-store-local-em-json-atomico.md) | Store local em JSON versionado com escrita atômica | Accepted | `persistence.md`; formato detalhado em §6 |
| [0006](../../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | `secret-store.md` e invariante I-5 |
| [0007](../../adr/0007-transicao-de-estado-por-categoria.md) | Transição de estado por categoria | Accepted | `azure-devops-gateway.md` (fase 2) |
| [0008](../../adr/0008-semantica-do-timer-de-foco.md) | Semântica do timer de foco | Accepted | `focus-timer-engine.md` |
| [0009](../../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna | Accepted | Build e paths de `userData` |
