# ADR-0003: Cliente desktop sem backend, chamando a REST API diretamente

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md)

## Contexto

O AWA é uma ferramenta interna para um desenvolvedor, com estado estritamente local e autenticação por PAT. O brief não prevê histórico central, colaboração, telemetria ou múltiplas organizações. Introduzir um servidor criaria infraestrutura, autenticação própria, deploy e um novo lugar para armazenar segredos, sem requisito de produto que o justifique na v1.

## Decisão

Não ter backend. O **processo principal do Electron chama a REST API do Azure DevOps diretamente**, com `api-version=7.1`, usando o PAT do usuário. Toda a lógica de integração fica isolada no Azure DevOps Gateway; nenhum renderer faz chamadas de rede para o Azure DevOps.

O app não coleta telemetria nem mantém dados em nuvem própria. Logs e histórico ficam na máquina do usuário.

## Consequências

### Positivas

- Zero infraestrutura própria, zero custo de hospedagem e nenhum segredo central para operar.
- Menos latência e menos pontos de falha: uma chamada do desktop ao Azure DevOps.
- Superfície de ataque menor: não há endpoint público, banco central ou credencial de serviço.

### Negativas / trade-offs

- Sem histórico central, agregação entre usuários ou backup gerenciado; a perda do disco local perde o histórico.
- O PAT fica no cliente. Ele pertence ao próprio usuário, mas qualquer comprometimento da sessão Windows pode alcançá-lo.
- Rate limits e mudanças de API são sentidos por cada cliente, sem um ponto central de cache.
- Uma futura necessidade de colaboração ou relatórios exigirá um backend e provavelmente OAuth.

### Riscos e mitigação

- PAT exposto: armazenamento no Credential Manager, uso restrito ao main, escopo mínimo e logs redigidos ([ADR-0006](./0006-pat-no-windows-credential-manager.md)).
- Mudança de contrato da API: versão fixada, testes de contrato e isolamento no Gateway.
- Sem backup: documentar RPO/RTO locais no HLD e aceitar a perda de histórico como limitação da v1.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| Backend-for-frontend com OAuth | Rejeitada na v1: adiciona infraestrutura, sessão de servidor e custo operacional sem requisito de produto. |
| Função serverless como proxy do PAT | Rejeitada: o PAT continuaria necessário, e o proxy cria um novo segredo e um novo deploy para manter. |
| SDK oficial do Azure DevOps | Não é uma alternativa arquitetural: continuaria sendo um cliente direto; a escolha de biblioteca fica para o LLD. |

## Rastreabilidade

- **Requisitos afetados:** FR-1, FR-5, FR-7, NFR-5, NFR-10.
- **Documentos que aplicam esta decisão:** [HLD §3, §7 e §9](../project/hld.md), [ADR-0006](./0006-pat-no-windows-credential-manager.md).
- **Questões em aberto:** Nenhuma.
