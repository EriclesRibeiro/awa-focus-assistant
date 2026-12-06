# Política de segurança

O AWA é um aplicativo desktop que guarda um token de acesso pessoal (PAT) do Azure DevOps e escreve no
work item em foco. Segurança aqui não é um extra: é o que permite o app existir.

## Versões suportadas

| Versão | Suporte |
| --- | --- |
| `main` (v0.2.x) | desenvolvimento ativo |
| v0.1.0 | publicada, correções pontuais |

## Como reportar

Use o **relato privado de vulnerabilidade** do GitHub:
[Security → Report a vulnerability](https://github.com/EriclesRibeiro/awa-focus-assistant/security/advisories/new).

Não abra issue pública para falha de segurança. O relato é privado até a correção.

## Escopo

Interessam especialmente:

- manuseio do PAT — armazenamento, leitura, redação em log e exposição via IPC;
- isolamento de contexto, sandbox e superfície de IPC entre renderer e main;
- renderização de título, descrição e critérios de aceite vindos do Azure DevOps (XSS);
- links externos e allowlist;
- integridade do instalador e do arquivo de atualização.

## O que o app nunca faz

- grava o PAT em texto claro, no store, em log, em URL ou em resposta de IPC;
- expõe o PAT ao renderer;
- persiste descrição ou critérios de aceite em disco;
- envia telemetria ou qualquer dado para fora das chamadas ao Azure DevOps.

## O que esperar

Projeto pessoal, mantido por uma pessoa, sem SLA. O objetivo é confirmar o recebimento em alguns dias e
corrigir o que for reproduzível. Vulnerabilidade explorável em versão publicada vira correção prioritária.

## Fora de escopo

- limitações conhecidas do Windows (sobreposição em tela cheia exclusiva, UAC);
- alerta do SmartScreen por instalador não assinado — é consequência conhecida da distribuição interna;
- engenharia social e ataques físicos.
