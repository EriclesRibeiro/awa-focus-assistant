# WORKFLOW — AWA

> **Status:** proposta para revisão
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Referências:** [AGENTS](../../AGENTS.md), [harness](./harness.md), [LLD](./lld/README.md), [HLD](./hld.md), [design V1](../design-v0.1.0/README.md)

## 1. Objetivo

Este documento define **como o trabalho acontece**: branches, commits, revisão, definição de pronto, release, mudanças de design e decisões. Ele não repete toolchain, testes, CI ou empacotamento — isso fica no [harness](./harness.md).

O `AGENTS.md` é a porta de entrada e aponta para cá. As regras detalhadas têm um único dono: este arquivo.

## 2. Branches e commits

- `main` é a linha principal; mudanças entram por branches curtas:
  - `feat/<slug>` — funcionalidade;
  - `fix/<slug>` — correção;
  - `docs/<slug>` — documentação;
  - `test/<slug>` — testes/harness;
  - `chore/<slug>` — tooling, build, dependências.
- Mensagens no padrão **Conventional Commits**:
  - `feat(focus): add checkpoint recovery`
  - `fix(persistence): keep outbox on append failure`
  - `docs(lld): align UI with approved concept`
  - `test(store): cover crash between state and sessions`
- Um commit por intenção. Não misture refactor amplo com feature ou mudança de formatação com correção.
- Não reescreva commits já publicados sem confirmação; force-push em `main` é proibido.
- Commits não contêm segredos, PAT, tokens, dados reais de work item ou caminhos pessoais.

## 3. Pull requests e revisão

- O projeto é single-user na V1; PR é opcional, mas o **CI precisa estar verde** antes de mergear.
- Um PR deve ter:
  - o que muda e por quê;
  - requisito/LLD relacionado;
  - comandos executados (`pnpm verify`, `pnpm build`, `pnpm package` quando aplicável);
  - riscos e rollback;
  - screenshots para mudanças visuais.
- PRs pequenos, por módulo ou intenção. Evite “big bang”.
- Self-review obrigatório: diff completo, sem arquivos gerados/segredos, sem mudanças fora do escopo.
- Não mergeie com CI vermelho, conflito pendente ou DoD incompleta.

## 4. Definição de pronto (DoD)

Uma tarefa só está pronta quando:

1. **Verificação:** `pnpm verify` passa (typecheck + lint + test).
2. **Testes:** comportamento novo e caminhos de erro têm teste; contract tests quando há porta/contrato; `pnpm test:perf` local quando a mudança toca timer, store ou logger.
3. **Build:** `pnpm build` passa; se afetar packaging, `pnpm package` e o smoke manual passam.
4. **Segurança/privacidade:** nenhum PAT, título, descrição, critério ou header em log/store; renderer sem Node; IPC por papel.
5. **Contrato:** LLD do componente respeitado; decisão durável nova registrada em ADR; HLD atualizado se a arquitetura mudar.
6. **Documentação:** LLD/design/README afetados atualizados; links válidos.
7. **Diff limpo:** sem `.obsidian/`, `node_modules/`, `out/`, `release/`, `coverage/`, artefatos temporários ou segredos.
8. **Aceite:** os critérios de aceite da tarefa foram verificados e registrados no PR/commit.

Para mudanças de UI, inclua também: estados vazio/loading/erro, foco visível, texto ≥ 11 px (labels uppercase) / 12 px (meta) / 14 px (corpo), contraste AA e comportamento em 100%/150% de DPI.

## 5. Fluxo de decisões

| Tipo de mudança | Onde registrar antes do código |
|---|---|
| Arquitetura, limites, NFR, escolha de runtime | HLD + ADR |
| Decisão técnica durável (store, segurança, API) | ADR |
| Detalhe implementável (schema, contrato, algoritmo) | LLD do componente |
| Visual/UX, medidas, componentes | `docs/design-v<versão-alvo>` (a publicada fica em `design-v<versão-atual>`) + LLD da UI |
| Mudança de schema do store | LLD de Persistence + teste de migração |
| Mudança de contrato IPC | LLD de IPC + versionamento + testes de papel |
| Mudança de contrato do Azure | LLD do Gateway + fixtures/contract tests |

Se a decisão ainda não está no HLD/ADR, **pare e resolva antes** de implementar. O LLD não pode esconder uma decisão de arquitetura.

## 6. Release

