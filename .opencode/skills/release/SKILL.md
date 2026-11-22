---
name: Release
description: Executa o release AWA do preflight à publicação, incluindo documentação, validação completa, packaging, CI, tag, artefato do CI, draft e aprovação. Use somente quando o usuário pedir release, tag ou publicação.
---

# Release

Fluxo operacional do release AWA. As regras canônicas são [workflow.md](../../../docs/project/workflow.md) §6, [release-checklist.md](../../../docs/project/release-checklist.md) e [harness.md](../../../docs/project/harness.md). Esta skill executa; não duplica as regras.

## Regras

- **Autorização explícita:** não crie tag nem publique release sem o usuário pedir. Draft também é um artefato externo; só crie quando o release estiver autorizado.
- **Waiver não é aprovação:** item não executado só pode ser marcado como `Waived` com autorização explícita do usuário e evidência registrada. Nunca marque como `[x]` validado.
- **Pare no primeiro vermelho:** teste, CI, package, hash, encoding ou documentação inconsistente interrompe o fluxo.
- **Sem atalhos destrutivos:** nada de `git add -A`, `git push --force`, `git tag -f`, deletar tag ou publicar release sem aprovação.
- **UTF-8:** nunca reescreva Markdown/JSON com `Set-Content` ou `Out-File` do PowerShell; use o editor/`write` ou Node com `utf8`. Rode a auditoria de encoding antes do commit.
- **Segredo:** PAT nunca entra em commit, log, nota de release, comando ou chat. Feche o app e remova dados/credenciais de teste antes do release.
- **Artefato oficial:** o asset do release vem do job `awa-installer` do CI do tag, não do `release/` local.

## 0. Entrada

Confirme com o usuário, se ainda não estiver explícito:

- versão/tag (`vX.Y.Z`) e se é release interno ou público;
- se a publicação no GitHub está autorizada;
- quais gates longos/manuais foram executados ou serão aceitos como waiver;
- janela de soak acordada (24 h/2 monitores é o padrão).

Sem isso, pare e pergunte.

## 1. Preflight

```powershell
git fetch --tags
git status --short
git branch --show-current
git log --oneline -5
git tag --list "vX.Y.Z"
gh release list --limit 5
Select-String -Path package.json -Pattern '"version"'
Get-Process AWA -ErrorAction SilentlyContinue
```

Exija:

- árvore limpa e branch correta;
- `main` sincronizada com o remoto;
- versão em `package.json` igual ao tag pretendido, sem tag existente;
- nenhum AWA rodando, nenhum PAT/dado de teste no perfil.

Leia `AGENTS.md`, `docs/project/workflow.md` §6, `docs/project/harness.md` e o `release-checklist.md` inteiro.

## 2. Checklist e documentação

1. Abra o checklist e confirme que todos os itens estão `[x]` ou `Waived` com aprovação registrada. Qualquer `[ ]` sem waiver bloqueia.
2. Atualize o que a rodada mudou:
   - contagem de testes, cobertura, data do CI;
   - evidência de smoke/package/soak/manual;
   - seção 3.2 (máquina, Windows, monitores/DPI, smoke, shutdown, memória/CPU, pendências, aprovação);
   - status em `AGENTS.md`, `README.md`, `harness.md` e LLDs se houver referência antiga a gate pendente.
3. Procure referências obsoletas:

```powershell
Select-String -Path AGENTS.md,README.md,docs/project/*.md,docs/project/lld/*.md `
  -Pattern 'pendente|aguardando|24 h|matriz manual|gate de release|restam'
