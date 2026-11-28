# HARNESS DO PROJETO — AWA

> **Status:** implementação concluída - harness etapas 1–3, fases 1–3 do LLD (Focus/Persistence, Secret Store/Logger/Gateway/IPC e Window/Shortcut + Bar/Settings UI) implementadas; checklist de release concluído em 22/11/2026 com ressalvas (1 monitor, soak 8 h/1 monitor e matriz física multi-monitor não executada)
> **Data:** 2026-11-22
> **Autor:** Ericles Ribeiro
> **Referências:** [README](../../README.md), [HLD](./hld.md), [LLD](./lld/README.md), [workflow](./workflow.md), [design V1](../design-v0.1.0/README.md)

## 1. O que é o harness

Neste projeto, **harness** é a base mínima que permite construir, executar, testar, empacotar e evoluir o AWA com segurança **antes** de implementar as features. Ele não é a implementação do produto; é o contrato operacional do repositório.

O harness cobre cinco camadas:

1. **Toolchain** — Node, pnpm, Electron, React, TypeScript, electron-vite, electron-builder, Vitest, ESLint/Prettier.
2. **Walking skeleton** — app mínimo executável com main, preload, bar e settings, um IPC de saúde e as configurações de segurança.
3. **Test harness** — fakes, fixtures, contract tests, testes de crash, performance e privacidade.
4. **CI e release** — GitHub Actions no Windows, build, empacotamento NSIS e smoke checks.
5. **Agent harness** — `AGENTS.md` com comandos, mapa da arquitetura, invariantes e definição de pronto para humanos e agentes.

**Não é escopo do harness:** substituir os LLDs das fases 1–3. O harness fornece toolchain, fakes, contract tests e gates; a UI, as janelas, o atalho e a bandeja são implementados e testados com esses recursos.

## 2. Decisões de toolchain

| Item | Decisão | Justificativa |
|---|---|---|
| Node de desenvolvimento/CI | **24 LTS**, fixado em `.node-version` | Estável, suportado e já disponível no ambiente; o Electron embute o próprio Node |
| Gerenciador de pacotes | **pnpm** via Corepack, versão fixada em `packageManager` | Lockfile único, instalação rápida e reproduzível; alinhado ao baseline do LLD |
| Electron | Última versão **estável no kickoff**, fixada exata (sem `^`) | Evita surpresa de ABI/Chromium; validar com `@napi-rs/keyring` |
| React | Última versão estável no kickoff, fixada exata | UI dos dois renderers |
| TypeScript | `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` | NFR-9; contratos tipados |
| Build | `electron-vite` com duas entradas HTML (`bar.html`, `settings.html`) | Dois bundles separados; HMR no dev |
| Empacotamento | `electron-builder` NSIS x64 por usuário | [ADR-0009](../adr/0009-empacotamento-e-distribuicao-interna.md) |
| Testes | Vitest + `@vitest/coverage-v8`; `jsdom` + React Testing Library no renderer | Unitários, contrato, crash e UI |
| Acessibilidade | `axe-core` no renderer (WCAG A/AA; contraste é manual) | Detecta roles, labels e estrutura inválidos |
| Validação de borda | Zod | IPC, store e payloads do Azure DevOps |
| Segredo | `@napi-rs/keyring` 2.1.x | [ADR-0006](../adr/0006-pat-no-windows-credential-manager.md) |
| Lint/format | ESLint flat config + Prettier | Consistência e regras de segurança |
| CI | GitHub Actions `windows-latest` | Windows-only; build e testes no alvo real |
| Hooks de commit | Sem Husky na V1; CI é o gate | Menos fricção local; o gate é remoto |

## 3. Layout do repositório