- Versão **semver** em `package.json`; tag `vX.Y.Z` quando houver release.
- `pnpm package` gera o NSIS x64 por usuário; sem assinatura e sem auto-update.
- Checklist manual de release:
  1. Instalar em uma máquina limpa (ou perfil limpo).
  2. Abrir a barra; abrir/fechar Settings; verificar instância única.
  3. Verificar o smoke do `@napi-rs/keyring`.
  4. Verificar barra, foco, timer, atalho e bandeja.
  5. Rodar `pnpm smoke:app` no build empacotado (barra, painel, Settings, instância única e shutdown).
  6. Rodar `pnpm soak:app` para o gate de 24 h de memória/CPU.
  7. Verificar que o app não cria dados/segredos fora de `userData`/Credential Manager.
  8. Desinstalar e confirmar que os dados do usuário permanecem/foram removidos conforme esperado.
- Rollback: reinstalar o instalador anterior; não há atualização automática.
- O release é manual; não publique artefatos sem aprovação explícita.
- O checklist detalhado, com a matriz de monitores/DPI/Acessibilidade e o gate automatizado, fica em [`release-checklist.md`](./release-checklist.md).

## 7. Figma e design

- Fonte de design: página **`AWA — New Concept`** do arquivo `AWA Focus Assistant - Concept`.
- Edições no Figma usam o **plugin local** em [`docs/design-v0.1.0/plugin`](../design-v0.1.0/plugin/README.md); ele não consome MCP.
- O MCP/REST do Figma está limitado no plano atual. Não contorne limites; quando a leitura REST voltar, rode `fetch` + `build` para atualizar `docs/design-v0.1.0`.
- Mudanças visuais: atualize o design primeiro, depois o LLD da UI (medidas, estados, tokens). Evite “código primeiro” para decisões visuais duráveis.
- Exporte ícones/logo em SVG; o ícone da bandeja/app em ICO multi-resolução fica em `resources/`.
- Não altere o arquivo Figma nem a página atual sem pedido explícito.

### Pastas de design

O nome da pasta é a versão que ela descreve:

| Pasta | Papel |
| --- | --- |
| `docs/design-v<versão>/` | design daquela versão: `design-v0.1.0` (publicada) e `design-v0.2.0` (em desenvolvimento) |
| `docs/design-v<versão>/archive/` | exploração descartada daquela versão; não é referência de implementação |

Ao começar uma versão nova, crie `design-v<próxima-versão>`; ao publicá-la, a pasta já está com o nome
certo e a anterior permanece como histórico. Não existe etapa de promoção nem renomeação. Não use
`design-new`, `design-v2` ou nome de feature: a pasta é sempre uma versão.

## 8. Trabalho de agentes

1. Leia `AGENTS.md` e o LLD do componente.
2. Confirme o estado atual e o próximo passo do harness.
3. Faça um plano curto; se faltar requisito, pergunte em vez de inventar.
4. Implemente em mudanças pequenas; rode `pnpm verify` e os testes específicos.
5. Atualize a documentação afetada; registre decisões duráveis.
6. Resuma o que mudou, comandos executados e riscos.

Não execute scripts que ainda não existem no `package.json`; o harness é a fonte dos comandos.

### Skills e comandos locais

- `/feature` carrega a skill `feature`; `/fix` a `fix`; `/refactor` a `refactor`; `/plan` a `plan`; `/commit` a `commit`; `/review` a `code-review`; `/release` a `release`. As definições ficam em `.opencode/skills/` e `.opencode/commands/`.
- As skills são procedimentos finos: leem este documento, o harness e o LLD; não duplicam regras.
- `commit` só roda quando o usuário pede; `code-review` é read-only por padrão.
- Skill não substitui CI, lint ou teste: invariantes devem virar teste sempre que possível.
- Novas skills devem ser project-local, ter descrição precisa e referenciar o documento dono.

## 9. Gates

| Gate | Critério |
|---|---|
| Harness | `pnpm install --frozen-lockfile`, `pnpm verify`, `pnpm build`, `pnpm package` e smoke do keyring no Windows |
| Fase 1 | Testes de Focus/Persistence, crash, 10 mil sessões e privacidade |
| Fase 2 | Contract tests do Gateway, autorização IPC, redaction e keyring |
| Fase 3 | Matriz de monitores/DPI, atalho, bandeja, 24 h de CPU/memória, CSP/XSS |
| Release | DoD + checklist manual + aprovação |

## 10. Referências

- [AGENTS](../../AGENTS.md)
- [Harness](./harness.md)
- [LLD por componente](./lld/README.md)
- [HLD](./hld.md)
- [ADRs](../adr/README.md)
- [Design V1](../design-v0.1.0/README.md)
