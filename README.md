# AWA — Azure Work Assistant

Aplicação desktop Windows para manter **uma** task do Azure DevOps em foco, com timer acumulado e transição automática para “Em andamento”. O objetivo é responder “qual é a minha task agora?” sem abrir o navegador.

Este repositório contém a documentação de produto, arquitetura, design, o plugin local do conceito V1, o harness e a implementação da **v0.1.0** (publicada) e da **v0.2.0** (em `main`, ainda não publicada).

## Documentação

- [Product Brief](docs/project/brief.md)
- [HLD — arquitetura de alto nível](docs/project/hld.md)
- [ADRs — decisões de arquitetura](docs/adr/README.md)
- [LLD por componente](docs/project/lld/README.md)
- [Harness do projeto](docs/project/harness.md)
- [Workflow — branches, commits, DoD e release](docs/project/workflow.md)
- [AGENTS — guia para agentes](AGENTS.md)
- [Design V1 — conceito publicado](docs/design-v0.1.0/README.md)
- [Design V2 — reestruturação da barra](docs/design-v0.2.0/README.md)
- [Plugin local do Figma](docs/design-v0.1.0/plugin/README.md)

## Estado

- **v0.1.0 publicado em 22/11/2026** — instalador NSIS x64 por usuário, sem assinatura e sem auto-update: [release](https://github.com/EriclesRibeiro/awa-focus-assistant/releases/tag/v0.1.0).
- LLD das fases 1–3 concluído; design V1 aprovado.
- Marca **AWA 03 — Uma de muitas** documentada em [docs/design-v0.1.0/assets/brand](docs/design-v0.1.0/assets/brand/README.md) e aplicada aos ícones de app e bandeja.
- Harness etapas 1–3 concluídas localmente: walking skeleton (barra, Settings, IPC de saúde, build e NSIS), test harness com CI e packaging com keyring/ícones.
- Fase 1 do LLD concluída: **Focus & Timer + Persistence** implementados, testados e ligados ao bootstrap.
- Fase 2 concluída: **Secret Store, Logger, Gateway e IPC Bridge** implementados e ligados ao bootstrap.
- Fase 3 implementada e testada: **Window & Shortcut Manager** e **Bar UI/Settings UI** integrados ao bootstrap. Checklist de release concluído em 22/11/2026 com ressalvas: 1 monitor a 100%, soak de 8 h/1 monitor e matriz física de 2/3 monitores não executada.

## Próximos passos

1. **Dogfooding e instalação limpa:** usar o `v0.1.0` no fluxo real, instalar em outra máquina/perfil limpo e validar keyring, bandeja, Settings e desinstalação.
2. **Fechar as ressalvas:** matriz física de 2/3 monitores e DPI e soak de 24 h com 2 monitores quando o hardware estiver disponível.
3. **Triagem pós-release:** bug reproduzível → `/fix` e `v0.1.1`; melhoria/feature → `/plan` → aprovação → `/feature` → próxima minor.
4. **Segurança de distribuição:** code signing, `pnpm audit`/SBOM, secret scanning e instalação limpa automatizada antes de ampliar a distribuição.