```text
.
├── AGENTS.md
├── README.md
├── .github/
│   └── workflows/
│       └── ci.yml
├── .opencode/
│   ├── commands/
│   └── skills/
├── docs/
│   ├── project/
│   │   ├── brief.md
│   │   ├── hld.md
│   │   ├── harness.md
│   │   ├── workflow.md
│   │   └── lld/
│   ├── adr/
│   └── design-v0.1.0/
├── resources/                  # app.ico, tray.ico, tray.png
├── src/
│   ├── main/
│   │   ├── bootstrap/          # SystemClock, NodeTimerPort, composição de logger e cofre
│   │   ├── focus/              # FocusEngine e suporte
│   │   ├── persistence/        # LocalStore, atomic-json-file, schema
│   │   ├── secrets/            # SecretStore, NapiKeyring, redaction
│   │   ├── azure/              # Gateway, conexão, HTTP, WIQL, estados, transição
│   │   ├── logging/            # Logger JSONL, redactor, fila e file sink
│   │   ├── diagnostics/        # smoke do keyring empacotado
│   │   ├── ipc/                # router, canais, sender, rate limit, snapshot, eventos
│   │   ├── windows/            # manager, barras, Settings, atalho, bandeja, lifecycle
│   │   └── index.ts
│   ├── preload/
│   │   ├── api.ts              # API tipada de bar/settings/app
│   │   └── index.ts
│   ├── renderer/
│   │   ├── bar.html
│   │   ├── settings.html
│   │   ├── bar/                # BarApp, main.tsx, bar.css
│   │   ├── settings/           # SettingsApp, main.tsx, settings.css
│   │   ├── shared/             # styles/tokens.css, base.css
│   │   └── test/               # setup.ts
│   └── shared/
│       ├── contracts/          # app, awa-api, ipc, bar, settings, events, logging, time
│       └── domain/             # focus, store, secret, ado
├── tests/                      # focus/persistence/secrets/logging/azure/ipc/bootstrap/contract/security/performance
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml         # allowBuilds do pnpm
├── tsconfig.json
├── tsconfig.node.json
├── tsconfig.web.json
├── electron.vite.config.ts
├── electron-builder.yml
├── vitest.config.mts
├── vitest.performance.config.mts
├── eslint.config.mjs
├── prettier.config.mjs
├── .editorconfig
├── .gitattributes
├── .node-version
├── .prettierignore
└── .gitignore
```

A fase 1 adiciona `src/main/focus`, `src/main/persistence`, `src/main/bootstrap` e `src/shared/domain`; a fase 2 adiciona `src/main/secrets`, `src/main/logging`, `src/main/azure`, `src/main/ipc`, a API tipada do preload e os contratos compartilhados; a fase 3 adiciona `src/main/windows`, `src/shared/domain/window.ts` e os dois renderers completos (`bar/` e `settings/`) com stores, hooks, componentes e CSS Modules. `src/main/index.ts` compõe o store, o motor, o Logger, o cofre, o Gateway, o IPC e o Window Manager.

`.opencode/` contém comandos e skills locais de agente; não entra no bundle do app.

## 4. Scripts

| Script | Efeito | Gate | Status |
|---|---|---|---|
| `pnpm dev` | electron-vite em modo desenvolvimento; abre o walking skeleton | Manual | Implementado |
| `pnpm typecheck` | `tsc -p tsconfig.node.json` + `tsc -p tsconfig.web.json` | CI | Implementado |
| `pnpm lint` | ESLint em `src` e `tests`, com `--max-warnings 0` | CI | Implementado |
| `pnpm format` / `format:check` | Prettier em `src`, `tests` e configs da raiz | `format:check` no CI | Implementado |
| `pnpm test` | Vitest (projetos node e jsdom) | CI | Implementado |
| `pnpm test:watch` | Vitest em watch | Local | Implementado |
| `pnpm test:coverage` | Cobertura V8 com 90/85 em focus, persistence, logging, secrets, azure e windows; 90/80 em IPC/preload | CI | Implementado |
| `pnpm test:contract` | Contratos de borda: IPC, preload, FocusStorePort e canais | CI | Implementado |
| `pnpm test:security` | Superfície do preload e CSP | CI | Implementado |
| `pnpm test:crash` | Injeção de falha no store e reabertura | CI (fase 1) | Parcial (fase 1) |
| `pnpm test:perf` | 10 mil sessões/logs e 500 work items no fake | Manual/tag | Implementado |
| `pnpm build` | electron-vite build de main/preload/bar/settings | CI | Implementado |
| `pnpm package` | build + electron-builder NSIS x64 + `verify:package` | Manual/tag | Implementado |
| `pnpm verify:package` | Confere asar, keyring nativo, ícones, HTML e instalador | Manual | Implementado |
| `pnpm verify` | `typecheck` + `lint` + `test` | CI e DoD | Implementado |
| `pnpm secret:smoke` | Escreve/lê/remove credencial de teste no Windows | Gate manual de release | Implementado |
| `pnpm secret:smoke:packaged` | Executa o smoke do keyring dentro do app empacotado | Gate manual de release | Implementado |
| `pnpm smoke:app` | Smoke CDP do app empacotado: barra, bandeja, atalho global, painel, Settings, instância única e shutdown | Gate manual de release | Implementado |
| `pnpm soak:app` | Amostra p95 de memória privada/CPU do app por 24 h (configurável) e falha se exceder 250 MB ou 1% de CPU média | Gate manual de release | Implementado |
| `pnpm clean` | Remove `out/`, `release/`, `coverage/` | Local | Implementado |

