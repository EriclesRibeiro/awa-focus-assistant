<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design-v0.2.0/assets/brand/awa-logo-mark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/design-v0.2.0/assets/brand/awa-logo-mark-light.svg">
    <img src="docs/design-v0.2.0/assets/brand/awa-logo-mark-light.svg" alt="AWA" width="240">
  </picture>
</p>

<h1 align="center">AWA</h1>

<p align="center">
  <strong>Azure Work Assistant</strong><br>
  Uma task em foco. Um cronômetro honesto. Nenhuma aba a mais.
</p>

<p align="center">
  <a href="https://github.com/EriclesRibeiro/awa-focus-assistant/releases/tag/v0.1.0"><img src="https://img.shields.io/badge/v0.1.0-publicado-F2C36B?style=flat&labelColor=0F141A" alt="v0.1.0 publicado"></a>
  <a href="https://github.com/EriclesRibeiro/awa-focus-assistant/tree/main"><img src="https://img.shields.io/badge/v0.2.0-em%20main-7CC7FF?style=flat&labelColor=0F141A" alt="v0.2.0 em main"></a>
  <a href="https://github.com/EriclesRibeiro/awa-focus-assistant/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/EriclesRibeiro/awa-focus-assistant/ci.yml?style=flat&label=CI&labelColor=0F141A" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0F141A?style=flat&logo=windows11&logoColor=7CC7FF" alt="Windows 10 e 11">
  <img src="https://img.shields.io/badge/Electron-45-0F141A?style=flat&logo=electron&logoColor=7CC7FF" alt="Electron 45">
</p>

<p align="center">
  <sub><strong>Estudo de engenharia de software assistida por IA.</strong> Documentação, código e testes foram
  produzidos com agentes, sob revisão humana. O método — inclusive o que deu errado — está em
  <a href="docs/project/method.md">docs/project/method.md</a>.</sub>
</p>

---

## 🎯 O problema

O Azure DevOps responde “quais são as minhas tasks”. O dia a dia responde outra pergunta: **qual delas agora?**

Para descobrir, você abre o navegador, acha o board, lembra o número do item e volta. Depois esquece de iniciar o timer — e descobre no fim do dia que metade do trabalho não foi contabilizada. O custo não é a consulta: é o contexto que se perde em cada ida e volta.

O AWA mantém **uma** task na tela, acumula o tempo real de trabalho e move o item para *Em andamento* sozinho.

## ⚡ O que ele faz

| Recurso | O que muda |
| --- | --- |
| **Uma task por vez** | a barra mostra só a que está em foco — trocar é uma decisão explícita |
| **Timer por sessão** | acumula com relógio monotônico, sobrevive a suspensão e reinício |
| **Transição automática** | ao começar, o work item vai para *Em andamento* |
| **Sem navegador** | nenhuma aba, login ou board abertos |
| **PAT no lugar certo** | a credencial vive só no main e no Windows Credential Manager |

## 🟡 O sinal

A interface não é uma janela: é um **ponto de luz na borda da tela**, com o fio que o prende. Ele responde de relance, sem roubar foco.

| Estado | Sinal | Leitura |
| --- | --- | --- |
| Em foco | âmbar aceso | há uma sessão correndo |
| Pausado | âmbar apagado | o tempo está parado |
| Aviso | vermelho | precisa de você — o painel diz o quê |
| Sem sessão | sem sinal | a janela fica oculta; a bandeja ou o atalho abre o painel |

Clicar abre o painel com a task, o tempo e os detalhes. O âmbar é o único acento quente decorativo:
cor aqui significa atenção, nunca enfeite. O vermelho existe só como aviso.

## 🖥️ Requisitos

- **Windows 10 ou 11**, x64
- Conta no **Azure DevOps** com um PAT de work items
- Sem privilégios de administrador — a instalação é por usuário

## 🚀 Instalação

