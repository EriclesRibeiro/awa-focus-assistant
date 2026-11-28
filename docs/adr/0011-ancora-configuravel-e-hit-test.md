# ADR-0011: Âncora configurável e hit-test pela forma visível

> **Status:** Accepted
> **Data:** 2026-11-28
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [design-v0.2.0](../design-v0.2.0/README.md), [LLD do Window & Shortcut Manager](../project/lld/window-shortcut-manager.md), [ADR-0002](./0002-uma-janela-de-barra-por-monitor.md), [ADR-0010](./0010-modo-da-barra-em-janela-unica.md)

## Contexto

A barra atual é uma `BrowserWindow` de 460×56 com `transparent: true`, `alwaysOnTop: true` e
`hasShadow: true`, posicionada 20 px abaixo do topo do *work area* centralizada no monitor. Ela existe em
todos os monitores (ADR-0002) e não há `setIgnoreMouseEvents` no projeto.

Dois fatos definem o problema:

1. **Janela transparente não é janela vazada.** O retângulo inteiro recebe o mouse. Com o repouso atual,
   são 25.760 px² bloqueados no topo central, mesmo onde o pixel é transparente.
2. **Nenhuma borda da tela é livre.** Topo é a faixa das abas do navegador (40 px) e do título+abas do
   VS Code (70 px); esquerda é a *activity bar* do IDE (48 px); direita é o **scrollbar** (17 px), o alvo
   mais usado da tela; base é o *composer* do Slack e a barra de status de quase tudo.

O design aprovado pede um sinal de 64×28 (topo) ou 28×88 (esquerda), com o painel abrindo a partir da
borda, e permite escolher a âncora em Preferências.

## Decisão

1. **A janela tem o tamanho da forma visível.** `signal` = 64×28 ou 28×88; `panel` = 460×588. Nada de
   janela grande com conteúdo pequeno dentro.
2. **A âncora é configuração**, com três valores: `top` (padrão), `left` e `right`. A âncora é global e
   se aplica a todas as barras (ADR-0002); mudar a âncora reposiciona na hora, sem reiniciar.
3. **Na âncora direita, recuo de 18 px** da borda, para não cobrir o scrollbar.
4. **Hit-test pela forma visível:** o renderer informa entrada e saída do ponteiro sobre a forma e o main
   alterna `setIgnoreMouseEvents(true, { forward: true })` para a área transparente. Fora da forma, o
   clique atravessa para o app de baixo.
5. **Sem AppBar.** Não reservar faixa do *work area* e não depender de módulo nativo.

## Consequências

### Positivas

- Área bloqueada cai de 25.760 px² para 1.792 px² no topo (sinal horizontal) — 93% menos.
- O usuário escolhe a borda que menos colide com o próprio fluxo; navegador e IDE pedem lados opostos.
- `setIgnoreMouseEvents` com `forward: true` mantém o renderer recebendo `mousemove`, então dá para
  detectar a reentrada sem polling.
- Zero dependência nativa: a âncora é aritmética de retângulo em `computeBarBounds`.

### Negativas / trade-offs

- `setIgnoreMouseEvents` é uma chamada por transição de entrada/saída; mal cronometrada, pode "comer" o
  primeiro clique ou deixar a janela surda até o próximo movimento.
- A âncora direita sempre terá o custo do scrollbar, mesmo com o recuo.
- Três âncoras ampliam a matriz de teste visual de F1–F6.
- A escolha global pode ser errada para um monitor específico; exceção por tela fica fora da v1.

### Riscos e mitigação

- **Primeiro clique perdido:** alternar `setIgnoreMouseEvents` no `pointerenter` da forma e reverter no
  `pointerleave`; testar com clique imediato após a entrada.
- **Janela surda:** garantir que a transição para "receber eventos" aconteça antes de qualquer `show()`.
- **Taskbar no topo:** `alwaysOnTop` permanece em `screen-saver` (D-16), porque `floating`..`status`
  ficariam abaixo da taskbar no Windows.
- **Fullscreen:** limitação conhecida; política de ocultar fica para a V2.1.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
| --- | --- |
| AppBar (`SHAppBarMessage`) | Rejeitada: exige módulo nativo e mexe no layout da área de trabalho do usuário. |
| Manter a janela em 460×56 sempre | Rejeitada: mantém 25.760 px² bloqueados e obriga hit-test por região dentro de uma janela grande. |
| `win.setShape()` para recortar a janela | Rejeitada: suporte a Windows é incerto na versão usada e o comportamento varia com DPI. |
| Só a âncora topo | Rejeitada: não resolve o caso de quem vive em navegador, onde o topo é a faixa de abas. |
| Âncora por monitor | Adiada: custo de configuração e teste sem demanda registrada. |

## Rastreabilidade

- **Requisitos afetados:** FR-1, FR-2, NFR-1, NFR-4.
- **Documentos que aplicam esta decisão:** [design-v0.2.0 §6 e §8](../design-v0.2.0/README.md),
  [LLD do Window & Shortcut Manager](../project/lld/window-shortcut-manager.md),
  [workflow](../project/workflow.md).
- **Questões em aberto:** Nenhuma.