`pnpm verify` é o comando único que um agente ou humano roda antes de considerar uma tarefa pronta.

## 5. Configurações base

### 5.1 TypeScript

- `tsconfig.json` base; `tsconfig.node.json` (main/preload/shared) e `tsconfig.web.json` (renderer/shared), ambos com `noEmit`.
- `pnpm typecheck` roda os dois projetos; não há project references nesta etapa.
- Aliases: `@main/*`, `@shared/*`, `@renderer/*`.
- `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax`.
- Sem `any`; `unknown` nas bordas; Zod entra com a fase 1.
- Domínio (focus, persistence, gateway) não importa Electron, React ou `fs` diretamente.

### 5.2 electron-vite

- `main`: `src/main/index.ts`.
- `preload`: `src/preload/index.ts`.
- `renderer`: duas entradas HTML (`bar.html`, `settings.html`).
- `externalizeDepsPlugin` para dependências nativas do main.
- `resolve.alias` igual ao TypeScript.
- CSP injetada no HTML por um plugin do electron-vite: desenvolvimento libera HMR (`ws:`, `http:`); produção usa `connect-src 'none'` e não usa `unsafe-eval`.

### 5.3 electron-builder

- `appId` estável (ex.: `com.ericles.awa`).
- `productName: AWA`.
- `files`: `out/**`, `package.json`; `asar: true`.
- `asarUnpack: ["**/*.node"]` para `@napi-rs/keyring`; o binário `win32-x64` fica em `app.asar.unpacked` e é validado por `verify:package`.
- `win.icon: resources/app.ico` e `nsis.installerIcon`/`uninstallerIcon`; `extraResources` copia `app.ico`, `tray.ico` e `tray.png` para `resources/`.
- `win.target: nsis`, x64, `perMachine: false`, instalação por usuário.
- Sem assinatura, sem auto-update e sem publish; `electron-builder` roda com `--publish never`.
- `artifactName` com versão e arquitetura.

### 5.4 Vitest

- Projeto `node`: ambiente `node`, inclui `src/main/**/*.test.ts`, `src/preload/**/*.test.ts`, `src/shared/**/*.test.ts` e `tests/**/*.test.ts`.
- O projeto `renderer` usa `jsdom`, inclui `src/renderer/**/*.test.{ts,tsx}` e `tests/renderer/**/*.test.{ts,tsx}` e roda com cleanup do Testing Library. Os testes de formatadores, stores, hooks, barra e Settings usam `createFakeAwa` com emissores de eventos.
- Sem rede: `fetch` mockado ou proibido nos testes unitários.
- `FakeAwa` em `tests/helpers/fake-awa.ts`; `FakeClock`, `FakeTimerPort`, `InMemoryFocusStore` e `RecordingLogger` em `tests/focus/helpers`.
- `pnpm test:coverage` usa V8 e gera `text` + `lcov`; baseline global 80% linhas / 70% branches. `src/main/focus/**`, `src/main/persistence/**`, `src/main/logging/**`, `src/main/secrets/**` e `src/main/azure/**` exigem 90/85; `src/main/ipc/**` e `src/preload/api.ts` exigem 90/80.
- Timeouts curtos; testes de performance com `performance.now()` e p95. Os alvos do LLD (150/100/20 ms p95 em `persistence.md` §9.4) valem localmente; o CI usa 25% de tolerância e melhor de 3 rodadas, mas o runner Windows compartilhado ainda varia mais de 2× — por isso `test:perf` ficou fora do gate de PR e roda em `workflow_dispatch` e tag.

