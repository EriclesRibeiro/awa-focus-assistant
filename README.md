# AWA — Azure Work Assistant

Aplicação desktop Windows para manter **uma** task do Azure DevOps em foco, com timer acumulado e transição automática para “Em andamento”. O objetivo é responder “qual é a minha task agora?” sem abrir o navegador.

Este repositório contém a documentação de produto, arquitetura, design e o plugin local do conceito V1. A implementação do app ainda não está neste repositório.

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
- Próximo passo: harness (walking skeleton); depois, implementação módulo a módulo, usando o LLD como contrato.
