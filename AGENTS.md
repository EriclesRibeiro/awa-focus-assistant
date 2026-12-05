# AGENTS — AWA

Guia de entrada para agentes de código. Leia antes de editar.

## Ordem de leitura

1. [`README.md`](README.md) — visão do repositório.
2. [`docs/project/brief.md`](docs/project/brief.md) — problema, escopo e sucesso.
3. [`docs/project/hld.md`](docs/project/hld.md) — arquitetura e NFRs.
4. [`docs/adr/README.md`](docs/adr/README.md) — decisões duráveis.
5. [`docs/project/lld/README.md`](docs/project/lld/README.md) — baseline e índice do LLD.
6. O LLD do componente em que você vai trabalhar.
7. [`docs/project/harness.md`](docs/project/harness.md) — toolchain, testes, CI e packaging.
8. [`docs/project/workflow.md`](docs/project/workflow.md) — branches, commits, DoD, release e Figma.
9. [`docs/design-v0.1.0/README.md`](docs/design-v0.1.0/README.md) — design V1 aprovado.
10. [`docs/design-v0.2.0/README.md`](docs/design-v0.2.0/README.md) — reestruturação visual V2 (implementada em `main`, ainda não publicada).

## Estado atual

- O repositório contém documentação, o plugin local do Figma e o harness nas etapas 1–3 (walking skeleton, test harness/CI e packaging/keyring).
- A fase 1 do LLD (**Focus & Timer + Persistence**) está implementada, testada e ligada ao bootstrap.
- A fase 2 está concluída: **Secret Store, Logger, Gateway e IPC Bridge** implementados e ligados ao bootstrap.
- A fase 3 está implementada e testada: **Window & Shortcut Manager** e **Bar UI/Settings UI** integrados ao bootstrap. O checklist de release foi concluído em 22/11/2026 com ressalvas registradas: 1 monitor a 100%, soak de 8 h/1 monitor e matriz física de 2/3 monitores não executada.
- A versão **v0.1.0** foi publicada em 22/11/2026 como instalador NSIS x64, sem assinatura e sem auto-update.
- O design aprovado está na página `AWA — New Concept` do Figma.
- A **V2 visual** está implementada em `main` e especificada em [`docs/design-v0.2.0`](docs/design-v0.2.0/README.md) (sinal mínimo na borda, interação por clique, âncora configurável, pausa e revelação do painel). **Ainda não foi publicada**: v0.1.0 continua sendo o instalador vigente.
- A marca da **v0.1.0** é a **AWA 03 — Uma de muitas**, documentada em [`docs/design-v0.1.0/assets/brand`](docs/design-v0.1.0/assets/brand/README.md). A marca da **V2** é a **constelação**, em [`docs/design-v0.2.0/assets/brand`](docs/design-v0.2.0/assets/brand/README.md), já aplicada a `resources/app.ico` e `resources/tray.ico`. Mudanças de asset não reiniciam o processo em teste.

## Comandos

Disponíveis no projeto:

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm verify
pnpm test
pnpm test:coverage
pnpm test:contract
pnpm test:security
pnpm test:perf
pnpm build
pnpm package
pnpm verify:package
pnpm secret:smoke
pnpm secret:smoke:packaged
pnpm smoke:app
pnpm soak:app
pnpm format:check
pnpm clean
```

`secret:smoke` cria e remove uma credencial temporária no Windows Credential Manager. Os testes de performance de Focus, Persistence, Logger e Gateway rodam com `pnpm test:perf`. Não invente scripts que ainda não estão no `package.json`.

## Invariantes

- O **main** é o dono do estado, do timer e do store; renderers são views.
- Uma única instância; o store é escrito apenas pelo main.
- O PAT existe apenas no main e no Windows Credential Manager. Nunca em renderer, log, store, URL ou resposta de IPC.
- Título, descrição e critérios de work item são conteúdo não confiável: renderizar como texto, sem HTML ativo.
- O renderer não tem Node, `require`, `process`, `ipcRenderer` ou `fetch` livre.
- IPC por papel: comandos de credencial só da Settings; a Bar não tem getter/setter de PAT.
- Sessões são a fonte de verdade do tempo; o total é derivado, nunca persistido.
- UTC no repouso; duração vem de relógio monotônico.
- Sem rede em testes unitários; sem retry automático no Azure.

## Fluxo de trabalho

As regras detalhadas ficam em [`docs/project/workflow.md`](docs/project/workflow.md): branches, Conventional Commits, PR, definição de pronto, release e Figma. O toolchain, os testes e o CI ficam em [`docs/project/harness.md`](docs/project/harness.md). Não duplique regras aqui; atualize o documento dono.

Skills locais em `.opencode/`: `/commit` (skill `commit`), `/review` (skill `code-review`), `/plan` (skill `plan`), `/release` (skill `release`), `/fix` (skill `fix`), `/feature` (skill `feature`) e `/refactor` (skill `refactor`). Elas executam este fluxo e o DoD; não substituem CI, lint ou testes.

## Quando houver dúvida

- Se a decisão mudar arquitetura, atualize o HLD/ADR antes do código.
- Se faltar requisito no LLD, registre a lacuna e pergunte; não invente.
- Prefira mudanças pequenas e testáveis; o harness existe para isso.