### 5.5 ESLint/Prettier

- `typescript-eslint` recommended + type-checked.
- `eslint-plugin-react-hooks` no renderer.
- `no-floating-promises`, `no-misused-promises`, `no-explicit-any`.
- Restrição de imports: renderer não importa `src/main`; domínio não importa Electron/React.
- `no-console` com exceção para `warn`/`error` no bootstrap e `console` de teste.
- Prettier com `singleQuote`, `trailingComma: all`, `printWidth: 100`.

### 5.6 Arquivos de repositório

- `.node-version` → `24`.
- `.gitattributes` → `* text=auto eol=lf`; binários (`png`, `ico`, `woff2`) marcados como binários.
- `.editorconfig` → UTF-8, LF, 2 espaços, newline final.
- `.gitignore` → `.obsidian/`, `node_modules/`, `out/`, `release/`, `coverage/`, `.vite/`, `.env*`, logs e temporários.

## 6. Walking skeleton (milestone 0)

O objetivo é provar que o harness funciona de ponta a ponta, com o mínimo de produto.

### 6.1 Escopo

- `src/main/index.ts`:
  - `app.requestSingleInstanceLock()`.
  - `app.whenReady()`.
  - Cria **uma** janela de harness com `bar.html` (460×56, dark, sem frame) e uma janela de Settings sob demanda (`settings.html`, 520×600).
  - Configura `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`, partição `awa-ui`.
  - Registra `app:getInfo`, que devolve `{ version, platform }`, e `app:openSettings`, que cria/foca a janela de Settings. Nenhum segredo.
  - Não cria tray, atalho global, store real, Azure ou timer; isso é fase 1/3.
- `src/preload/index.ts` + `api.ts`:
  - `contextBridge.exposeInMainWorld('awa', { app: { getInfo, openSettings } })`.
  - Sem `ipcRenderer` exposto, sem `invoke` genérico.
- `src/renderer/bar.html` + `bar/`:
  - Barra mínima com o título “AWA — Harness”, versão e um botão “Abrir Settings”.
  - Usa os tokens do design V1 (`docs/design-v0.1.0`).
- `src/renderer/settings.html` + `settings/`:
  - Tela mínima “Settings — Harness” com a versão e um botão “Fechar”.
- Testes:
  - `app:getInfo` (handler puro ou adapter) devolve versão/plataforma.
  - Renderer da barra renderiza o título e chama `window.awa.app.getInfo`.
  - Teste de segurança: a API do preload não expõe `require`, `process`, `ipcRenderer` nem `invoke` genérico.
- Build:
  - `pnpm build` gera `out/main`, `out/preload`, `out/renderer/bar.html`, `out/renderer/settings.html`.
  - `pnpm package` gera o instalador NSIS.
- Smoke local (etapa 1):
  - `pnpm dev` abre a barra; “Abrir Settings” abre a segunda janela; ambas fecham sem travar.
  - O smoke via CDP abriu a barra empacotada, leu `0.1.0 · win32` e abriu Settings.
  - `pnpm secret:smoke` e o teste do instalador ficam para a etapa 3.

### 6.2 Critério de pronto do walking skeleton

- `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm build` e `pnpm package` passam.
- CI do GitHub Actions está definido na etapa 2; o primeiro run remoto precisa ficar verde no Windows.
- O app empacotado abre e fecha; a barra e Settings são carregadas de bundles separados.
- Nenhum segredo, nenhum acesso de rede e nenhum `nodeIntegration` no renderer.
- `AGENTS.md` e este documento estão atualizados.

