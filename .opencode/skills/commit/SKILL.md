---
name: Git Commit
description: Cria um commit git seguro e escopado no AWA, com Conventional Commits e verificação. Use somente quando o usuário pedir explicitamente para commitar.
---

# Commit

Procedimento para transformar mudanças locais em **um commit por intenção**, sem segredo e sem artefato. As regras canônicas estão em `docs/project/workflow.md` §2; esta skill apenas executa o fluxo.

## Pré-condições

- O usuário pediu para commitar; não faça commit por iniciativa própria.
- Não há merge, rebase, cherry-pick ou bisect em andamento.
- O escopo está claro: todas as mudanças, um caminho ou um conjunto de arquivos. Se estiver ambíguo, pergunte.

## Procedimento

1. **Leia o contrato.** Consulte `docs/project/workflow.md` §2 e, se houver `package.json`, a tabela de scripts em `docs/project/harness.md` §4.
2. **Inspecione antes de tocar no índice.**

   ```powershell
   git status --short
   git diff --stat
   git diff
   git diff --cached
   git log --oneline -5
   ```

   Verifique a branch atual e se já existe algo staged.

3. **Separe por intenção.** Agrupe arquivos que pertencem à mesma mudança. Se o diff misturar feature, refactor, formatação e docs sem relação, proponha dividir em commits; não use `git add -A` para “resolver”.
4. **Barreira de segurança.** Não stageie:
   - PAT, token, `.env`, credencial, header `Authorization` ou dado real de work item;
   - `.obsidian/`, `node_modules/`, `out/`, `release/`, `coverage/`, `dist/`, `*.log`, `tmp/`, `temp/`;
   - arquivo gerado que o repositório não versiona.

   Se encontrar segredo, pare e reporte; não tente “limpar” com novo commit sem orientação.

5. **Verifique o que for possível.** Se `package.json` tiver o script `verify`, rode `pnpm verify`. Se o pnpm não estiver disponível ou o harness ainda não existir, diga isso explicitamente e não invente comando. Para mudança só de documentação, a verificação pode ser revisão de links e consistência; registre o que foi feito.
6. **Stageie caminhos explícitos.**

   ```powershell
   git add -- <caminho1> <caminho2>
   git diff --cached --stat
   git diff --cached --check
   git diff --cached
   ```

   Confirme que o staged contém exatamente o que será commitado.

7. **Escreva a mensagem.** Use Conventional Commits:
   - formato: `tipo(escopo): resumo no imperativo`;
   - tipos: `feat`, `fix`, `docs`, `test`, `chore`, `refactor`, `perf`, `build`, `ci`;
   - escopos: `focus`, `persistence`, `secrets`, `azure`, `ipc`, `windows`, `tray`, `ui`, `harness`, `docs`, `design`;
   - resumo com até ~72 caracteres, sem ponto final;
   - corpo opcional explica o “porquê” e o comportamento; footer para breaking change.

   Exemplos:

   ```text
   docs(workflow): separate process rules from AGENTS
   feat(focus): add checkpoint recovery
   fix(persistence): keep outbox on append failure
   ```

8. **Não adicione atribuição automática.** Nada de `Co-authored-by`, “Generated with” ou assinatura de ferramenta, a menos que o usuário peça.
9. **Commit e confirme.**

   ```powershell
   git commit -m "<mensagem>"
   git log -1 --stat
   git status --short
   ```

10. **Pare no commit.** Não faça `push`, tag, amend de commit publicado ou reescrita de histórico sem pedido explícito.

## Condições de parada

- Mudanças não relacionadas que o usuário não autorizou separar.
- Segredo, PII ou artefato proibido no diff.
- `pnpm verify` falhando: reporte e não commite como se estivesse verde.
- Nenhuma mudança para commitar.
- Conflito, merge/rebase em andamento ou detached HEAD inesperado.

## Saída esperada

- Arquivos incluídos no commit.
- Mensagem usada.
- Verificação executada, ou por que não foi possível.
- Hash do commit e o que ficou fora.
