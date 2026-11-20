# ADR-0009: Empacotamento e distribuição interna sem assinatura

> **Status:** Accepted
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Substitui:** Não se aplica
> **Substituída por:** Não se aplica
> **Referências:** [HLD](../project/hld.md), [brief](../project/brief.md), [ADR-0001](./0001-electron-react-como-runtime-desktop.md)

## Contexto

O AWA é uma ferramenta interna, sem requisito de distribuição pública na v1. O público é um time pequeno de desenvolvedores em Windows. Não há orçamento definido para certificado de assinatura, loja ou infraestrutura de atualização. O app precisa ser instalado e atualizado sem privilégio de administrador na máquina do desenvolvedor.

## Decisão

- Empacotar com **`electron-builder`**, instalador **NSIS x64 por usuário** (sem admin).
- Versionar em **semver** e gerar o artefato `AWA-Setup-x.y.z.exe`.
- Distribuir por **compartilhamento interno**; a atualização é manual, com desinstalar/instalar por cima.
- **Sem assinatura de código** e **sem auto-update** na v1.
- Dados do usuário ficam em `userData` e no Credential Manager; a desinstalação padrão pode preservar o histórico, e não há promessa de expurgo.

## Consequências

### Positivas

- Pipeline de build simples, sem conta de loja, certificado ou servidor de update.
- Instalação por usuário, sem UAC de administrador.
- Artefato único e previsível para o time.

### Negativas / trade-offs

- O SmartScreen pode exibir alerta de "aplicativo não reconhecido" na primeira execução.
- Atualização é manual e depende de o usuário buscar a nova versão.
- Sem rollback automatizado nem canal beta.
- Sem assinatura, não há garantia criptográfica de origem do binário.

### Riscos e mitigação

- SmartScreen bloquear a adoção: documentar o alerta e o procedimento interno; avaliar assinatura em versão futura.
- Versão desatualizada: comunicar releases no canal do time e manter changelog curto.
- Binário adulterado: distribuir por share controlado; assinatura fica como evolução.
- Antivírus falso positivo: testar o instalador nos endpoints do time antes de ampliar a distribuição.

## Alternativas consideradas

| Alternativa | Motivo para aceitar ou rejeitar |
|---|---|
| MSIX com assinatura | Rejeitada na v1: exige certificado e pipeline adicional; o benefício não justifica o custo para uso interno. |
| Executável portátil | Rejeitada: sem instalador, atalhos e desinstalação; pior experiência para o time. |
| Auto-update com servidor próprio | Rejeitada na v1: infraestrutura e assinatura para uma ferramenta de um time pequeno. |
| Instalador assinado | Adiada: é a evolução natural se o uso sair do time ou o SmartScreen atrapalhar a adoção. |

## Rastreabilidade

- **Requisitos afetados:** NFR-8, NFR-10.
- **Documentos que aplicam esta decisão:** [HLD §9](../project/hld.md), [ADR-0001](./0001-electron-react-como-runtime-desktop.md).
- **Questões em aberto:** Nenhuma.