**Status em 2026-11-20:** os quatro comandos passaram; o smoke via CDP abriu a barra, leu `0.1.0 · win32` e abriu Settings. O keyring passou no Node e no app empacotado; o CI cobre `verify`/`package`, e o smoke do keyring continua manual.

## 7. Test harness

### 7.1 Helpers e fakes

`FakeAwa`, `FakeClock`, `FakeTimerPort`, `InMemoryFocusStore`, `RecordingLogger`, `FaultyFileSystem`, `InMemoryKeyring`, `FaultyKeyring`, `MemoryLogSink`, `FaultyLogFileSystem`, `FakeHttpClient`, os fakes de portas do Gateway, o harness de IPC (fake `ipcMain` e `WebContentsPort`), o harness do Window Manager (`FakeWindowFactory`, `FakeScreen`, `FakeShortcut`, `FakeTray`, `FakeWindowRegistry`) e o harness de diretório temporário estão implementados. `createFakeAwa` cobre a API do preload, fixtures e emissores de `focus:snapshot`, `focus:tick`, `bar:state`, `focus:warning` e `settings:state`.

| Fake/helper | Uso |
|---|---|
| `FakeClock` | Mono + parede, avanço, saltos de NTP, congelamento |
| `FakeTimerPort` | Disparo manual de tick/checkpoint, sem timers reais |
| `InMemoryFocusStore` | `FocusStorePort` com read-only, falha e atraso |
| `InMemoryKeyring` / `FaultyKeyring` | `KeyringPort` sem Credential Manager, com falha injetada por operação |
| `MemoryLogSink` / `FaultyLogFileSystem` | Logger sem disco e falha por etapa do arquivo |
| `FakeHttpClient` | Filas por rota, inspeção de método/headers/body, sem rede |
| `InMemorySecretPort`, `InMemoryCachePort`, `InMemoryPendingPort`, `InMemoryScopeStore` | Portas do Gateway sem store/cofre reais |
| `FakeFocusPort` / `FakeConfigPort` | Foco e automação controlados nos testes |
| `FaultyFileSystem` | Falha por etapa: open, write, fsync, rename, append |
| `RecordingLogger` | Captura eventos/campos e varredura de privacidade |
| `FakeScreen` / `FakeShortcut` / `FakeTray` | Window Manager sem Electron |
| `FakeAwa` | API do preload para testes de renderer |

### 7.2 Fixtures

Na etapa 2, o diretório e as convenções existem; as fixtures listadas entram com as fases 1–2.

- `store-v1-valid.json`, `store-v1-truncated.json`, `store-v1-too-new.json`, `store-v1-with-outbox.json`.
- `sessions-v1-10k.json`, `sessions-v1-partial.json`, `sessions-v1-scope-mismatch.json`.
- `cache-v1-valid.json`, `cache-v1-description.json` (teste de privacidade).
- `ado-wiql-200.json`, `ado-batch-200.json`, `ado-batch-partial.json`, `ado-states-200.json`, `ado-errors-*.json`.
- `bar-state.json`, `settings-state.json`, `details-200.json`.

### 7.3 Contratos e crash

- `FocusStorePort`: a mesma suíte de contrato roda contra `InMemoryFocusStore` e `LocalStore` real em diretório temporário.
- `SecretStore`: contrato contra `InMemoryKeyring`; `NapiKeyring` é coberto com binding fake e pelo smoke real no Windows.
- `LogSink`: `MemoryLogSink` e `FileLogSink` em diretório temporário real; rotação, retenção e falha injetada.
- `AzureDevOpsGateway`: `FakeHttpClient` valida método, rota, headers e body; parsers e HTTP têm suítes próprias.
- `HttpClient`/Gateway: fixtures e fake; nenhuma chamada de rede no CI.
- Crash do store: falha injetada em cada etapa da escrita; recarga e invariantes.
- Performance: Focus restore, LocalStore load/append/checkpoint, Logger enqueue/flush e Gateway com 500 itens em 5 lotes (`pnpm test:perf`).

### 7.4 Privacidade e segurança

