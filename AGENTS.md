# AGENTS — AWA

Guia operacional para agentes de código que trabalham neste repositório. Leia este arquivo antes de editar.

## Ordem de leitura

1. [`README.md`](README.md) — visão do repositório.
2. [`docs/project/brief.md`](docs/project/brief.md) — problema, escopo e critérios de sucesso.
3. [`docs/project/hld.md`](docs/project/hld.md) — arquitetura e NFRs.
4. [`docs/adr/README.md`](docs/adr/README.md) — decisões duráveis.
5. [`docs/project/lld/README.md`](docs/project/lld/README.md) — baseline compartilhado.
6. O LLD do componente em que você vai trabalhar.
7. [`docs/project/harness.md`](docs/project/harness.md) — toolchain, testes, CI e gates.
8. [`docs/design-new/README.md`](docs/design-new/README.md) — design V1 aprovado.

## Estado atual

- O repositório contém **documentação** e o **plugin local do Figma**; a implementação do app ainda não começou.
- O próximo passo é o harness (walking skeleton) descrito em `docs/project/harness.md`.
- O design aprovado está na página `AWA — New Concept` do Figma. O `Page 1` é o modelo antigo e **não deve ser usado como referência**.
- Os commits usam a identidade local `EriclesRibeiro`; não altere o global sem pedido explícito.

## Comandos (após o bootstrap do harness)

```powershell
pnpm install
pnpm dev
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:coverage
pnpm build
pnpm package
pnpm secret:smoke
pnpm verify
```

Enquanto o harness não existir, consulte `docs/project/harness.md` para a ordem de implementação. Não invente scripts que ainda não estão no `package.json`.

## Estrutura

- `src/main` — processo principal: bootstrap, focus, persistence, secrets, azure, ipc, windows, tray, logging.
- `src/preload` — única ponte tipada para o renderer.
- `src/renderer/bar` e `src/renderer/settings` — dois entry points separados.
- `src/shared` — tipos e contratos puros; sem Electron/React/`fs`.
- `tests` — helpers, fixtures, contratos, segurança e performance.
- `docs` — brief, HLD, ADRs, LLD, harness e design.

## Invariantes

- O **main** é o dono do estado, do timer e do store. Renderers são views.
- Uma única instância do app; o store é escrito apenas pelo main.
- O PAT existe apenas no main e no Windows Credential Manager. Nunca em renderer, log, store, URL ou resposta de IPC.
- Título, descrição e critérios de work item são conteúdo não confiável: renderizar como texto, sem HTML ativo.
- O renderer não tem Node, `require`, `process`, `ipcRenderer` ou `fetch` livre.
- IPC por papel: comandos de credencial só da Settings; a Bar não tem getter/setter de PAT.
- Sessões são a fonte de verdade do tempo; não persistir total acumulado.
- Datas em UTC no repouso; duração vem de relógio monotônico.
- Sem rede em testes unitários; sem retry automático no Azure.

## Definição de pronto

1. `pnpm verify` passa.
2. Testes cobrem o comportamento e os caminhos de erro.
3. `pnpm build` passa; packaging quando aplicável.
4. Sem segredo/PII em log ou store.
5. Contratos do LLD respeitados; decisão durável nova registrada em ADR.
6. Documentação afetada atualizada.
7. Sem `Page 1`, `.obsidian/`, `node_modules/` ou `out/`/`release/` no diff.

## Commits

- Mensagens no padrão Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- Um commit por intenção; não misture refactor amplo com feature.
- Não reescreva commits já publicados sem confirmação.
- O remote é a conta pessoal `EriclesRibeiro`; o histórico local já está com esse autor.

## Figma

- A página de design é `AWA — New Concept` (arquivo `AWA Focus Assistant - Concept`).
- O plugin local em [`docs/design-new/plugin`](docs/design-new/plugin/README.md) edita o design sem MCP.
- O MCP/REST do Figma está limitado no plano Starter; não tente contornar limites. Quando a leitura voltar, reextráia com `fetch`/`build` para `docs/design-new`.
- Não altere a `Page 1` (modelo antigo) nem o arquivo sem pedido explícito.

## Quando houver dúvida

- Se uma decisão mudar arquitetura, pare e atualize o HLD/ADR antes do código.
- Se um requisito não estiver no LLD, não o invente; registre a lacuna e pergunte.
- Prefira mudanças pequenas e testáveis; o harness existe para isso.
