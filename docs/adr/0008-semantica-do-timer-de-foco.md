# ADR-0008: Semântica do timer de foco

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md)

## Contexto

O brief define um timer exclusivo por task: ao selecionar outra task, o tempo da anterior para de contar e o da nova começa. Não há pausa por inatividade, soma diária nem edição manual. Fechar o app encerra a sessão em andamento. Restam três ambiguidades que afetam a confiabilidade do registro: o que acontece durante suspensão do Windows, durante lock/inatividade e ao reabrir o app.

## Decisão

- O **main é o dono do relógio** e usa uma fonte monotônica para a sessão ativa; o horário de parede serve apenas para registrar início e fim em UTC.
- Existe **no máximo uma sessão ativa**. Fixar outra task encerra e acumula a anterior antes de iniciar a nova. Selecionar a task já em foco é no-op.
- **Lock e inatividade não pausam** o timer. O brief trata o app aberto como sessão de trabalho e proíbe pausa por inatividade.
- **Suspensão do Windows pausa** o relógio: o intervalo em que a máquina esteve suspensa não é contado. O `powerMonitor` marca a pausa e a retomada.
- **Fechar o app encerra** a sessão e faz flush. Nenhum tempo é contado com o app fechado.
- **Ao reabrir**, a task fixada é restaurada e uma nova sessão começa no momento da abertura. A v1 não tem autostart; abrir o app é uma ação intencional do usuário.
- **Checkpoint a cada 30 s** e no encerramento. Após crash, a sessão aberta é encerrada no último checkpoint, nunca no horário da recuperação.
- O acumulado é sempre derivado das sessões; se houver divergência, as sessões vencem.

## Consequências

### Positivas

- O tempo não infla durante suspensão nem durante o período em que o app esteve fechado.
- A perda máxima em crash é limitada a 30 s.
- A semântica é simples de explicar ao usuário e de testar.
- O relógio monotônico resiste a mudanças de horário e fuso.

### Negativas / trade-offs

- Se o app ficar aberto sem trabalho real, o tempo continua contando; isso é aceito pelo brief e é o custo de não pausar por inatividade.
- O checkpoint introduz até 30 s de perda em crash.
- Reabrir o app inicia o timer sem confirmação; um autostart futuro exigirá revisar esta decisão.
- Lock não pausa, então uma máquina bloqueada durante o almoço continua contando.

### Riscos e mitigação

- Tempo inflado por app aberto: aceito como semântica do produto; a interface mostra claramente a task em foco e o tempo corrente.
- Suspensão não detectada: testar `powerMonitor` em sleep, hibernação e retomada; validar em máquina real.
- Crash com perda maior que 30 s: reduzir o intervalo se necessário, com custo de escrita; medir.
- Relógio de parede alterado: usar monotônico para a sessão e UTC para os registros.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Pausar por inatividade ou lock | Rejeitada: contraria o requisito explícito de não pausar por inatividade. |
| Contar o tempo de suspensão | Rejeitada: inflaria o registro em noites e fins de semana com a máquina suspensa. |
| Reabrir pausado até o usuário clicar | Rejeitada: adiciona atrito e não há autostart na v1; a abertura é intencional. |
| Persistir apenas o total acumulado | Rejeitada: dificulta auditoria e recuperação; as sessões são a fonte de verdade. |

## Rastreabilidade

- **Requisitos afetados:** FR-4, FR-6, FR-9, NFR-7.
- **Documentos que aplicam esta decisão:** [HLD §5.3, §5.4 e §6](../project/hld.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md), [ADR-0005](./0005-store-local-em-json-atomico.md).
- **Questões em aberto:** Nenhuma.