- Varredura dos três arquivos do store e dos logs por PAT, título, descrição, critério e header Basic; Focus, LocalStore, Logger, Secret Store, Gateway e IPC têm testes de privacidade.
- O IPC registra canal, papel, `commandId`, duração e código; nunca payload, PAT ou título. A matriz de canais e a API do preload são validadas por contract tests.
- A denylist e o `registerSecret` são a última barreira; os testes cobrem PAT em campo inocente, header Basic/Bearer, título, descrição, critério, corpo e stack.
- O Gateway registra apenas `route`, status, bytes, IDs, categorias e códigos; nunca URL completa, header ou corpo.
- Superfície `window.awa` e CSP de produção já cobertas em `tests/security`.
- Papéis IPC cobertos: Bar não chama Settings e vice-versa; remetente, frame, URL, payload, taxa e in-flight são validados no router.
- Nenhum `console.log` de payload em produção; o Logger escreve JSONL local e o file sink usa `stderr` apenas para falhas.

## 8. CI

`.github/workflows/ci.yml`:

- Job `verify` em `windows-latest`:
  - checkout, pnpm 12.21.0 via action, Node 24 via `.node-version` e cache do pnpm;
  - `pnpm install --frozen-lockfile`;
  - `pnpm format:check`, `pnpm verify`, `pnpm test:coverage`, `pnpm build`;
  - upload de `out/` como artefato.
- Job `Performance (manual/tag)` em `workflow_dispatch` ou tag `v*`: roda `pnpm test:perf`. Fora do gate de PR porque o p95 em runner compartilhado varia mais que a tolerância de 25%; mudanças em timer, store ou logger devem rodar `pnpm test:perf` localmente.
- Job `Package (tag/manual)` em `workflow_dispatch` ou tag `v*`: roda `pnpm package` e publica o NSIS + blockmap.
- Sem code signing e sem auto-update.
- O smoke do `@napi-rs/keyring` é manual no app empacotado (etapa 3).
- Branch protection: exigir o workflow `CI` no `main`.

## 9. Release harness

- `electron-builder.yml` com NSIS x64 por usuário, `asarUnpack` para `.node`, `win.icon` e `extraResources` para `app.ico`/`tray.ico`/`tray.png`.
- `pnpm package` gera o instalador e roda `verify:package` no fim.
- `scripts/verify-package.mjs`:
  - confirma `app.asar.unpacked` com o binário do keyring;
  - confirma `tray.ico`/`tray.png`/`app.ico` nos recursos;
  - confirma que `out/renderer/bar.html` e `settings.html` existem;
  - confirma o executável e o instalador NSIS.
- `pnpm secret:smoke` valida o keyring no Node; `pnpm secret:smoke:packaged` valida dentro do app empacotado.
- `pnpm smoke:app` abre o `release/win-unpacked/AWA.exe`, valida barra, bandeja, atalho global, painel, Settings, segunda instância e shutdown coordenado via CDP; requer `pnpm package` antes e uma sessão Windows interativa.
- `pnpm soak:app` mantém o app aberto por `AWA_SOAK_MINUTES` (default 1440), amostra p95 de memória privada/CPU da árvore `AWA.exe` e falha acima de `AWA_SOAK_MAX_MEMORY_MB`/`AWA_SOAK_MAX_CPU_PERCENT`; `AWA_SOAK_REPORT` grava o JSON.
- Checklist manual de release: instalar, abrir, abrir Settings, fechar, reabrir, verificar que a barra não recria duplicada, smoke do keyring empacotado, desinstalar.
- A matriz completa de monitores/DPI, energia, acessibilidade e soak de 24 h está em [`release-checklist.md`](./release-checklist.md).
- Versão em `package.json`; tags `vX.Y.Z` quando houver release.

## 10. Agent harness

`AGENTS.md` é a porta de entrada e aponta para o harness, o workflow, o LLD e o design. As regras detalhadas de branches, commits, DoD, release e Figma ficam em [`workflow.md`](./workflow.md); este documento cobre toolchain, testes, CI e packaging. O `AGENTS.md` é o primeiro arquivo que um agente deve ler depois do `README.md`.

## 11. Gates do harness

