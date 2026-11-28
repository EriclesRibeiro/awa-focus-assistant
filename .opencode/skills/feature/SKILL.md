---
name: Feature
description: Implementa uma funcionalidade do AWA pelo fluxo brief, HLD/LLD/ADR, código, testes, documentação e verificação. Use quando o usuário pedir uma feature ou mudança de comportamento esperado.
---

# Feature

Fluxo para adicionar comportamento novo sem esconder decisões de arquitetura no código. As regras canônicas estão em [workflow.md](../../../docs/project/workflow.md), [harness.md](../../../docs/project/harness.md) e nos LLDs.

## Regras

- **Feature, não bug/refactor:** comportamento defeituoso usa `/fix`; mudança de estrutura sem comportamento novo usa `/refactor`.
- **Decisão antes do código:** arquitetura/NFR/runtime → HLD + ADR; decisão técnica durável → ADR; detalhe implementável/schema/API → LLD do componente.
- **Escopo explícito:** sem problema, usuário, resultado e critérios de aceite, não implemente.
- **Um commit por intenção:** não misture feature, refactor, formatação e docs não relacionados.
- **Segurança por padrão:** PAT só no main/Credential Manager; renderer sem Node; IPC por papel; conteúdo de work item sempre texto.
- **Pare no primeiro vermelho:** contrato indefinido, requisito ambíguo, teste/CI vermelho ou escopo crescendo.

## 0. Enquadrar

Registre, sem dados sensíveis:

```markdown
Problema/usuário:
Resultado esperado:
Fora de escopo:
Critérios de aceite:
FR/NFR afetados:
Risco/rollback:
```

Se o requisito não existir no brief/HLD, atualize o documento dono ou peça decisão. Não invente contrato.

Classifique a mudança:

- arquitetura, limites, NFR ou runtime → HLD + ADR;
- decisão técnica durável (store, segurança, API) → ADR;
- schema, algoritmo, contrato ou detalhe implementável → LLD do componente;
- visual/UX/medidas/componentes → `docs/design-v0.1.0` + LLD da UI;
- schema do store → LLD de Persistence + teste de migração;
- contrato IPC → LLD de IPC + versionamento + testes de papel;
- contrato Azure → LLD do Gateway + fixtures/contract tests.

## 1. Planejar

```powershell
git fetch --tags
git status --short
git switch -c feat/<slug>
```

- Quebre em fatias verticais testáveis; evite “big bang”.
- Defina o menor caminho que entrega o critério de aceite.
- Liste os arquivos/módulos afetados e os invariantes que não podem mudar.
- Se houver UI, defina estados vazio/loading/erro, foco, teclado e DPI.
- Se houver dado novo, defina schema, migração, cache e recuperação.
- Se houver rede, defina timeout, erro, retry explícito e comportamento offline.

## 2. Implementar

- Atualize primeiro o LLD/ADR/design quando a decisão ainda não estiver registrada.
- Implemente no main o estado, timer, store e segredos; renderer é view.
- Adicione validação Zod na borda IPC e mantenha os canais explícitos.
- Renderize conteúdo de work item como texto, sem HTML ativo.
- Não adicione dependência sem justificar no ADR/PR e verificar licença/segurança.
- Não introduza rede no caminho do timer.
- Mantenha o comportamento existente coberto pelos testes.

## 3. Testar

Ordem mínima:

```powershell
pnpm format:check
pnpm verify
pnpm build
```

Conforme o componente:

- contrato/API: `pnpm test:contract`.
- segredo/IPC/CSP: `pnpm test:security`.
- timer/store/performance: `pnpm test:perf`.
- UI: testes de renderer, `axe`, teclado e foco.
- packaging/Windows: `pnpm package`, `pnpm verify:package`, `pnpm smoke:app`.
- docs alterados: `node .opencode/skills/release/references/check-encoding.mjs`.

Inclua testes de sucesso, erro e caminhos de borda. Feature sem teste de aceite não está pronta.

## 4. Documentar

- Atualize o brief/HLD/LLD/ADR/design afetados.
- Atualize README/AGENTS/harness se o comando, estrutura ou estado mudar.
- Adicione screenshots para UI.
- Registre decisões e riscos no PR/commit.
- Se a feature muda o usuário, prepare notas de release; não publique sem `/release`.

## 5. Commit, PR e CI

Use a skill `commit`; um commit por intenção.

```powershell
git add -- <arquivos>
git diff --cached --check
git grep --cached -n -E "BEGIN (RSA|OPENSSH|EC|PRIVATE) KEY|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}" -- .
# exit 1 = nenhum segredo; match = bloqueio.
git commit -m "feat(<scope>): <resultado>" -m "<critério de aceite, testes e riscos>"
git push
```

PR é opcional na V1, mas o CI precisa ficar verde. Faça self-review do diff e confirme que não há arquivos gerados, segredos ou mudanças fora do escopo.

## 6. Fechar

Reporte:

- problema/resultado e critérios de aceite;
- decisões registradas (HLD/ADR/LLD/design);
- arquivos e contratos tocados;
- testes/comandos/CI verdes;
- riscos, rollback e impacto de release;
- se a feature está só na `main` ou exige versão menor (`v0.x.0`).

Não declare “pronto” sem critério de aceite, teste e verificação.

## Critérios de parada

- problema/usuário/resultado ou critério de aceite ausente;
- decisão de arquitetura/contrato sem HLD/ADR/LLD;
- requisito de segurança/privacidade em conflito com os invariantes;
- escopo crescendo para refactor ou outra feature;
- `pnpm verify`, build, package, smoke ou CI falhou;
- dependência nova sem avaliação.
