# ADR-0007: Transição de estado por categoria, com escrita única e sem retry em background

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md), [ADR-0003](./0003-cliente-desktop-sem-backend.md)

## Contexto

Processos do Azure DevOps usam nomes de estado diferentes para a mesma etapa: "Active", "In Progress", "Doing" e variações. O brief exige que a transição use a **categoria** do estado, não o nome literal, e que o app nunca reverta nem conclua um item. A v1 faz uma única escrita e não mantém worker de retry em background; uma falha de rede ou permissão não pode interromper o foco.

## Decisão

Ao iniciar o foco de um work item:

1. O Gateway resolve o tipo do item e os estados disponíveis para o tipo, com cache por tipo.
2. Se a categoria atual for `Proposed` e a automação estiver ativa, ele escolhe o estado cuja categoria é `InProgress` e envia um JSON Patch apenas com `System.State`.
3. Se a categoria já não for `Proposed` (por exemplo, `InProgress` ou `Resolved`), ou a automação estiver desativada, nenhuma escrita é feita.
4. Se a escrita falhar, o foco continua, a transição é registrada como pendente e o aviso aparece na próxima interação. A nova tentativa só ocorre em uma interação explícita do usuário, nunca em timer ou background. No máximo uma pendência é mantida, a da task em foco; ao trocar de foco, a pendência anterior é tentada uma vez e, se falhar de novo, é descartada com aviso. Erros permanentes, como item removido (404) ou estado inválido (409), não viram pendência: geram aviso e são descartados.
5. Não há reversão ao trocar de task e não há transição para `Completed`.

A escolha do estado `InProgress` usa o primeiro estado com essa categoria retornado para o tipo. Se nenhum estado dessa categoria existir, o app não escreve e informa o usuário.

## Consequências

### Positivas

- Funciona com processos e nomes de estado diferentes, sem hardcode de "Active".
- O timer e a barra nunca esperam a rede.
- Nenhum loop de escrita ou custo de API em background.
- O comportamento é conservador: na dúvida, não altera o work item.

### Negativas / trade-offs

- A resolução de estados adiciona uma chamada por tipo, mitigada por cache.
- A transição não é garantida: se o usuário nunca interagir novamente, o item pode permanecer em `Proposed`.
- Uma falha de permissão é visível, mas não corrigível pelo app.
- Processos com múltiplos estados na categoria `InProgress` podem exigir um ajuste futuro de configuração.

### Riscos e mitigação

- Escolher o estado errado: usar apenas a categoria, validar que o estado pertence ao tipo e registrar a escolha no log; se a categoria não existir, não escrever.
- Repetir a escrita em cada interação: registrar a pendência com o último erro e tentar no máximo uma vez por interação explícita.
- API indisponível: manter o cache e o foco; o aviso não bloqueia a barra.
- Mudança de contrato: versão fixada e testes de contrato no Gateway.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Escrever o literal "Active" | Rejeitada: quebra em processos cujo estado se chama "In Progress" ou "Doing". |
| Fila com retry em background | Rejeitada: contraria o brief e adiciona worker, backoff e consumo de API sem necessidade. |
| Reverter para `Proposed` ao trocar de task | Rejeitada: o brief proíbe reversão e isso apagaria o histórico de trabalho. |
| Marcar como concluído ao sair | Rejeitada: o app nunca conclui itens automaticamente. |

## Rastreabilidade

- **Requisitos afetados:** FR-5, FR-8, NFR-4.
- **Documentos que aplicam esta decisão:** [HLD §5.3](../project/hld.md), [ADR-0003](./0003-cliente-desktop-sem-backend.md), [ADR-0008](./0008-semantica-do-timer-de-foco.md).
- **Questões em aberto:** Nenhuma.
