# ADR-0006: PAT somente no Windows Credential Manager e no main

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md)

## Contexto

O AWA usa um PAT do Azure DevOps com permissão de leitura de work items e escrita restrita à transição de estado. O brief exige que a credencial fique no Windows Credential Manager. O renderer executa React e renderiza conteúdo de work items vindo do Azure DevOps; ele não deve ter acesso ao segredo armazenado nem à capacidade de gravá-lo em disco. A digitação do PAT no formulário é o único momento em que o valor transita pelo renderer. Um PAT vazado permite alterar work items do usuário até ser revogado.

## Decisão

- O PAT é gravado e lido **exclusivamente pelo processo principal**, via Windows Credential Manager, com um alvo nomeado por organização.
- O PAT é digitado no formulário de Settings e enviado uma vez ao main; o renderer recebe apenas o resultado da validação e nunca lê o valor armazenado de volta.
- O main valida a janela de origem; comandos que alteram credenciais só são aceitos da Settings UI, e a Bar UI não tem getter nem setter do PAT.
- A conexão é validada contra o Azure DevOps **antes** de persistir o segredo. Se a gravação no Credential Manager falhar, a conexão não é salva.
- Não há fallback para arquivo, `localStorage`, variável de ambiente ou texto claro. Logs nunca registram o PAT, o header de autorização ou corpos de resposta com credenciais.
- O PAT recomendado usa o escopo mínimo de work items (`vso.work_write`, que inclui leitura e escrita de work items).
- A renovação abre a página de tokens do Azure DevOps no navegador padrão; o app não coleta a senha do usuário.
- Ao trocar de organização, o PAT anterior é removido do Credential Manager depois da confirmação do usuário.

## Consequências

### Positivas

- O segredo armazenado fica protegido pelo cofre por usuário do Windows, fora do renderer e do store comum.
- Um XSS no renderer não alcança o PAT armazenado; a entrada do formulário é transitória e o conteúdo de work item é tratado como não confiável.
- Sem credencial em texto claro em backup, repositório ou configuração versionada.
- Validação antes da gravação evita salvar um PAT inútil.

### Negativas / trade-offs

- A configuração não é portátil: outra máquina exige reentrada do PAT.
- O Credential Manager é por usuário Windows; trocar de usuário exige reconfigurar.
- Não há recuperação do segredo se o cofre for limpo; o usuário precisa renovar.
- Exige um binding nativo para o Windows Credential Manager; a escolha da biblioteca e o empacotamento ficam para o LLD, preferindo binários pré-compilados para evitar rebuild.
- O PAT continua sendo um segredo de longa duração; OAuth seria mais seguro, mas está fora do escopo da v1.

### Riscos e mitigação

- Vazamento por log: redaction central e teste que varre os logs em busca do valor.
- Exposição no renderer: API de IPC sem getter de segredo e revisão de contrato.
- Conteúdo de work item não confiável no renderer: exibir como texto ou sanitizar com allowlist, sem HTML ativo; CSP e links externos validados.
- PAT com escopo excessivo: documentar e orientar o escopo mínimo; a validação não consegue impor o escopo, apenas detectar 403.
- Cofre indisponível: bloquear a persistência e pedir reentrada; nunca cair para arquivo.
- Binding nativo incompatível com a versão do Electron: validar no início da implementação e tratar como gate de release; não há fallback em texto claro.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| DPAPI em arquivo próprio | Rejeitada: protege em repouso, mas não é o cofre pedido no brief e amplia a superfície de manuseio do segredo. |
| Texto claro em configuração | Rejeitada: inaceitável para um token com escrita. |
| OAuth com device code | Rejeitada na v1: mais seguro e sem PAT de longa duração, mas exige registro de app e fluxo interativo; fica para uma versão futura. |
| Variável de ambiente | Rejeitada: visível a processos do usuário e fácil de vazar em logs ou crash dumps. |

## Rastreabilidade

- **Requisitos afetados:** FR-1, FR-6, NFR-5.
- **Documentos que aplicam esta decisão:** [HLD §6, §7 e §8](../project/hld.md), [ADR-0003](./0003-cliente-desktop-sem-backend.md), [ADR-0004](./0004-main-process-como-dono-do-estado-e-timer.md).
- **Questões em aberto:** Nenhuma.
