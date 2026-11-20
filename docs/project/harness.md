# HARNESS DO PROJETO — AWA

> **Status:** em execução — etapa 1 concluída
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Referências:** [README](../../README.md), [HLD](./hld.md), [LLD](./lld/README.md), [workflow](./workflow.md), [design V1](../design-new/README.md)

## 1. O que é o harness

Neste projeto, **harness** é a base mínima que permite construir, executar, testar, empacotar e evoluir o AWA com segurança **antes** de implementar as features. Ele não é a implementação do produto; é o contrato operacional do repositório.

O harness cobre cinco camadas:

1. **Toolchain** — Node, pnpm, Electron, React, TypeScript, electron-vite, electron-builder, Vitest, ESLint/Prettier.
2. **Walking skeleton** — app mínimo executável com main, preload, bar e settings, um IPC de saúde e as configurações de segurança.
3. **Test harness** — fakes, fixtures, contract tests, testes de crash, performance e privacidade.
4. **CI e release** — GitHub Actions no Windows, build, empacotamento NSIS e smoke checks.
5. **Agent harness** — `AGENTS.md` com comandos, mapa da arquitetura, invariantes e definição de pronto para humanos e agentes.

**Não é escopo do harness:** implementar Focus, Persistence, Gateway, IPC real, janelas, atalho, bandeja ou UI final. Esses módulos entram depois, usando o LLD como contrato.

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
│   └── design-new/
├── resources/                  # app.ico/tray.ico entram na etapa 3
├── src/
│   ├── main/
│   │   ├── ipc/
│   │   │   ├── app-info.ts
│   │   │   └── register.ts
│   │   └── index.ts
│   ├── preload/
│   │   ├── api.ts
│   │   └── index.ts
│   ├── renderer/
│   │   ├── bar.html
│   │   ├── settings.html
│   │   ├── bar/                # BarApp, main.tsx, bar.css
│   │   ├── settings/           # SettingsApp, main.tsx, settings.css
│   │   ├── shared/             # styles/tokens.css, base.css
│   │   └── test/               # setup.ts
│   └── shared/
│       └── contracts/
├── tests/                      # fakes/fixtures/contratos na etapa 2
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml         # allowBuilds do pnpm
├── tsconfig.json
├── tsconfig.node.json
├── tsconfig.web.json
├── electron.vite.config.ts
├── electron-builder.yml
├── vitest.config.mts
├── eslint.config.mjs
├── prettier.config.mjs
├── .editorconfig
├── .gitattributes
├── .node-version
├── .prettierignore
└── .gitignore
```

A etapa 1 cria `src/main/index.ts`, `src/main/ipc`, `src/preload`, os dois renderers e `src/shared`. As pastas de feature (`focus`, `persistence`, `secrets`, `azure`, `windows`, `tray`, `logging`) nascem com o primeiro código real; `tests/` e `scripts/` entram nas etapas 2 e 3.

`.opencode/` contém comandos e skills locais de agente; não entra no bundle do app.

## 4. Scripts

| Script | Efeito | Gate | Status |
|---|---|---|---|
| `pnpm dev` | electron-vite em modo desenvolvimento; abre o walking skeleton | Manual | Implementado |
| `pnpm typecheck` | `tsc -p tsconfig.node.json` + `tsc -p tsconfig.web.json` | CI | Implementado |
| `pnpm lint` | ESLint em `src`, com `--max-warnings 0` | CI | Implementado |
| `pnpm format` / `format:check` | Prettier em `src` e configs da raiz | `format:check` no CI | Implementado |
| `pnpm test` | Vitest (projetos node e jsdom) | CI | Implementado |
| `pnpm test:watch` | Vitest em watch | Local | Implementado |
| `pnpm test:coverage` | Cobertura V8 com thresholds | CI | Etapa 2 |
| `pnpm test:contract` | Suítes de contrato (FocusStorePort, SecretStore, HttpClient) | CI | Etapa 2 |
| `pnpm test:security` | API do preload, CSP, papéis IPC (quando existirem) | CI | Etapa 2 |
| `pnpm test:crash` | Injeção de falha no store e reabertura | CI (fase 1) | Etapa 2/fase 1 |
| `pnpm test:perf` | 10 mil sessões, p95 de load/append | CI (fase 1) | Etapa 2/fase 1 |
| `pnpm build` | electron-vite build de main/preload/bar/settings | CI | Implementado |
| `pnpm package` | build + electron-builder NSIS x64 | Manual/tag | Implementado |
| `pnpm verify` | `typecheck` + `lint` + `test` | CI e DoD | Implementado |
| `pnpm secret:smoke` | Escreve/lê/remove credencial de teste no Windows | Gate manual de release | Etapa 3 |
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
- `asarUnpack: ["**/*.node"]` para `@napi-rs/keyring` (etapa 3).
- Ícones `resources/app.ico` e `resources/tray.ico` entram na etapa 3; o pacote atual usa o ícone padrão do Electron.
- `win.target: nsis`, x64, `perMachine: false`, instalação por usuário.
- Sem assinatura, sem auto-update e sem publish.
- `artifactName` com versão e arquitetura.

### 5.4 Vitest

- Projeto `node`: ambiente `node`, inclui `src/main/**/*.test.ts`, `src/preload/**/*.test.ts` e `src/shared/**/*.test.ts`.
- Projeto `renderer`: ambiente `jsdom`, inclui `src/renderer/**/*.test.{ts,tsx}`, setup com cleanup do Testing Library.
- Sem rede: `fetch` mockado ou proibido nos testes unitários.
- Fakes compartilhados em `tests/helpers`; fixtures em `tests/fixtures` (etapa 2).
- Cobertura mínima inicial: 90% linhas / 85% branches para `src/main/focus` e `src/main/persistence`; 80% para os demais módulos críticos (etapa 2).
- Timeouts curtos; testes de performance com `performance.now()` e p95.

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
  - Usa os tokens do design V1 (`docs/design-new`).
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
- CI do GitHub Actions entra na etapa 2 e precisa ficar verde no Windows.
- O app empacotado abre e fecha; a barra e Settings são carregadas de bundles separados.
- Nenhum segredo, nenhum acesso de rede e nenhum `nodeIntegration` no renderer.
- `AGENTS.md` e este documento estão atualizados.

**Status em 2026-11-20:** os quatro comandos passaram; o smoke via CDP abriu a barra, leu `0.1.0 · win32` e abriu Settings. CI e smoke do keyring ainda não existem.

## 7. Test harness

### 7.1 Helpers e fakes

| Fake/helper | Uso |
|---|---|
| `FakeClock` | Mono + parede, avanço, saltos de NTP, congelamento |
| `FakeTimerPort` | Disparo manual de tick/checkpoint, sem timers reais |
| `InMemoryFocusStore` | `FocusStorePort` com read-only, falha e atraso |
| `InMemorySecretStore` | `SecretStore` sem Credential Manager |
| `FakeHttpClient` | Filas de respostas do Azure, timeout, 429, 5xx |
| `FaultyFileSystem` | Falha por etapa: open, write, fsync, rename, append |
| `RecordingLogger` | Captura eventos/campos e varredura de privacidade |
| `FakeScreen` / `FakeShortcut` / `FakeTray` | Window Manager sem Electron |
| `FakeAwa` | API do preload para testes de renderer |

### 7.2 Fixtures

- `store-v1-valid.json`, `store-v1-truncated.json`, `store-v1-too-new.json`, `store-v1-with-outbox.json`.
- `sessions-v1-10k.json`, `sessions-v1-partial.json`, `sessions-v1-scope-mismatch.json`.
- `cache-v1-valid.json`, `cache-v1-description.json` (teste de privacidade).
- `ado-wiql-200.json`, `ado-batch-200.json`, `ado-batch-partial.json`, `ado-states-200.json`, `ado-errors-*.json`.
- `bar-state.json`, `settings-state.json`, `details-200.json`.

### 7.3 Contratos e crash

- `FocusStorePort`: mesma suíte contra fake e `LocalStore` real em diretório temporário.
- `SecretStore`: fake; smoke real no Windows.
- `HttpClient`/Gateway: fixtures e fake; nenhuma chamada de rede no CI.
- Crash do store: falha injetada em cada etapa da escrita; recarga e invariantes.
- Performance: 10 mil sessões (load ≤ 150 ms p95; append ≤ 100 ms p95; checkpoint ≤ 20 ms p95).

### 7.4 Privacidade e segurança

- Varredura dos três arquivos do store e dos logs por PAT, título, descrição, critério e header Basic.
- Snapshot da superfície `window.awa` (sem getter de PAT, sem `invoke` genérico).
- Teste de CSP de produção (`connect-src 'none'`, `object-src 'none'`, sem `unsafe-eval`).
- Teste de papéis IPC quando a fase 2 chegar: Bar não chama Settings e vice-versa.
- Nenhum `console.log` de payload em produção.

## 8. CI

`.github/workflows/ci.yml`:

```text
on: push/PR em main + workflow_dispatch
runs-on: windows-latest
steps:
  checkout
  setup-node 24 com cache pnpm
  corepack enable / pnpm install --frozen-lockfile
  pnpm typecheck
  pnpm lint
  pnpm format:check
  pnpm test:coverage
  pnpm build
