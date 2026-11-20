# ADR-0001: Electron + React + TypeScript como runtime desktop

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md)

## Contexto

O AWA é uma aplicação Windows-only, interna, cuja interface principal é uma barra fina always-on-top replicada por monitor, com atalho global e bandeja. A v1 é mantida por um único desenvolvedor e prioriza time-to-market e previsibilidade do ecossistema. A escolha do runtime define o modelo de processos, o acesso a APIs nativas do Windows, o tamanho do instalador e a pegada de memória.

Fatos: Windows 10/11 x64; uma janela por monitor; always-on-top; atalho global; Credential Manager; estado local; sem backend. Suposição: a manutenção é feita em TypeScript/React.

## Decisão

Usar **Electron + React + TypeScript** na v1, com o processo principal em Node.js/TypeScript e os renderers em React. O empacotamento usa `electron-builder`, conforme a [ADR-0009](./0009-empacotamento-e-distribuicao-interna.md). O acesso a APIs nativas fica concentrado no main e é exposto por IPC tipado.

## Consequências

### Positivas

- Ecossistema maduro para janelas topmost, múltiplos monitores, atalho global, bandeja e instância única.
- Iteração de UI rápida com React e tipagem compartilhada entre main e renderers.
- Um único stack (Electron) e uma única linguagem de aplicação (TypeScript).

### Negativas / trade-offs

- Instalador e consumo de memória maiores que alternativas nativas; a meta de NFR-2 exige disciplina (um renderer por monitor, sem polling, painel expandido lazy).
- Chromium embutido aumenta a superfície de atualização de segurança.
- O modelo multiprocesso exige IPC explícito e cuidado com isolamento.

### Riscos e mitigação

- Estouro da meta de RAM: medir 24 h, evitar polling e limitar o trabalho por renderer.
- Vulnerabilidade no Chromium: acompanhar versões estáveis do Electron e atualizar o artefato interno.
- Complexidade de IPC: API allowlisted e tipada no preload, com validação no main ([ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md), [ADR-0006](./0006-pat-no-windows-credential-manager.md)).

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Tauri 2 + React | Rejeitada: binário e memória melhores, mas exige Rust no core e tem ecossistema menos previsível para o conjunto de integrações Windows da v1. |
| .NET WPF ou WinUI 3 | Rejeitada: nativo e leve, porém iteração de UI mais lenta e acoplamento maior ao Windows; o time priorizou React/TypeScript. |
| Flutter Desktop | Rejeitada: ecossistema Windows imaturo para bandeja, topmost multi-monitor e Credential Manager. |

## Rastreabilidade

- **Requisitos afetados:** FR-2, FR-3, FR-10, NFR-1, NFR-2, NFR-8, NFR-9.
- **Documentos que aplicam esta decisão:** [HLD §4](../project/hld.md), [ADR-0002](./0002-uma-janela-de-barra-por-monitor.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md).
- **Questões em aberto:** Nenhuma.
