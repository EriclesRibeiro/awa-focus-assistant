# Architecture Decision Records

Decisões arquiteturais duráveis do AWA. Cada registro é independente; o HLD contém apenas referências e a aplicação de cada decisão.

| ADR | Título | Status | Data |
|---|---|---|---|
| [0001](./0001-electron-react-como-runtime-desktop.md) | Electron + React + TypeScript como runtime desktop | Accepted | 2026-11-20 |
| [0002](./0002-uma-janela-de-barra-por-monitor.md) | Uma janela de barra por monitor | Accepted | 2026-11-20 |
| [0003](./0003-cliente-desktop-sem-backend.md) | Cliente desktop sem backend, chamando a REST API diretamente | Accepted | 2026-11-20 |
| [0004](./0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado e do timer | Accepted | 2026-11-20 |
| [0005](./0005-store-local-em-json-atomico.md) | Store local em JSON versionado com escrita atômica | Accepted | 2026-11-20 |
| [0006](./0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | 2026-11-20 |
| [0007](./0007-transicao-de-estado-por-categoria.md) | Transição de estado por categoria, com escrita única e sem retry em background | Accepted | 2026-11-20 |
| [0008](./0008-semantica-do-timer-de-foco.md) | Semântica do timer de foco | Accepted | 2026-11-20 |
| [0009](./0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna sem assinatura | Accepted | 2026-11-20 |
| [0010](./0010-modo-da-barra-em-janela-unica.md) | Modo da barra em janela única, com estado próprio e clique explícito | Accepted | 2026-11-28 |
| [0011](./0011-ancora-configuravel-e-hit-test.md) | Âncora configurável e hit-test pela forma visível | Accepted | 2026-11-28 |

## Convenções

- IDs são sequenciais e nunca reutilizados. Para substituir uma decisão, crie uma nova ADR e marque a anterior como `Superseded`.
- `Accepted` exige confirmação explícita do decisor; propostas ficam em `Proposed`.
- O HLD aplica estas decisões, mas não repete contexto, justificativa ou alternativas.
