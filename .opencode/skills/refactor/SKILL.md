---
name: Refactor
description: Refatora o AWA preservando comportamento, contratos e invariantes, com testes de caracterização e verificação antes/depois. Use quando o usuário pedir melhoria estrutural sem nova funcionalidade ou correção.
---

# Refactor

Fluxo para melhorar estrutura/código **sem alterar comportamento observável**. Se houver mudança de comportamento, use `/feature`; se houver defeito, use `/fix`.

## Regras

- **Comportamento congelado:** contratos, UI, schema, mensagens, timings e segurança não mudam.
- **Testes primeiro:** caracterize o comportamento atual; refactor sem rede de testes não começa.
- **Passos pequenos:** cada passo mantém a suíte verde; nada de “big bang”.
- **Sem mistura:** não inclua feature, bug fix, formatação ampla ou dependência nova no mesmo commit.
- **Contrato é congelado:** se precisar mudar IPC, schema, store, Azure ou UI, pare e trate como feature/ADR.
- **Performance:** meça antes/depois quando tocar timer, store, IPC, lista ou render.
- **Pare no primeiro vermelho:** teste, build, CI ou comportamento diferente interrompe.

## 0. Definir

```markdown
Alvo:
Problema estrutural:
Comportamento que NÃO pode mudar:
Invariantes/contratos:
Risco:
Como medir sucesso:
```

Confirme que o alvo é estrutural. Se for “limpar tudo”, reduza para um módulo/arquivo.

## 1. Baseline

```powershell
git fetch --tags
git status --short
git switch -c refactor/<slug>
pnpm format:check
pnpm verify
pnpm build
```

Rode também os testes específicos do componente e, se aplicável:

- `pnpm test:perf` para hot paths;
- `pnpm test:contract`/`test:security` para IPC, preload, CSP e segredos;
- `pnpm package` + `smoke:app` se tocar packaging/Windows;
- screenshot/axe se tocar UI.

Registre o baseline. Se já estiver vermelho, pare.

## 2. Refatorar

- Faça a menor transformação que resolve o problema estrutural.
- Preserve APIs públicas, tipos, canais IPC, schema, mensagens e layout.
- Não introduza abstração sem duplicação/necessidade comprovada.
- Prefira remover código, unificar duplicação ou isolar responsabilidade.
- Mantenha os invariantes: main dono do estado, PAT só no main/Credential Manager, renderer sem Node, conteúdo como texto.
- Rode os testes relevantes após cada passo; não acumule uma grande mudança para testar no fim.
- Se o comportamento precisar mudar para viabilizar o refactor, pare e reclassifique como feature.

## 3. Verificar

```powershell
pnpm format:check
pnpm verify
pnpm build
```

Conforme o escopo:

- `pnpm test:perf` e compare com o baseline;
- `pnpm test:contract`/`test:security`;
- `pnpm package`, `pnpm verify:package`, `pnpm smoke:app`;
- testes de renderer/axe para UI;
- encoding para docs.

Aceite somente se o comportamento e os contratos permanecerem iguais e não houver regressão de performance relevante.

## 4. Documentar

- Atualize LLD/README/harness somente se a estrutura de módulos, comandos ou responsabilidades mudou.
- Não atualize release notes se não houver impacto observável.
- Registre no commit/PR o que foi simplificado e como o comportamento foi preservado.

## 5. Commit, push e CI

Use a skill `commit`; um commit por intenção.

```powershell
git add -- <arquivos>
git diff --cached --check
git grep --cached -n -E "BEGIN (RSA|OPENSSH|EC|PRIVATE) KEY|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}" -- .
# exit 1 = nenhum segredo; match = bloqueio.
git commit -m "refactor(<scope>): <resultado>" -m "<baseline, comportamento preservado e verificação>"
git push
```

Aguarde CI verde e faça self-review. PR é opcional na V1; CI é obrigatório.

## 6. Fechar

Reporte:

- o que mudou estruturalmente;
- comportamento/contratos preservados;
- baseline e resultado dos testes/perf;
- arquivos e docs afetados;
- riscos e rollback (reverter o commit).

## Critérios de parada

- não há testes que caracterizem o comportamento;
- o refactor exige mudança de contrato, schema, UI ou comportamento;
- escopo cresce para feature/fix ou “limpeza geral”;
- performance regride sem justificativa;
- `pnpm verify`, build, package, smoke ou CI falhou;
- mistura de refactor com correção/feature no mesmo diff.
