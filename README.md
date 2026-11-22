# AWA — Azure Work Assistant

Aplicação desktop Windows para manter **uma** task do Azure DevOps em foco, com timer acumulado e transição automática para “Em andamento”. O objetivo é responder “qual é a minha task agora?” sem abrir o navegador.

Este repositório contém a documentação de produto, arquitetura, design, o plugin local do conceito V1 e o walking skeleton do harness. As features do produto ainda não começaram.

## Documentação

- [Product Brief](docs/project/brief.md)
- [HLD — arquitetura de alto nível](docs/project/hld.md)
- [ADRs — decisões de arquitetura](docs/adr/README.md)
- [LLD por componente](docs/project/lld/README.md)
- [Harness do projeto](docs/project/harness.md)
- [Workflow — branches, commits, DoD e release](docs/project/workflow.md)
- [AGENTS — guia para agentes](AGENTS.md)
- [Design V1 — novo conceito](docs/design-new/README.md)
- [Plugin local do Figma](docs/design-new/plugin/README.md)

## Estado

- LLD das fases 1–3 concluído; design V1 aprovado.
- Marca **AWA 03 — Uma de muitas** documentada em [docs/design-new/assets/brand](docs/design-new/assets/brand/README.md) e aplicada aos ícones de app e bandeja.
- Harness etapas 1–3 concluídas localmente: walking skeleton (barra, Settings, IPC de saúde, build e NSIS), test harness com CI e packaging com keyring/ícones.
- Fase 1 do LLD concluída: **Focus & Timer + Persistence** implementados, testados e ligados ao bootstrap.
- Fase 2 concluída: **Secret Store, Logger, Gateway e IPC Bridge** implementados e ligados ao bootstrap.
- Fase 3 implementada e testada: **Window & Shortcut Manager** e **Bar UI/Settings UI** integrados ao bootstrap. Checklist de release concluído em 22/11/2026 com ressalvas: 1 monitor a 100%, soak de 8 h/1 monitor e matriz física de 2/3 monitores não executada.
