# ADR-0002: Uma janela de barra por monitor

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md)

## Contexto

O brief exige que a task em foco fique visível "em todas as telas e monitores", sobre qualquer janela. O Windows lida mal com uma única janela que cubra a união de displays com DPI ou alturas diferentes, e uma barra restrita ao monitor ativo deixaria os demais monitores sem a informação.

## Decisão

Criar **uma `BrowserWindow` topmost por display**, todas alimentadas pelo mesmo estado de negócio do main. O atalho global mostra ou oculta todas de uma vez. O estado de expansão do painel é local ao display onde o usuário interagiu; a task e o timer são globais. As janelas são pré-criadas e apenas ocultadas no toggle.

O Window & Shortcut Manager escuta eventos de adição, remoção e mudança de métricas de display para criar, reposicionar ou destruir barras, usando bounds em DIP fornecidos pelo Electron.

## Consequências

### Positivas

- A barra aparece em todos os monitores, inclusive após hot-plug.
- Cada janela tem seu próprio contexto de DPI, evitando o posicionamento incorreto de uma janela esticada.
- O estado de negócio continua único; a sincronização é por broadcast de snapshot.

### Negativas / trade-offs

- N renderers consomem mais memória e exigem sincronização; a meta de NFR-2 pressupõe um número modesto de monitores.
- Eventos de display e mudanças de DPI precisam ser tratados explicitamente.
- Uma janela por monitor aumenta a superfície de bugs de posicionamento e foco.

### Riscos e mitigação

- RAM acima da meta: renderer leve, sem polling e com painel expandido lazy; medir com 2 e 3 monitores.
- Hot-plug ou DPI misto quebrar o layout: recriar/reposicionar em eventos de display e testar a matriz 100%/150%.
- Roubo de foco ao mostrar: usar `showInactive` e nunca focar a barra no toggle.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Uma única barra no monitor ativo | Rejeitada: não atende ao requisito de visibilidade em todas as telas e obriga o usuário a caçar a barra. |
| Uma janela esticada pela união dos displays | Rejeitada: quebra com DPI e altura diferentes; o Windows posiciona ou escala a janela de forma imprevisível. |
| Uma janela por monitor somente sob demanda | Rejeitada: aumenta a latência do toggle e complica a sincronização; as janelas pré-criadas são baratas quando ocultas. |

## Rastreabilidade

- **Requisitos afetados:** FR-2, FR-9, NFR-1, NFR-2, NFR-8.
- **Documentos que aplicam esta decisão:** [HLD §4 e §5.5](../project/hld.md), [ADR-0001](./0001-electron-react-como-runtime-desktop.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md).
- **Questões em aberto:** Nenhuma.
