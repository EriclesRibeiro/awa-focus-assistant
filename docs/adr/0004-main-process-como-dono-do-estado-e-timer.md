# ADR-0004: Main process como dono único do estado e do timer

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [ADR-0002](./0002-uma-janela-de-barra-por-monitor.md), [ADR-0005](./0005-store-local-em-json-atomico.md)

## Contexto

Com uma janela por monitor, existem vários renderers exibindo a mesma task e o mesmo tempo. Se cada renderer mantivesse seu próprio timer ou seu próprio cache, os monitores divergiriam e o tempo acumulado dependeria de qual janela estava visível. O Electron separa o processo principal dos renderers; o main é o único que sobrevive a recarregamentos de UI e o único com acesso ao disco e às APIs nativas.

## Decisão

O **processo principal é a fonte única de verdade** para foco, timer, sessões, cache de work items, configuração e transições pendentes. Ele:

- executa a máquina de estado do foco e o relógio monotônico;
- é o único que lê e escreve o store e o Credential Manager;
- é o único que fala com o Azure DevOps;
- publica snapshots imutáveis para as barras e recebe comandos validados via IPC.

Os renderers são views sem estado de negócio. Eles mantêm apenas estado efêmero de UI, como o painel expandido no display local, e nunca calculam tempo acumulado de forma autoritativa.

## Consequências

### Positivas

- Uma única timeline de foco, independente do número de monitores.
- Recarregar ou travar um renderer não perde o timer nem o estado persistido.
- O segredo armazenado e o store ficam fora do renderer que exibe conteúdo de work items.
- Facilita testes: a máquina de estado e o timer são testáveis sem UI.

### Negativas / trade-offs

- O main vira o caminho crítico de toda interação; um bloqueio nele afeta todas as barras.
- Toda feature de UI exige um contrato de IPC novo e validação no main.
- Snapshots frequentes (tick de 1 s) precisam ser leves para não custar CPU.

### Riscos e mitigação

- Main bloqueado por I/O: escritas atômicas curtas e nenhuma chamada de rede síncrona no caminho do toggle.
- Contrato de IPC divergente: tipos compartilhados e validação de entrada no main.
- Acoplamento excessivo: comandos pequenos e orientados a intenção, não acesso genérico ao store.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Estado e timer no renderer, sincronizado entre janelas | Rejeitada: divergência entre monitores, perda ao recarregar e relógio dependente da janela ativa. |
| Banco local com múltiplos escritores | Rejeitada: complexidade de concorrência sem necessidade; o volume é pequeno e o main já serializa tudo. |
| Um processo utilitário separado para o timer | Rejeitada: mais um processo para operar e empacotar; o main já é durável o suficiente. |

## Rastreabilidade

- **Requisitos afetados:** FR-4, FR-6, FR-9, NFR-1, NFR-5, NFR-7.
- **Documentos que aplicam esta decisão:** [HLD §4.2, §5 e §6](../project/hld.md), [ADR-0005](./0005-store-local-em-json-atomico.md), [ADR-0008](./0008-semantica-do-timer-de-foco.md).
- **Questões em aberto:** Nenhuma.
