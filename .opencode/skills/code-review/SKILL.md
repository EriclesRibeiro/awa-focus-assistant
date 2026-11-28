---
name: Code Review
description: Revisa mudanças do AWA contra LLD, invariantes, segurança, testes e DoD. Use quando o usuário pedir review, antes de merge ou após implementação não trivial.
---

# Code Review

Revisão read-only por padrão. O objetivo é achar problema real — contrato, segurança, erro, teste faltando — não estilo que o lint já cobre.

## Escopo

1. Determine o diff:
   - staged: `git diff --cached`;
   - não staged: `git diff`;
   - branch: `git diff main...HEAD` (ou a base correta);
   - PR/caminho: use o alvo informado.

   Se não estiver claro, revise todas as mudanças locais e diga o escopo.

2. Leia o contexto:
   - `AGENTS.md` (invariantes);
   - `docs/project/workflow.md` §4 (DoD);
   - o LLD de cada componente tocado em `docs/project/lld/`;
   - ADRs/HLD se a mudança mexer em arquitetura, contrato ou NFR;
   - `docs/design-v0.1.0/` e `docs/project/lld/ui.md` se for UI.

3. Leia o código ao redor do diff: chamadores, tipos, testes existentes e contratos. Não revise só as linhas adicionadas.

## Checklist

- **Contrato:** o comportamento bate com o LLD do componente? Nomes, estados, eventos e erros estão previstos?
- **Correção:** caminhos de erro, entradas inválidas, concorrência, reentrância, cancelamento e timeout.
- **Persistência:** escrita atômica, fsync/rename, recuperação de crash, outbox, migração, nada de total persistido.
- **Timer:** duração por relógio monotônico, UTC no repouso, checkpoint, suspensão/retomada, sem drift.
- **IPC:** papéis (Settings vs Bar), canais explícitos, validação com Zod, sem `invoke` genérico, sem getter/setter de PAT na Bar.
- **Segredo/privacidade:** PAT só no main + Credential Manager; nada de PAT, título, descrição, critério ou header em log/store/IPC/URL/erro. Leia `references/security-checklist.md` quando o diff tocar `secrets`, `ipc`, `preload`, `renderer`, CSP, auth ou packaging.
- **Renderer:** sem Node/`require`/`process`/`ipcRenderer`/`fetch` livre; CSP de produção; conteúdo não confiável como texto, sem HTML ativo.
- **Testes:** comportamento novo e erro têm teste; contract test quando muda porta; sem rede; fakes/fixtures em vez de relógio/timer real; crash/perf/privacidade quando aplicável.
- **Performance:** 10 mil sessões dentro do p95 do harness; nada de bloquear o main; renderer sem re-render desnecessário.
- **Documentação:** LLD/design/README/harness atualizados; decisão durável em ADR; HLD se a arquitetura mudou.
- **Diff:** sem artefato gerado, segredo, mudança fora de escopo ou arquivo proibido.
- **UI:** estados vazio/loading/erro, foco visível, contraste AA, textos ≥ 11/12/14 px, 100%/150% DPI.

## Execução

- Rode testes específicos quando for seguro e o harness existir:

  ```powershell
  pnpm test -- <caminho>
  pnpm test:contract
  pnpm test:security
  ```

  Não rode integração real com Azure, não use PAT real e não faça chamada de rede.

- Se não puder rodar, registre “não verificado” e o motivo.
- Não altere código por padrão. Se o usuário pedir correção, faça mudanças pequenas e re-revise.

## Formato do parecer

Classifique cada achado:

- **Blocker** — quebra contrato, segurança, perda de dados ou teste obrigatório.
- **High** — bug provável ou risco relevante em produção.
- **Medium** — comportamento incompleto, teste importante faltando, dívida concreta.
- **Low/Nit** — só se afetar manutenção ou regra do projeto.

Para cada um: `arquivo:linha`, o que acontece, por que importa e sugestão objetiva.

Termine com:

- **Veredito:** aprovado / aprovado com ressalvas / mudanças solicitadas.
- **O que não foi verificado.**
- **Riscos residuais.**

## Limites

- Não aprove com `pnpm verify` vermelho, salvo se o escopo explícito for outro.
- Não use o review como substituto de CI, lint ou testes.
- Não invente requisito: se o LLD não cobre, registre a lacuna e pergunte.
