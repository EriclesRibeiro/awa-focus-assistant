# ADR-0010: Modo da barra em janela única, com estado próprio e clique explícito

> **Status:** Accepted
> **Data:** 2026-11-28
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [design-v0.2.0](../design-v0.2.0/README.md), [LLD do Window & Shortcut Manager](../project/lld/window-shortcut-manager.md), [LLD do IPC Bridge](../project/lld/ipc-bridge.md), [ADR-0002](./0002-uma-janela-de-barra-por-monitor.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md)

## Contexto

Hoje a barra tem dois estados de janela: compacta (460×56) e expandida (460×584), alternados por
`setExpanded(boolean)` em `awa-api.ts`. A interface reage a hover, o renderer manda eventos de ponteiro
e o main redimensiona a janela a cada transição.

A reestruturação visual aprovada em [design-v0.2.0](../design-v0.2.0/README.md) muda três premissas de uma vez:

1. o repouso é um **sinal** de 64×28 (ou 28×88 na âncora esquerda), sem texto e sem número;
2. não existe hover nem proximidade — toda mudança de estado é clique, arrasto ou teclado;
3. sem sessão ativa a janela **não aparece**; o atalho e a bandeja abrem o painel para escolher uma task.

Com isso, o booleano `expanded` deixa de descrever a janela. Ele não distingue "sinal" de "painel", não
expressa "oculta" e obriga o renderer a decidir geometria — o que contraria o invariante de que o main é
dono do estado e da janela.

## Decisão

Substituir `setExpanded(boolean)` por um **modo de janela** com dois valores explícitos,
`setMode('signal' | 'panel')`, e tratar "oculta" como **visibilidade**, não como geometria:

- `signal` → 64×28 (topo) ou 28×88 (esquerda);
- `panel` → 460×588 nas duas âncoras;
- oculta → `hide()`, quando não há sessão ativa e o painel está fechado.

O **main** calcula os bounds a partir do modo e da âncora (`computeBarBounds(display, mode, anchor,
config)`); o renderer nunca envia tamanho nem posição. O renderer envia apenas transições discretas:

| Evento do renderer | Efeito no main |
| --- | --- |
| clique no sinal | `setMode('panel')` naquele display |
| clique no X / Esc / clique fora | `setMode('signal')` |
| atalho global ou bandeja sem sessão | mostra a janela já em `panel` |
| mudança de sessão (fim da última) | `hide()` se o painel estiver fechado |

Nenhum evento de ponteiro atravessa o IPC: `mousemove`, `pointermove` e afins morrem no renderer.

## Consequências

### Positivas

- O contrato passa a descrever o que a janela é, não um booleano que significa coisas diferentes em
  contextos diferentes.
- Geometria fica em um único lugar (main), com teste unitário por âncora e modo.
- Some o redimensionamento por movimento: menos repintura, menos risco de engasgo.
- O estado "oculta" não vira geometria falsa (não existe janela 0×0).

### Negativas / trade-offs

- Quebra de contrato: `awa-api.ts`, preload, testes de contrato e o renderer precisam acompanhar.
- O renderer passa a lidar com a janela oculta (foco, teclado, `visibilitychange`).
- `setMode` + `hide()` são duas chamadas; a ordem importa para não piscar a barra em tamanho errado.

### Riscos e mitigação

- **Piscar na transição:** calcular bounds antes de mostrar e chamar `setBounds` com a janela oculta.
- **Perder o foco ao abrir o painel:** manter `showInactive` no toggle e só focar quando houver
  interação explícita.
- **Contrato divergente entre displays:** o modo é local ao display que recebeu o clique (ADR-0002),
  enquanto sessão e timer são globais.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
| --- | --- |
| Manter `setExpanded` e somar `setVisible` | Rejeitada: dois eixos independentes deixam estados inválidos (expandido + oculto) e dobram os testes. |
| Enum de três modos incluindo `'dorme'` | Rejeitada: oculta não é geometria; um modo `dorme` obrigaria bounds para uma janela que não existe. |
| Renderer calculando bounds | Rejeitada: viola o invariante de que o main é dono da janela e duplica constantes no renderer. |
| `setMode` com payload de tamanho | Rejeitada: abre espaço para o renderer inventar geometria fora da âncora e do layout configurado. |

## Rastreabilidade

- **Requisitos afetados:** FR-1, FR-2, NFR-1.
- **Documentos que aplicam esta decisão:** [design-v0.2.0 §5 e §8](../design-v0.2.0/README.md),
  [LLD do Window & Shortcut Manager](../project/lld/window-shortcut-manager.md),
  [LLD do IPC Bridge](../project/lld/ipc-bridge.md), [workflow](../project/workflow.md).
- **Questões em aberto:** Nenhuma.