```

- Job de package (`workflow_dispatch` ou tag) roda `pnpm package` e publica o artefato NSIS.
- Sem code signing e sem auto-update.
- O smoke do `@napi-rs/keyring` é manual no app empacotado; o CI pode rodar um job opcional no Windows com uma credencial de teste, mas não é gate inicial.
- Cache: store do pnpm; dependências nativas via N-API não exigem rebuild.
- Branch protection: exigir o workflow `CI` no `main`.

## 9. Release harness

- `electron-builder.yml` com NSIS x64 por usuário, `asarUnpack` para `.node`, `extraResources` para ícones.
- `pnpm package` gera o instalador e o artefato com versão.
- `scripts/verify-package.mjs`:
  - confirma `app.asar.unpacked` com o binário do keyring;
  - confirma `tray.ico`/`app.ico` nos recursos;
  - confirma que `out/renderer/bar.html` e `settings.html` existem.
- Checklist manual de release: instalar, abrir, abrir Settings, fechar, reabrir, verificar que a barra não recria duplicada, smoke do keyring, desinstalar.
- Versão em `package.json`; tags `vX.Y.Z` quando houver release.

## 10. Agent harness

`AGENTS.md` é a porta de entrada e aponta para o harness, o workflow, o LLD e o design. As regras detalhadas de branches, commits, DoD, release e Figma ficam em [`workflow.md`](./workflow.md); este documento cobre toolchain, testes, CI e packaging. O `AGENTS.md` é o primeiro arquivo que um agente deve ler depois do `README.md`.

## 11. Gates do harness

| Gate | Critério |
|---|---|
| Instalação | `pnpm install --frozen-lockfile` |
| Verificação | `pnpm verify` (typecheck + lint + test) |
| Build | `pnpm build` |
| Package | `pnpm package` + smoke manual do instalador |
| Segredo | `pnpm secret:smoke` no Windows/empacotado |
| CI | Workflow `CI` verde no `windows-latest` |

A definição de pronto de tarefas, o fluxo de commits e o release estão em [`workflow.md`](./workflow.md).

## 12. Ordem de execução

| Etapa | Entrega | Commit sugerido |
|---|---|---|
| 0 | Plano do harness, `AGENTS.md`, `.gitattributes`, `.editorconfig` | `chore: add project harness plan and agent guide` |
| 1 | Toolchain + walking skeleton (main/preload/bar/settings, IPC de saúde) | `chore: bootstrap electron-vite harness` |
| 2 | Test harness + CI | `test: add harness, fixtures and CI` |
| 3 | Segurança de build/package + smoke do keyring | `chore: add packaging and secret smoke checks` |
| 4 | Fase 1 do LLD (Focus + Persistence) | commits por módulo |

Cada etapa é um PR pequeno; o walking skeleton não implementa features reais.

**Status em 2026-11-20:** etapas 0 e 1 concluídas localmente; a etapa 2 (test harness + CI) é a próxima.

## 13. Riscos e pendências

- **pnpm:** 12.21.0 habilitado via Corepack; `allowBuilds` fica em `pnpm-workspace.yaml`.
- **Electron + `@napi-rs/keyring`:** validar o binário pré-compilado e o `asarUnpack` no app empacotado antes de investir na fase 1.
- **Electron/Chromium:** versões fixadas exatas em `package.json`; não usar `^`.
- **CI Windows:** build e package podem ser lentos; separar o job de package e rodar só em tag/manual.
- **Figma:** a documentação de design é um snapshot; a leitura REST está limitada até ~23/11/2026 21:19. O plugin local cobre edições; a página `AWA — New Concept` é a fonte.
- **Remote pessoal:** o push falhou porque a credencial ativa do GitHub não enxerga `EriclesRibeiro/awa-focus-assistant`; autenticar a conta dona ou ajustar o remote antes de publicar.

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
