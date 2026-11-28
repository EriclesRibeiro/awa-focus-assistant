---
name: Plan
description: Planeja uma melhoria ou implementação sem alterar o repositório, com análise, opções, riscos, critérios de aceite e roteamento para as skills de execução. Use quando o usuário pedir um plano antes de implementar.
---

# Plan

Planejamento controlado. **Nenhum arquivo, commit, build, package, instalação ou configuração é alterado durante esta skill.** O único produto é o plano na conversa; se o usuário pedir para salvá-lo, grave somente o documento de plano e nada mais.

## Regras

- **Read-only:** leia arquivos, `git status`, `git diff`, logs e docs. Não rode `pnpm format`, `build`, `package`, `smoke`, `soak`, migrations ou comandos que escrevam artefatos.
- **Sem implementação:** não edite código/docs/config, não crie branch, não commite, não instale nada e não abra PR.
- **Plano decision-complete:** objetivo, escopo, não-escopo, opções, escolha, arquivos/módulos, testes, riscos e critérios de aceite. Se faltar informação, pergunte antes de propor execução.
- **Sem decisão escondida:** arquitetura/NFR/runtime → HLD + ADR; decisão durável → ADR; contrato/schema/algoritmo → LLD; UI → design + LLD de UI.
- **Confirmação explícita:** só implemente após “implemente”, “aprovado” ou equivalente. “Ok”, “interessante” ou silêncio não autorizam execução.
- **Roteamento controlado:** depois da aprovação, carregue a skill de execução indicada; não pule os gates dela.
- **Mudou o plano?** Pare, atualize o plano e peça nova confirmação antes de continuar.

## 0. Enquadrar o pedido

Extraia dos argumentos:

```markdown
Pedido:
Resultado esperado:
Restrições:
Prazo/urgência:
Fora de escopo:
```

Se o pedido for vago, faça no máximo 3 perguntas objetivas. Não invente requisito.

Classifique a intenção:

- comportamento novo → feature;
- comportamento defeituoso → fix;
- estrutura sem mudança de comportamento → refactor;
- release/tag/publicação → release;
- harness/segurança/tooling → planejar como capacidade técnica e rotear para feature/refactor/direct conforme o caso;
- documentação/design apenas → execução direta com `/commit`.

## 1. Levantar contexto (read-only)

Leia o mínimo necessário:

- `AGENTS.md` — invariantes;
- `docs/project/brief.md`, `hld.md` e ADRs — se afetar produto/arquitetura;
- LLD do componente em `docs/project/lld/`;
- `docs/project/harness.md` e `workflow.md` — verificação, DoD e release;
- `docs/design-v0.1.0/` + LLD de UI — se for visual;
- código, testes e fixtures dos módulos afetados;
- `git status`, `git log`, `git diff` e tags relevantes.

Use `grep`/`glob` e exploração focada. Não rode testes que gerem `coverage/`, `out/` ou `release/`; se precisar de um teste para diagnóstico, peça autorização.

## 2. Analisar impacto

Responda:

- quais módulos/arquivos/contratos mudam;
- quais invariantes de segurança/privacidade são tocados (PAT, IPC, renderer, CSP, store, packaging);
- se muda schema, migração, cache, outbox ou recuperação;
- se muda IPC, papéis, payload ou versão de contrato;
- se muda Azure/HTTP/erros/retry/offline;
- se muda UI/UX/design/DPI/acessibilidade;
- se muda build, empacotamento, ícones ou release;
- impacto em performance, memória e soak;
- documentação a atualizar (brief/HLD/LLD/ADR/design/README);
- rollback e compatibilidade com `v0.1.0`.

## 3. Comparar opções

Apresente pelo menos duas opções quando houver decisão real:

| Opção | Como | Prós | Contras | Risco | Esforço |
|---|---|---|---|---|---|
| A (recomendada) | ... | ... | ... | baixo/médio/alto | P/M/G |
| B | ... | ... | ... | ... | ... |

Escolha uma e justifique. Se não houver alternativa razoável, diga por quê.

## 4. Plano de execução

Entregue neste formato:

```markdown
## Objetivo
## Não-escopo
## Estado atual (evidência)
## Opções e decisão
## Mudanças planejadas
1. <passo> — arquivos/módulos, contrato, teste
2. ...
## Testes
- regressão/unitário/contrato/security/perf/renderer/axe
- comandos exatos
## Documentação
- brief/HLD/LLD/ADR/design/README
## Riscos e mitigação
## Rollback
## Critérios de aceite
- ...
## Verificação final
- `pnpm format:check`
- `pnpm verify`
- `pnpm build`
- condicionais: package/smoke/soak/Narrator/Azure real
## Skills de execução
1. /feature | /fix | /refactor
2. /review
3. /commit
4. /release (somente se houver patch/release)
## Confirmação necessária
- Arquivos que serão alterados (alto nível)
- O que NÃO será alterado
- Pergunta explícita: “Posso implementar este plano?”
```

Inclua estimativa relativa (P/M/G), dependências e ordem. Não estime horas se não houver base.

## 5. Roteamento para execução

Depois da confirmação explícita, carregue a skill primária:

| Natureza | Skill primária | Sequência |
|---|---|---|
| Comportamento novo | `feature` | feature → review → commit → release? |
| Defeito reproduzível | `fix` | fix → review → commit → release? |
| Estrutura sem comportamento novo | `refactor` | refactor → review → commit |
| Release/tag | `release` | release |
| Harness/segurança sem comportamento de produto | `feature`/`refactor` conforme o caso | plan → review → commit |
| Docs/design apenas | execução direta | review → commit |

Regras de handoff:

- Passe o plano aprovado como contexto para a skill.
- `/review` é obrigatório antes do commit em mudança não trivial.
- `/commit` cria commits pequenos por intenção.
- `/release` só entra se o usuário pedir release/patch ou se o plano declarar impacto em versão publicada.
- Se durante a execução aparecer decisão/escopo não previsto, pare e volte ao `/plan`.

## 6. Aprovação e início

Ao final, pergunte explicitamente. Não comece a implementar na mesma resposta.

Se o usuário pedir para salvar o plano:

- crie somente `docs/project/plans/YYYY-MM-DD-<slug>.md`;
- não altere código, config ou release;
- salvar o plano não autoriza implementação.

## Critérios de parada

- pedido vago sem resposta às perguntas de enquadramento;
- falta requisito/LLD/ADR para uma decisão;
- impacto de segurança/privacidade não compreendido;
- opções empatadas sem critério de decisão;
- usuário não confirmou explicitamente a implementação.
