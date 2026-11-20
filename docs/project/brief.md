# PRODUCT BRIEF: AWA — Azure Work Assistant

> **Autor:** Ericles Ribeiro

## Resumo Executivo

O AWA é uma aplicação desktop minimalista para desenvolvedores que trabalham com Azure DevOps. Ele autentica com um PAT, lista os work items atribuídos ao usuário e permite fixar **uma** task em uma barra fina no topo da tela — com detalhes sob demanda, timer de foco e transição automática do item para "em andamento". O objetivo não é substituir o Azure DevOps: é eliminar a troca de tela necessária para responder "qual é a minha task agora?" e manter o desenvolvedor no contexto escolhido.

## Problema

O desenvolvedor começa o dia abrindo o Azure DevOps no navegador para descobrir o que está atribuído a ele. Depois, a cada interrupção — revisão, reunião, mensagem — volta ao navegador para conferir o item, reler a descrição e lembrar em que ponto parou. Cada uma dessas idas custa uma aba, um login, um scroll e a reconstrução mental do contexto.

O estado do item também envelhece: mantê-lo atualizado exige sair do código e editar o work item à mão, então o quadro do time rapidamente deixa de refletir o que está sendo feito. Ao fim do dia, não há registro confiável de onde o tempo foi gasto.

O custo não é uma tarefa impossível: é a soma de micro-interrupções. A interface completa do Azure DevOps é a ferramenta errada para a pergunta mais frequente do dia, que é pequena e repetitiva.

## Solução

Uma barra persistente, discreta e sempre visível na parte superior da tela:

1. **Conexão única** com Azure DevOps por PAT — leitura dos work items atribuídos ao usuário e escrita restrita à transição de estado —, com a lista mantida em cache.
2. **Uma task em foco por vez**, fixada na barra e visível sobre qualquer janela, em todas as telas e monitores, com atalho global para mostrar ou ocultar.
3. **Barra compacta e expansível:** título e estado à vista; ao expandir, descrição, critérios de aceite e link para abrir o item no Azure DevOps.
4. **Timer de foco exclusivo:** ao selecionar outra task, o tempo da anterior para de contar e o da nova começa. O tempo é acumulado por task — sem pausa por inatividade, sem soma diária e sem edição manual. Fechar o app encerra a sessão em andamento.
5. **Transição de estado:** ao entrar em foco, o item avança da categoria "proposto" para "em andamento", mapeada pela categoria do processo e não pelo nome literal. O app nunca reverte o estado e nunca marca o item como concluído; a automação pode ser desativada.
6. **Estado local:** task atual, tempos acumulados e credenciais no Windows Credential Manager.

A v1 mantém todo o estado localmente e faz uma única escrita no Azure DevOps: a transição para "em andamento". Se essa escrita falhar — rede ou permissão —, o foco continua e o aviso volta na próxima interação com a barra, sem retry em segundo plano. Um PAT expirado gera aviso persistente na barra, com link para renovar, sem interromper o trabalho.

## O Que Torna Isto Diferente

Não há fosso competitivo. A vantagem é de formato, não de tecnologia: o Azure DevOps já resolve o problema completo, e é justamente por ser completo que ele é pesado para a pergunta do momento. O AWA aposta em uma única decisão por vez — uma task fixada, um timer, zero navegação — em vez de um dashboard. Para uma ferramenta interna, isso é suficiente como tese; se o produto for além do time, essa diferença precisará ser reavaliada.

## Quem Isto Serve

**Desenvolvedor do time** que tem work items atribuídos no Azure DevOps e alterna entre código, revisões e reuniões ao longo do dia. É o usuário principal e o único previsto na v1.

## Critérios de Sucesso

1. **Adoção diária:** o app fica aberto durante a jornada em pelo menos 4 de 5 dias úteis, a partir da segunda semana de uso.
2. **Custo de seleção:** fixar ou trocar a task atual leva no máximo 2 interações com o app já aberto.
3. **Consulta redundante eliminada:** o desenvolvedor não abre mais o Azure DevOps no navegador apenas para conferir qual é a sua task atual ou quanto tempo passou nela.
4. **Estado coerente:** nenhum item em foco permanece na categoria "proposto" no Azure DevOps depois de selecionado.

## Escopo

Ferramenta interna, restrita a uma organização/projeto do Azure DevOps, sem requisito de distribuição pública na v1.

**Dentro:**
- Aplicação desktop para Windows.
- PAT com leitura de work items e escrita limitada à transição de estado; credenciais no Windows Credential Manager.
- Barra always-on-top compacta e expansível, em todas as telas e monitores, com atalho global.
- Uma task em foco por vez, com tempo acumulado por task e histórico local entre sessões.
- Transição automática para a categoria "em andamento", desativável, sem reversão e sem conclusão automática.
- Estado local do app (task atual, histórico de foco) sem sincronização.

**Fora:**
- Geração de prompts ou qualquer recurso de IA — adiado para a próxima versão.
- Qualquer outra escrita no Azure DevOps: criar, editar, comentar, reatribuir ou mudar prioridade.
- Reverter estado ao trocar de task ou marcar itens como concluídos automaticamente.
- Edição manual do tempo acumulado e retry automático de escrita em segundo plano.
- Notificações e polling em segundo plano — a barra atualiza ao abrir ou expandir, sem custo de performance.
- Abrir IDE, criar branch ou automatizar repositório — o fluxo de desenvolvimento acontece fora do app.
- Pull requests, builds e pipelines — o escopo é work items atribuídos ao usuário.
- Múltiplas organizações/projetos, versão web/mobile e recursos de colaboração ou telemetria de equipe.

## Visão

Se a barra se provar útil, ela deixa de ser um visualizador de task e passa a ser o ponto de partida do trabalho: gerar o contexto da task para o agente de código, nomear a branch, abrir o repositório certo e acompanhar o progresso de ponta a ponta. O AWA vira a âncora de contexto do dia, não mais uma aba.