```

4. Audite encoding e diff:

```powershell
node .opencode/skills/release/references/check-encoding.mjs
git diff --check
```

Corrija qualquer mojibake, `U+FFFD` ou BOM inesperado antes de continuar.

## 3. Gate automatizado

Execute na raiz, do mais barato para o mais caro. Pare no primeiro erro.

```powershell
pnpm format:check
pnpm verify
pnpm test:coverage
pnpm test:perf
pnpm build
pnpm package
pnpm secret:smoke
pnpm secret:smoke:packaged
pnpm smoke:app
```

`pnpm verify` já inclui typecheck, lint e a suíte completa (contract/security inclusos). Registre no checklist:

- número de testes e cobertura;
- resultado de `verify:package` (o `package` já o executa);
- resultado do smoke e do keyring;
- commit/run de CI usado como evidência.

## 4. Gates manuais e longos

Confirme evidência de:

- instalação em perfil limpo, abertura, Settings único, bandeja, atalho, shutdown e desinstalação;
- monitores/DPI/taskbar/hot-plug quando o hardware existir;
- fluxo real no Azure (PAT válido) e acessibilidade/leitor de tela;
- soak de memória/CPU.

Soak padrão (24 h, 2 monitores):

```powershell
$env:AWA_SOAK_REPORT = "$PWD\docs\project\soak-24h-YYYY-MM-DD.json"
Remove-Item Env:AWA_SOAK_MINUTES -ErrorAction SilentlyContinue
pnpm soak:app
```

Janela menor só com aprovação explícita:

```powershell
$env:AWA_SOAK_REPORT = "$PWD\docs\project\soak-8h-YYYY-MM-DD.json"
$env:AWA_SOAK_MINUTES = '480'
pnpm soak:app
```

Valide o JSON: `ok: true`, p95 de memória privada ≤250 MB, CPU média <1%, contagem de processos estável. Anexe o JSON e registre a ressalva (duração/monitores) exatamente como aprovada.

Se um item não puder ser executado, pare e peça aprovação do waiver. Registre:

```markdown
- [x] Item — **Waived em DD/MM/AAAA**: motivo, evidência e escopo da ressalva. Aprovado explicitamente pelo usuário.
```

## 5. Fechamento documental

Antes de commitar:

- checklist sem `[ ]` não aprovado;
- status/approval coerentes com a realidade;
- CI, testes e cobertura atuais no checklist;
- links relativos válidos;
- `git diff --check` e encoding limpos.

## 6. Commit, push e CI

Use a skill `commit` (um commit por intenção). Não inclua `out/`, `release/`, `coverage/`, segredos ou dados de teste.

```powershell
git diff --cached --check
git grep --cached -n -E "BEGIN (RSA|OPENSSH|EC|PRIVATE) KEY|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}" -- .
# exit 1 acima = nenhum segredo encontrado; qualquer match é bloqueio.
git push
```

Aguarde o CI da `main` e exija verde:

```powershell
$run = gh run list --limit 1 --json databaseId --jq '.[0].databaseId'
gh run watch $run --exit-status --interval 10
```

## 7. Tag

Só depois do CI verde e da aprovação:

```powershell
git tag -a vX.Y.Z -m "AWA vX.Y.Z" `
  -m "Resumo do release." `
  -m "Waivers: ..."
git push origin vX.Y.Z
```

Localize o run do tag, aguarde `Verify` **e** `Package (tag/manual)` verdes. O job precisa produzir o artifact `awa-installer`.

Se o tag falhar: não publique. Corrija, gere a versão seguinte; não mova o tag sem autorização explícita.

## 8. Artefato e release

Baixe o artefato do CI do tag, não o `release/` local:

```powershell
$dest = Join-Path $env:TEMP "opencode/awa-release-vX.Y.Z"
gh run download <run-id> --name awa-installer --dir $dest
Get-ChildItem $dest
Get-FileHash (Join-Path $dest "AWA-X.Y.Z-x64.exe") -Algorithm SHA256
```

Crie as notas com recursos, gate (testes/cobertura/smoke/soak/Narrator), waivers, SHA-256, Windows x64, instalador sem assinatura e sem auto-update. Crie **draft** primeiro:

```powershell
gh release create vX.Y.Z --draft --title "AWA vX.Y.Z" `
  --notes-file <notas.md> `
  (Join-Path $dest "AWA-X.Y.Z-x64.exe") `
  (Join-Path $dest "AWA-X.Y.Z-x64.exe.blockmap")
```

Confira `isDraft`, assets e hash. Publique somente com autorização explícita:

```powershell
gh release edit vX.Y.Z --draft=false
gh release view vX.Y.Z --json url,isDraft,tagName,assets
```

## 9. Pós-release

- Feche o app e remova PAT/credenciais e dados de teste; confirme que não sobrou target `AWA/AzureDevOps/*`.
- Remova downloads temporários e screenshots com dados.
- Reporte: tag, URL do release, SHA-256, CI, testes/cobertura, waivers e próximos passos.
- Rollback: reinstalar o instalador anterior; não há auto-update. Não delete o release/tag sem autorização.

## Critérios de parada

Pare imediatamente se:

- árvore suja, versão/tag divergente ou tag já existente;
- checklist com item aberto sem waiver aprovado;
- encoding/segredo/diff check falhou;
- qualquer comando do gate automatizado falhou;
- CI da main ou do tag vermelho;
- artifact ausente ou hash divergente;
- falta autorização para publicar.
