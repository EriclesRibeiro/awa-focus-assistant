---
name: Fix
description: Corrige um bug do AWA com triagem, reprodução, teste de regressão, correção mínima, verificação e decisão de patch release. Use quando o usuário pedir para corrigir um comportamento defeituoso.
---

# Fix

Fluxo para corrigir um bug sem transformar a correção em feature, refactor amplo ou mudança silenciosa de contrato. As regras canônicas são [workflow.md](../../../docs/project/workflow.md), [harness.md](../../../docs/project/harness.md) e o LLD do componente.

## Regras

- **Bug, não feature:** se a mudança altera comportamento esperado, contrato, schema ou arquitetura, pare e trate como feature/ADR.
- **Sem reprodução, sem correção:** primeiro reproduza o defeito. Se não for possível, registre o que falta e não marque como corrigido.
- **Teste primeiro:** adicione um teste de regressão que falha antes e passa depois. Bug sem teste não está pronto.
- **Correção mínima:** não misture refactor, formatação ou limpeza de código não relacionada.
- **Segurança:** nunca copie PAT, header, título/descrição real de work item ou dado pessoal para issue, teste, log ou commit. Se o bug envolve segredo, IPC, CSP, store ou packaging, use o [checklist de segurança](../code-review/references/security-checklist.md).
- **Contrato:** mudança de IPC, schema, Azure ou UI exige LLD atualizado antes do código; decisão durável exige ADR.
- **Pare no primeiro vermelho:** reprodução incerta, teste falhando, CI vermelho ou escopo crescendo interrompe o fluxo.

## 0. Triagem

Registre, sem dados sensíveis:

```markdown
Sintoma:
Esperado:
Repro (passos):
Versão/tag:
Ambiente (Windows/DPI/monitor):
Componente/LLD:
Severidade (bloqueia release / regressão / cosmético):
Evidência (log redigido, screenshot):
```

Pergunte só o que faltar. Não peça o PAT nem o conteúdo completo de um work item.

Classifique:

- **Regressão de release:** funcionava em `vX.Y.Z` e quebrou depois.
- **Bug novo:** nunca funcionou como esperado.
- **Incidente de segurança/privacidade:** pare o fluxo normal, avalie exposição e rotação de credencial antes de qualquer commit.

## 1. Reproduzir

```powershell
git fetch --tags
git status --short
git switch -c fix/<slug>
```

- Reproduza no menor nível possível: unitário, contrato, renderer ou app empacotado.
- Escreva o teste de regressão no nível que captura a causa, não apenas o sintoma.
- Rode o teste e confirme que ele falha pelo motivo correto.
- Se o bug só aparecer no app empacotado/instalado, registre o comando e a evidência; use `pnpm package` + `pnpm smoke:app` depois.

## 2. Diagnosticar

- Leia o LLD do componente e os invariantes do `AGENTS.md`.
- Use logs redigidos; não habilite debug que imprima PAT ou conteúdo de work item.
- Identifique a causa raiz. Não corrija apenas a mensagem, o CSS ou o sintoma se o estado/contrato estiver errado.
- Verifique impacto em dados existentes, migração, cache, outbox, credenciais e usuários da versão atual.
- Se a correção exigir mudança de contrato/schema/arquitetura, atualize LLD/ADR e peça aprovação antes de implementar.

## 3. Implementar

- Faça a menor mudança que corrige a causa.
- Preserve os invariantes: main é dono do estado, PAT só no main/Credential Manager, renderer sem Node, conteúdo sempre texto.
- Atualize tipos, validações e testes afetados.
- Não altere comportamento não relacionado nem formate arquivos fora do escopo.
- Se tocar UI, cubra estados vazio/loading/erro e foco visível.

## 4. Verificar

Ordem mínima:

```powershell
pnpm format:check
pnpm test <teste-de-regressao>
pnpm verify
pnpm build
```

Conforme o componente:

- IPC/segurança: `pnpm test:security` e `pnpm test:contract`.
- Timer/store/performance: `pnpm test:perf`.
- Packaging/Windows: `pnpm package`, `pnpm verify:package`, `pnpm smoke:app`.
- UI/acessibilidade: testes de renderer e `axe`; screenshot antes/depois se visual.
- Documentos alterados: `node .opencode/skills/release/references/check-encoding.mjs`.

Confirme que o teste de regressão passa e que os testes vizinhos não quebraram.

## 5. Documentar e decidir o release

- Atualize o LLD/README/design afetado.
- Registre a causa raiz e o teste no commit/PR.
- Se o bug afeta usuários da versão publicada:
  - correção entra em `vX.Y.(Z+1)` (patch);
  - use a skill `/release` para validar, taggear e publicar;
  - não mova a tag existente nem publique sem autorização.
- Se for correção interna sem impacto no usuário, pode entrar na próxima versão; diga isso explicitamente.
- Atualize as release notes/known issues quando o patch for publicado.

## 6. Commit, push e CI

Use a skill `commit`; um commit por intenção.

```powershell
git add -- <arquivos>
git diff --cached --check
git grep --cached -n -E "BEGIN (RSA|OPENSSH|EC|PRIVATE) KEY|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}" -- .
# exit 1 = nenhum segredo; match = bloqueio.
git commit -m "fix(<scope>): <resultado>" -m "<causa raiz, regressão e verificação>"
git push
```

Aguarde o CI verde e faça self-review do diff. PR é opcional na V1, mas o CI é obrigatório.

## 7. Fechar

Reporte:

- causa raiz;
- arquivos tocados;
- teste de regressão adicionado;
- comandos/CI verdes;
- se a correção está só na `main` ou foi publicada em patch;
- rollback/mitigação, se aplicável.

Não declare “corrigido” sem reprodução, teste e verificação.

## Critérios de parada

- não consegue reproduzir ou o comportamento esperado é ambíguo;
- a correção exige mudança de contrato, schema, arquitetura ou UI sem LLD/ADR;
- o bug expõe PAT/segredo ou dado sensível;
- o escopo cresce para refactor/feature;
- `pnpm verify`, package, smoke ou CI falhou;
- não há teste de regressão possível e o usuário não aprovou evidência manual.