Baixe o instalador da versão publicada na página de [releases](https://github.com/EriclesRibeiro/awa-focus-assistant/releases/latest):

```text
AWA-0.1.0-x64.exe
```

> [!NOTE]
> O instalador não é assinado digitalmente, então o SmartScreen pode pedir confirmação. Não há atualização automática: cada versão é baixada e instalada manualmente.

Depois de instalar, abra o AWA. Sem sessão não há sinal na tela: use o atalho ou o ícone da bandeja para
abrir o painel e informe o PAT em **Preferências**.

## 🛠️ Desenvolvimento

Pré-requisitos: **Node 24+** e **pnpm 12+**.

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

<details>
<summary><strong>Comandos disponíveis</strong></summary>

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | sobe o app em modo desenvolvimento |
| `pnpm verify` | typecheck + lint + testes — é o gate de PR |
| `pnpm test` | testes unitários |
| `pnpm test:coverage` | testes com cobertura |
| `pnpm test:contract` | contratos de IPC |
| `pnpm test:security` | testes de segurança |
| `pnpm test:perf` | performance (fora do gate de PR) |
| `pnpm build` | build de produção em `out/` |
| `pnpm package` | build + instalador NSIS + verificação do pacote |
| `pnpm verify:package` | valida o pacote já gerado |
| `pnpm secret:smoke` | cria e remove uma credencial de teste no Credential Manager |
| `pnpm smoke:app` | smoke do executável empacotado |
| `pnpm soak:app` | soak de longa duração |
| `pnpm format:check` | confere a formatação |

</details>

## 🧱 Arquitetura

O **main** é dono do estado, do timer e do store. Bar e Settings são views: não têm Node, não falam com a rede e não guardam o PAT.

```mermaid
flowchart LR
    Bar["Bar<br/>(renderer)"] -->|IPC| Main["Main<br/>estado · timer · store"]
    Settings["Settings<br/>(renderer)"] -->|IPC| Main
    Main --> Store[("Store local<br/>UTC no repouso")]
    Main --> Keyring["Windows Credential<br/>Manager"]
    Main -->|HTTPS| Azure["Azure DevOps"]
    Main --> Logger["Log"]
```

Invariantes que valem em qualquer mudança:

- uma única instância; o store é escrito apenas pelo main;
- o PAT nunca aparece em renderer, log, store, URL ou resposta de IPC;
- título, descrição e critérios de work item são conteúdo não confiável — renderizados como texto;
- sessões são a fonte de verdade do tempo; o total é derivado, nunca persistido.

O detalhe está no [HLD](docs/project/hld.md) e nos [LLDs por componente](docs/project/lld/README.md).

## 📚 Documentação

| Documento | O que responde |
| --- | --- |
| 📋 [Product Brief](docs/project/brief.md) | problema, escopo e o que conta como sucesso |
| 🏛️ [HLD](docs/project/hld.md) | arquitetura de alto nível, NFRs e deployment |
| 🧩 [LLD por componente](docs/project/lld/README.md) | contratos, dados e fluxos de cada parte |
| 🗄️ [ADRs](docs/adr/README.md) | decisões duráveis e o porquê delas |
| 🧪 [Harness](docs/project/harness.md) | toolchain, testes, CI e packaging |
| 🔀 [Workflow](docs/project/workflow.md) | branches, commits, DoD e release |
| 🎨 [Design V2](docs/design-v0.2.0/README.md) | a interface atual: sinal, painel e estados |
| 🖼️ [Design V1](docs/design-v0.1.0/README.md) | o design publicado na v0.1.0 |
| ✒️ [Marca](docs/design-v0.2.0/assets/brand/README.md) | símbolo, ícones e regras de uso |
| 🧭 [Método](docs/project/method.md) | como o projeto foi construído com agentes de código |
| 🤖 [AGENTS](AGENTS.md) | guia de entrada para agentes de código |

## ✅ Qualidade

Todo PR passa por `pnpm verify` no CI: typecheck, lint sem warnings e a suíte de testes. Contratos de IPC e testes de segurança rodam como suítes separadas; performance roda em `workflow_dispatch` e em tags, porque depende do runner.

O pacote é verificado por `pnpm package`, que falha se faltar recurso, ícone ou se o executável não abrir.

## 🗺️ Roadmap

- **v0.2.0** — dogfood de 3 a 5 dias, matriz de 2 e 3 monitores, soak na build nova e release pelo fluxo normal.
- **Depois** — assinatura de código, atualização automática e SBOM antes de ampliar a distribuição.
- **Sempre** — bug reproduzível vira patch release; melhoria passa por plano antes de virar feature.

## 📄 Licença

Projeto pessoal. O `package.json` marca `UNLICENSED`: o código está público para leitura e estudo, mas não
é distribuído sob licença aberta e não há permissão implícita de reuso.

Este projeto não tem vínculo com a Microsoft. *Azure* e *Azure DevOps* são marcas da Microsoft.

---

<p align="center">
  <sub>Feito para Windows. O nome vem de <em>Azure Work Assistant</em>.</sub>
</p>