| Gate | Critério |
|---|---|
| Instalação | `pnpm install --frozen-lockfile` |
| Verificação | `pnpm verify` (typecheck + lint + test) |
| Cobertura | `pnpm test:coverage` (90/85 em focus, persistence, logging, secrets, azure e windows; 90/80 em IPC/preload) |
| Performance | `pnpm test:perf` (10 mil sessões/logs e 500 itens no fake) |
| Build | `pnpm build` |
| Package | `pnpm package` + `pnpm verify:package` + smoke manual do instalador |
| Segredo | `pnpm secret:smoke` e `pnpm secret:smoke:packaged` no Windows |
| CI | Workflow `CI` verde no `windows-latest` |

A definição de pronto de tarefas, o fluxo de commits e o release estão em [`workflow.md`](./workflow.md).

**Gate da fase 3 (2026-11-22):** automatizado e verde — CSP/XSS com conteúdo hostil, foco/teclado/aria, PAT transitório, revisões, atalho com conflito/rollback, instância única, shutdown coordenado, smoke do keyring empacotado e smoke CDP da barra/painel/Settings. Validação manual concluída em 1 monitor a 100% (bandeja, atalho, Settings, energia e Narrator). Ressalvas aprovadas: soak de 8 h/1 monitor no lugar de 24 h/2 monitores e matriz física de 2/3 monitores não executada.

## 12. Ordem de execução

| Etapa | Entrega | Commit sugerido |
|---|---|---|
| 0 | Plano do harness, `AGENTS.md`, `.gitattributes`, `.editorconfig` | `chore: add project harness plan and agent guide` |
| 1 | Toolchain + walking skeleton (main/preload/bar/settings, IPC de saúde) | `chore: bootstrap electron-vite harness` |
| 2 | Test harness + CI | `test: add harness, fixtures and CI` |
| 3 | Segurança de build/package + smoke do keyring | `chore: add packaging and secret smoke checks` |
| 4 | Fase 1 do LLD (Focus + Persistence) | commits por módulo |
| 5 | Fase 2 do LLD (Secret Store, Logger, Gateway e IPC Bridge) | commits por módulo |

Cada etapa é um PR pequeno; o walking skeleton não implementa features reais.

**Status em 2026-11-22:** etapas 0–3 e fases 1–3 implementadas. Focus/Persistence, Secret Store, Logger, Gateway, IPC Bridge, Window & Shortcut Manager e Bar/Settings UI estão implementados, testados e ligados ao bootstrap; o app empacotado abre a barra, expande o painel, abre Settings e encerra de forma coordenada. Checklist de release concluído com ressalvas registradas; matriz física multi-monitor não executada.

## 13. Riscos e pendências

- **pnpm:** 12.21.0 habilitado via Corepack; `allowBuilds` fica em `pnpm-workspace.yaml`.
- **Keyring:** validado no Node e no app empacotado. O electron-builder avisa sobre binários opcionais de outras plataformas; o `win32-x64` está em `app.asar.unpacked` e é verificado por `verify:package`.
- **Electron/Chromium:** versões fixadas exatas em `package.json`; não usar `^`.
- **CI Windows:** build e package podem ser lentos; separar o job de package e rodar só em tag/manual.
- **Figma:** a documentação de design é um snapshot; a leitura REST está limitada até ~23/11/2026 21:19. O plugin local cobre edições; a página `AWA — New Concept` é a fonte.
- **CI remoto:** o job `Verify` roda em push/PR; o job `Package (tag/manual)` roda em tag ou `workflow_dispatch`.

## 14. Rastreabilidade

| Requisito/NFR | Como o harness contribui |
|---|---|
| NFR-9 (manutenibilidade) | TypeScript strict, testes, contratos, lint e CI |
| NFR-5 (segurança) | Preload mínimo, CSP, sandbox, testes de privacidade |
| NFR-2/NFR-3 (recursos/startup) | Walking skeleton leve; medições no CI/testes |
| NFR-7 (confiabilidade) | Crash harness e verificação do store |
| ADR-0001/0009 | electron-vite, electron-builder e NSIS |
| ADR-0006 | smoke do Credential Manager e `asarUnpack` |
| LLD §2.9 / §14 | Testabilidade, fakes, contract tests e performance |
