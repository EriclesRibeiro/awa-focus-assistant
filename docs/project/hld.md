# HIGH-LEVEL DESIGN (HLD): AWA — Azure Work Assistant

> **Status:** final
> **Versão:** 1.0
> **Data:** 2026-11-20
> **Autor:** Ericles Ribeiro
> **Referências:** [Product Brief](./brief.md), [índice de ADRs](../adr/README.md)

## 1. Contexto e escopo

O AWA é uma aplicação desktop Windows para um desenvolvedor que trabalha com Azure DevOps. Ele existe para responder, sem trocar de tela, à pergunta "qual é a minha task agora?": uma barra always-on-top mantém **uma** task fixada, com título, estado, tempo acumulado e detalhes sob demanda. Ao fixar uma task, o app inicia um timer exclusivo e tenta movê-la da categoria "proposto" para "em andamento" no Azure DevOps.

Este HLD cobre a arquitetura da v1: o cliente desktop, o estado local, a integração REST com o Azure DevOps e a distribuição interna no Windows. Ele **não** cobre a implementação detalhada de módulos, schemas, payloads ou algoritmos — isso pertence ao LLD.

**Fora do escopo arquitetural da v1:** geração de prompts ou qualquer recurso de IA; outras escritas no Azure DevOps; reversão de estado e conclusão automática; edição manual de tempo; retry automático em background; polling; notificações do sistema; múltiplas organizações/projetos; versão web/mobile; relatórios, exportação e telemetria de equipe; integração com IDE, branches, pull requests, builds e pipelines.

**Termos usados neste documento:**

- **Task em foco:** work item fixado na barra e selecionado para o timer; com o app aberto, sua sessão de tempo está ativa.
- **Sessão de foco:** intervalo contínuo entre fixar uma task e trocar de task ou encerrar o app.
- **Categoria de estado:** classificação do processo do Azure DevOps (`Proposed`, `InProgress`, `Resolved`, `Completed`, `Removed`), independente do nome literal do estado.
- **Transição pendente:** falha de escrita registrada localmente para nova tentativa em uma interação explícita do usuário.

## 2. Drivers de arquitetura

**Objetivos de qualidade, em ordem:**

1. **Confiabilidade do registro de tempo** — o timer não pode perder tempo nem inflar o total por suspensão, crash ou restauração.
2. **Baixo atrito** — fixar ou trocar a task em no máximo 2 interações, com resposta percebida imediata.
3. **Discrição e pegada** — barra fina, sempre visível, sem polling e com consumo de recursos compatível com o dia inteiro aberto.

**Restrição transversal:** o PAT é um segredo com permissão de escrita em work items. Ele é digitado no formulário de Settings, enviado ao main apenas para validação e armazenamento e nunca lido de volta pelo renderer, gravado em logs ou persistido em claro.

### Requisitos funcionais

| ID | Requisito | Prioridade |
|---|---|---|
| FR-1 | Conectar a uma organização/projeto do Azure DevOps com PAT e listar os work items atribuídos ao usuário, excluindo as categorias `Completed` e `Removed`. | Must |
| FR-2 | Fixar uma task e exibi-la em uma barra always-on-top em todos os monitores, com atalho global para mostrar ou ocultar todas as barras. | Must |
| FR-3 | Oferecer barra compacta com título, estado e tempo; ao expandir, exibir descrição, critérios de aceite e link para abrir o item no Azure DevOps. | Must |
| FR-4 | Manter um timer exclusivo por task, acumulado entre sessões, sem pausa por inatividade e sem edição manual; fechar o app encerra a sessão em andamento. | Must |
| FR-5 | Ao entrar em foco, transicionar o item da categoria `Proposed` para `InProgress` pelo mapeamento de categoria, sem reverter, sem concluir e com automação desativável. | Must |
| FR-6 | Persistir localmente a task atual, os tempos acumulados e a configuração; guardar o PAT no Windows Credential Manager. | Must |
| FR-7 | Atualizar lista e detalhes ao abrir ou expandir a barra, usando cache local; não fazer polling em background. | Must |
| FR-8 | Falha de escrita não bloqueia o foco e gera aviso na próxima interação; PAT expirado gera aviso persistente com link para renovação. | Must |
| FR-9 | Garantir uma única task em foco e uma única instância do app; trocar de task encerra a sessão anterior. | Must |
| FR-10 | Permitir configurar organização, projeto, PAT, automação e atalho global; operar a partir da bandeja do Windows. | Must |

### Requisitos não funcionais

| ID | Requisito | Meta | Prioridade |
|---|---|---|---|
| NFR-1 | Latência de interação | Mostrar/ocultar ≤ 150 ms p95; seleção de task refletida ≤ 200 ms | Must |
| NFR-2 | Pegada de recursos | RAM ≤ 250 MB com 2 monitores; CPU idle < 1% | Must |
| NFR-3 | Inicialização | Barra visível ≤ 3 s usando cache após a primeira conexão; atualização em até 2 s adicionais | Must |
| NFR-4 | Operação offline | Timer, troca de task e leitura de cache funcionam sem rede; transição fica pendente | Must |
| NFR-5 | Segurança de segredos e conteúdo | PAT armazenado somente no main e no Credential Manager; a entrada do formulário é transitória; nunca é lido de volta pelo renderer, gravado em logs ou persistido em claro; isolamento de contexto e sandbox ativos; TLS; conteúdo de work item tratado como não confiável, sem HTML ativo | Must |
| NFR-6 | Privacidade | Sem telemetria; sem descrições ou critérios de aceite em disco; cache mínimo e local | Must |
| NFR-7 | Confiabilidade do timer | Erro ≤ 1 s por dia; perda ≤ 30 s em crash; instância única | Must |
| NFR-8 | Compatibilidade | Windows 10 21H2+ e Windows 11 x64; DPI misto; hot-plug de monitores | Must |
| NFR-9 | Manutenibilidade | TypeScript strict; testes da máquina de estados, do mapeamento de categoria e do store; contratos tipados | Should |
| NFR-10 | Custo | Zero infraestrutura própria; sem backend | Must |

### Restrições

- Runtime **Electron + React + TypeScript** ([ADR-0001](../adr/0001-electron-react-como-runtime-desktop.md)).
- Windows-only na v1; uma organização e um projeto por instalação.
- Autenticação exclusivamente por PAT; sem OAuth, sem backend e sem proxy ([ADR-0003](../adr/0003-cliente-desktop-sem-backend.md)).
- Estado estritamente local; sem sincronização entre máquinas e sem exportação.
- Sem polling, retry em background, telemetria ou IA.
- Distribuição interna, instalador NSIS x64 por usuário, sem assinatura e sem auto-update ([ADR-0009](../adr/0009-empacotamento-e-distribuicao-interna.md)).

## 3. Visão geral (C4 nível 1 — contexto)

Atores e sistemas externos. O AWA não tem servidor próprio: o processo principal do desktop fala diretamente com o Azure DevOps e usa o sistema operacional para segredo, atalhos e monitores.

```mermaid
C4Context
  title Contexto do AWA
  Person(dev, "Desenvolvedor", "Usuário único da v1")
  System(awa, "AWA Desktop", "Barra de foco para Azure DevOps no Windows")
  System_Ext(ado, "Azure DevOps Services", "Work items e estados")
  System_Ext(win, "Windows", "Credential Manager, atalhos, monitores e bandeja")
  Rel(dev, awa, "Fixa task, consulta tempo e controla a barra")
  Rel(awa, ado, "Lê work items e transiciona estado", "HTTPS REST 7.1")
  Rel(awa, win, "Guarda o PAT e integra com shell e monitores")
```

## 4. Containers e componentes (C4 nível 2)

### 4.1 Containers

```mermaid
C4Container
  title Containers do AWA
  Person(dev, "Desenvolvedor", "Windows 10/11")
  System_Ext(ado, "Azure DevOps Services", "REST API 7.1")
  System_Ext(cred, "Windows Credential Manager", "Segredo do PAT")
  System_Boundary(app, "AWA Desktop") {
    Container(main, "Main Process", "Electron + TypeScript", "Estado, timer, API e persistência")
    Container(bar, "Bar UI", "React + TypeScript", "Uma janela por monitor")
    Container(settings, "Settings UI", "React + TypeScript", "Conexão e preferências")
    ContainerDb(store, "Local Store", "JSON versionado", "Config, foco, sessões e cache")
  }
  Rel(dev, bar, "Fixa e troca task, expande")
  Rel(dev, settings, "Configura conexão")
  Rel(bar, main, "IPC tipado")
  Rel(settings, main, "IPC tipado")
  Rel(main, bar, "Snapshot e eventos", "IPC push")
  Rel(main, store, "Leitura e escrita atômica")
  Rel(main, cred, "Lê e grava PAT")
  Rel(main, ado, "HTTPS e JSON Patch")
```

| Contêiner | Responsabilidade | Tecnologia | Dados que possui | Requisitos atendidos |
|---|---|---|---|---|
| Main Process | Ciclo de vida do app, orquestração, fonte única de verdade, hub de IPC e dono das integrações | Electron, Node.js, TypeScript | Estado de negócio em memória | FR-2, FR-4, FR-5, FR-6, FR-9, NFR-1, NFR-3, NFR-5, NFR-7 |
| Bar UI | N janelas topmost, uma por monitor; visão compacta e expandida; lista, detalhes, tempo e avisos | React, TypeScript, Chromium | Apenas estado de expansão local ao display | FR-2, FR-3, FR-4, FR-8, NFR-1, NFR-2, NFR-8 |
| Settings UI | Conexão, projeto, PAT, automação e atalho global | React, TypeScript, Chromium | Apenas estado de formulário; o PAT existe só durante a digitação | FR-1, FR-5, FR-6, FR-10 |
| Local Store | Persistência durável local com schema versionado | Arquivo JSON em `userData` | Configuração, foco, sessões, cache e pendências | FR-6, NFR-7 |

### 4.2 Componentes

| Componente | Contêiner | Responsabilidade | Dados | Requisitos |
|---|---|---|---|---|
| Window & Shortcut Manager | Main | Cria, posiciona e sincroniza as barras; aplica always-on-top; registra atalho global; bandeja; instância única; reage a eventos de display e energia | Geometria efêmera de janelas | FR-2, FR-10, NFR-1, NFR-8 |
| Focus & Timer Engine | Main | Máquina de estado do foco; relógio monotônico; sessões; checkpoints; recuperação após crash | Foco atual e sessões | FR-4, FR-9, NFR-7 |
| Azure DevOps Gateway | Main | Valida conexão, executa WIQL, busca work items e detalhes, resolve categoria de estado e aplica a transição; mapeia erros | Cache de metadados e transição pendente | FR-1, FR-3, FR-5, FR-7, FR-8, NFR-4, NFR-5 |
| Persistence | Main | Schema, escrita atômica, backup, migrações e recuperação de leitura | Todo o estado durável | FR-6, NFR-7 |
| Secret Store | Main | Adaptador para leitura, gravação e remoção do PAT no Credential Manager | PAT | FR-1, FR-6, NFR-5 |
| IPC Bridge | Main e preload | Expõe API tipada e restrita a comandos permitidos; valida entradas e a janela de origem; mantém Node fora da UI | Nenhum | FR-2 a FR-8, NFR-5 |
| Logger | Main | Log local rotativo com redação de segredos, títulos e descrições | Logs operacionais | NFR-5, NFR-9 |

Cada barra é uma instância do mesmo renderer. O estado de negócio é global e vive no main; apenas o estado de expansão é local ao display onde o usuário interagiu. Isso permite expandir uma barra sem replicar o painel em todos os monitores.

## 5. Fluxos-chave

### 5.1 Primeira conexão e carga inicial

```mermaid
sequenceDiagram
  actor U as Desenvolvedor
  participant S as Settings UI
  participant M as Main
  participant C as Credential Manager
  participant A as Azure DevOps
  U->>S: Informa organização, projeto e PAT
  S->>M: Envia organização, projeto e PAT
  M->>A: Valida organização e projeto com o PAT
  alt credencial e projeto válidos
    A-->>M: 200
    M->>C: Grava PAT no alvo da organização
    M->>M: Persiste configuração
    M-->>S: Conectado
    M->>A: WIQL de itens atribuídos e busca em lote
    A-->>M: Itens e estados
    M->>M: Filtra Completed e Removed e atualiza o cache
    M-->>S: Lista pronta
  else 401 ou 403
    A-->>M: 401 ou 403
    M-->>S: Erro de credencial ou de permissão
  else falha ao gravar o segredo
    M-->>S: Erro de armazenamento, conexão não é salva
  end
```

O PAT é validado contra o Azure DevOps **antes** de ser gravado. A validação usa uma consulta de leitura de work items no projeto configurado, para não exigir escopo de administração de projeto. Se o Credential Manager falhar, a conexão não é persistida e o usuário precisa reentrar; não existe fallback para arquivo ou texto claro. (FR-1, FR-6, NFR-5)

### 5.2 Atualização da lista ao abrir ou expandir

```mermaid
sequenceDiagram
  actor U as Desenvolvedor
  participant M as Main
  participant A as Azure DevOps
  U->>M: Abre ou expande a barra
  M->>M: Entrega snapshot do cache imediatamente
  M->>A: WIQL e busca em lote, respeitando intervalo mínimo de 30 s
  alt sucesso
    A-->>M: Itens atualizados
    M->>M: Atualiza cache e snapshot
    M-->>U: Lista e estados atuais
    opt item expandido
      M->>A: Busca descrição e critérios do item
      A-->>M: Detalhes
      M-->>U: Painel expandido
    end
  else 401
    A-->>M: 401
    M-->>U: Banner persistente de PAT expirado com link de renovação
  else 403
    A-->>M: 403
    M-->>U: Aviso de permissão insuficiente no PAT
  else rede, 429 ou 5xx
    A-->>M: Falha
    M-->>U: Cache com aviso discreto de indisponibilidade
  end
```

O cache é exibido primeiro; a rede nunca bloqueia a abertura. O intervalo mínimo de 30 s entre atualizações evita rajadas quando várias barras são exibidas ao mesmo tempo. Ao expandir um item, descrição e critérios de aceite são buscados sob demanda e mantidos apenas em memória; se a rede falhar, o painel mantém o que já tiver sido carregado e mostra o aviso. Em `429`, o `Retry-After` é respeitado na próxima atualização manual; não há retry automático. (FR-3, FR-7, FR-8, NFR-4)

### 5.3 Fixar ou trocar a task e transicionar o estado

```mermaid
sequenceDiagram
  actor U as Desenvolvedor
  participant M as Main
  participant T as Focus e Timer
  participant A as Azure DevOps
  U->>M: Seleciona um work item
  M->>T: Encerra sessão anterior e acumula o tempo
  M->>T: Define novo foco e inicia relógio monotônico
  M-->>U: Snapshot para todas as barras
  M->>M: Resolve categoria do estado e tipo do item
  alt categoria Proposed e automação ativa
    M->>A: PATCH System.State para o estado InProgress do tipo
    alt sucesso
      A-->>M: 200
      M->>M: Atualiza cache e limpa pendência
    else falha
      A-->>M: Erro
      M->>M: Registra transição pendente
      M-->>U: Registra aviso para a próxima interação, foco continua
    end
  else já em outra categoria, ou automação desativada
    M->>M: Não escreve no Azure DevOps
  end
```

A transição é assíncrona e **não** bloqueia o foco: o timer começa primeiro, a escrita acontece depois. Trocar de task é o mesmo fluxo, com o encerramento da sessão anterior antes de iniciar a nova. Selecionar a task que já está em foco não reinicia o timer. Se a escrita falhar, a task continua em foco e a transição pendente é retentada apenas na próxima interação explícita do usuário — nunca em background. No máximo uma pendência é mantida, a da task em foco; ao trocar de foco, a pendência anterior é tentada uma vez e, se falhar de novo, é descartada com aviso. Erros permanentes, como item removido ou estado inválido, não viram pendência: geram aviso e são descartados. (FR-4, FR-5, FR-8, NFR-7)

### 5.4 Encerrar e restaurar

```mermaid
sequenceDiagram
  actor U as Desenvolvedor
  participant M as Main
  participant S as Local Store
  participant A as Azure DevOps
  U->>M: Sair pelo menu da bandeja
  M->>M: Encerra a sessão ativa
  M->>S: Persiste foco, sessão e checkpoint
  M->>M: Fecha janelas e libera o atalho global
  U->>M: Reabre o app
  M->>S: Carrega configuração, foco e tempos
  M-->>U: Barra visível com a task fixada
  M->>M: Inicia nova sessão a partir da abertura
  M->>A: Atualização assíncrona
```

Fechar o app encerra a sessão; nenhum tempo é contado com o app fechado. Ao reabrir, a task fixada é restaurada e uma nova sessão começa no momento da abertura, coerente com o uso manual do app na v1. Em crash, a sessão aberta é encerrada no último checkpoint, limitando a perda a 30 s. (FR-4, FR-6, NFR-7)

### 5.5 Mostrar e ocultar todas as barras

```mermaid
sequenceDiagram
  actor U as Desenvolvedor
  participant M as Main
  participant W as Barras
  U->>M: Atalho global
  alt barras visíveis
    M->>W: Oculta todas
  else barras ocultas
    M->>W: Mostra todas sem ativar
  end
```

As barras são pré-criadas e apenas ocultadas; a alternância não recria janelas nem consulta a rede. A exibição sem ativação evita roubar o foco do editor. Se o atalho padrão estiver ocupado, o registro falha de forma explícita e o usuário pode escolher outro em Settings. (FR-2, NFR-1)

## 6. Arquitetura de dados

| Entidade | Dono | Store | Consistência | Retenção | PII? |
|---|---|---|---|---|---|
| Configuração (organização, projeto, automação, atalho) | Main | JSON local | Forte; escritor único | Até reconfigurar ou remover os dados do app | Não |
| PAT | Secret Store | Windows Credential Manager | Forte | Até revogar, substituir ou trocar de organização | Segredo, não PII |
| Foco atual (work item, sessão, início) | Main | JSON local | Forte; escrito na seleção e no checkpoint | Sobrescrito a cada troca | Não |
| Sessão de foco (work item, início, fim, duração) | Main | JSON local | Forte; acréscimo com checkpoint | Indefinida na v1 | Não |
| Tempo acumulado por task | Main | JSON local, derivado das sessões | Eventual em relação às sessões; recalculado na carga | Indefinida na v1 | Não |
| Cache de work items (id, título, estado, categoria, tipo, URL, atualizado em) | Main | JSON local | Eventual; atualização sob demanda | 24 h ou próxima atualização | Pode conter informação confidencial de negócio; sem descrição ou critérios |
| Transição pendente (work item, estado alvo, erro, tentativa) | Main | JSON local | Forte | Até sucesso, troca de foco ou nova conexão | Não |
| Logs operacionais | Logger | Arquivo rotativo local | Eventual | 7 dias ou 3 arquivos de 5 MB | Não; redigidos |

**Modelo de consistência e recuperação:**

- O main é o único escritor do store; renderers nunca escrevem o store.
- O tempo acumulado é derivado das sessões; em divergência, as sessões são a fonte de verdade.
- As escritas são atômicas e mantêm um `.bak` da última versão válida. O schema tem versão e migração; falha de leitura tenta o backup e, se ambos falharem, o app inicia vazio com aviso explícito, sem apagar os arquivos.
- O checkpoint do timer ocorre a cada 30 s e no encerramento. A recuperação após crash fecha a sessão aberta no último checkpoint, nunca no horário atual.
- Não há sincronização entre máquinas, exportação ou expurgo automático de histórico na v1.

**Privacidade:** títulos de work items podem conter informação confidencial do negócio e, incidentalmente, nomes de pessoas. Por isso o cache guarda apenas metadados; descrição e critérios de aceite são buscados ao expandir e mantidos somente em memória. Logs não registram título, descrição, corpo de resposta ou PAT.

**Escopo da configuração:** o store pertence a uma organização. Trocar de organização exige confirmação, remove o PAT anterior do Credential Manager e limpa o histórico local e o cache, porque IDs de work item não são globalmente únicos; trocar de projeto dentro da mesma organização é permitido e preserva o histórico.

## 7. Interfaces

| Origem | Destino | Sync/Async | Protocolo | Contrato (referência) | SLA | Falha |
|---|---|---|---|---|---|---|
| Bar UI e Settings UI | Main | Sync (invoke) + async (push) | Electron IPC via preload | API de bridge tipada; contrato detalhado no LLD | ≤ 50 ms p95 local | Erro tipado; UI mantém o último snapshot e mostra banner |
| Main | Azure DevOps | Sync (request/response) | HTTPS REST `api-version=7.1`; JSON Patch para estado | API pública do Azure DevOps: WIQL, busca em lote de work items, estados por tipo e JSON Patch | Timeout de 10 s; disponibilidade herdada do Azure DevOps | 401 → banner de PAT; 403 → permissão; 404/409 → aviso de item ou estado inválido, sem pendência; 429 → respeita `Retry-After`; 5xx/rede → cache e aviso; sem retry em background |
| Main | Windows Credential Manager | Sync | Win32 Credential API | Alvo nomeado por organização; detalhe no LLD | ≤ 10 ms local | Falha impede persistir o segredo; solicita reentrada; nunca grava em claro |
| Main | Local Store | Sync | Arquivo JSON versionado | Schema v1; detalhe no LLD | ≤ 20 ms local | Corrupção → `.bak`; falha de escrita → modo somente leitura com aviso |
| Main | Windows Shell | Async | APIs do Electron para display, energia, bandeja e atalho global | Eventos de display, energia, atalho global e bandeja | — | Atalho ocupado → aviso e reconfiguração; hot-plug → recria barras |
| Main | Navegador padrão | Async | Abertura de URL externa | Apenas hosts permitidos, incluindo `dev.azure.com` | — | URL inválida é recusada; nenhuma URL vem de conteúdo remoto não validado |

As chamadas ao Azure DevOps usam o PAT como credencial básica e nunca são feitas a partir do renderer. A versão da API é fixada em `7.1` para isolar mudanças de contrato no Gateway. Descrição e critérios de aceite são conteúdo não confiável do Azure DevOps: o renderer não executa HTML ativo; a renderização segura, como texto ou sanitização com allowlist, é detalhada no LLD. O main valida a janela de origem dos comandos: os que alteram credenciais só são aceitos da Settings UI, e a Bar UI não tem getter nem setter do PAT.

## 8. Realização de NFRs

| NFR | Tática | Componente | Como verificar |
|---|---|---|---|
| NFR-1 | Janelas pré-criadas; alternância sem recriar janelas; snapshot por IPC sem rede | Window & Shortcut Manager, IPC Bridge | Log de latência p95 e teste manual com 2 monitores |
| NFR-2 | Um renderer leve por display, sem polling; painel expandido lazy; tick de 1 s apenas no texto do timer | Bar UI, Main | Medição de memória dos processos e Task Manager ao longo de 24 h |
| NFR-3 | Snapshot do cache entregue de forma síncrona no startup; atualização assíncrona | Local Store, Main | Marcadores de tempo no log de inicialização |
| NFR-4 | Cache local; timer no main; transição pendente persistida | Persistence, Azure DevOps Gateway | Teste com rede desligada e suíte de integração com API mockada |
| NFR-5 | PAT armazenado só no main, com entrada transitória no formulário; isolamento de contexto e sandbox ativos; CSP restritiva; conteúdo de work item não confiável, sem HTML ativo; URLs permitidas; comandos de credencial restritos à Settings UI; logs redigidos | Secret Store, IPC Bridge, Logger | Revisão de código, inspeção do renderer, teste de autorização por janela e varredura de logs em busca do PAT |
| NFR-6 | Sem telemetria; cache apenas de metadados; descrição e critérios apenas em memória | Gateway, Persistence | Inspeção do store e do tráfego de rede |
| NFR-7 | Relógio monotônico; checkpoint de 30 s; instância única; recuperação no último checkpoint | Focus & Timer Engine, Persistence | Teste de deriva de 24 h; encerramento abrupto seguido de recuperação |
| NFR-8 | Bounds em DIP; recriação em eventos de display; matriz de teste | Window & Shortcut Manager | Teste com monitores em 100% e 150% de DPI e hot-plug |
| NFR-9 | TypeScript strict; testes unitários do timer, mapeamento e store; contratos tipados | Todos | CI local com cobertura dos módulos críticos |
| NFR-10 | Sem backend; PAT e licença do Azure DevOps já existentes | Main Process | Inventário de infraestrutura: nenhum recurso próprio provisionado |

## 9. Deployment

- **Ambientes:** desenvolvimento local (`electron-vite` com organização/PAT de teste) e release interno (artefato NSIS). Não há staging, servidor de aplicação ou banco central.
- **Topologia:** uma estação Windows com o app e o Azure DevOps SaaS; nenhuma zona de rede própria. A única saída necessária é HTTPS 443 para `dev.azure.com`.
- **Escala:** 1 usuário na v1 e até cerca de 10 no time. O consumo é de 10 a 50 chamadas de API por usuário/dia, sem capacidade de backend a dimensionar.
- **Stateful:** `userData` do app (configuração, store e logs) e Windows Credential Manager. Nada é mantido em nuvem pelo AWA.
- **Build e distribuição:** `electron-builder` gera instalador NSIS x64 por usuário, sem privilégio de administrador, versionado em semver e distribuído por compartilhamento interno. Atualização é manual; não há auto-update.
- **Assinatura:** ausente na v1. O SmartScreen pode exibir alerta na instalação; isso é conhecido e aceito para uso interno.
- **Backup e DR:** não há backup central. O RPO do tempo é o último checkpoint (≤ 30 s); configuração e PAT são reentráveis. O RTO é uma reinstalação mais a configuração do PAT (cerca de 5 min). A perda do histórico local em caso de falha do disco é aceita.
- **Operabilidade:** logs locais rotativos registram marcos de startup, latência de IPC, status e duração de chamadas, deriva do timer e erros de store. Não há telemetria; o usuário anexa o log em uma issue interna quando necessário.

## 10. Decisões de arquitetura (ADRs)

| ADR | Título | Status | Aplicação neste HLD |
|---|---|---|---|
| [ADR-0001](../adr/0001-electron-react-como-runtime-desktop.md) | Electron + React + TypeScript como runtime desktop | Accepted | Containers da §4 |
| [ADR-0002](../adr/0002-uma-janela-de-barra-por-monitor.md) | Uma janela de barra por monitor | Accepted | Window & Shortcut Manager, §5.5 |
| [ADR-0003](../adr/0003-cliente-desktop-sem-backend.md) | Cliente desktop sem backend, chamando a REST API diretamente | Accepted | Contexto da §3 e interfaces da §7 |
| [ADR-0004](../adr/0004-main-process-como-dono-do-estado-e-timer.md) | Main process como dono único do estado e do timer | Accepted | §4.2, §6 |
| [ADR-0005](../adr/0005-store-local-em-json-atomico.md) | Store local em JSON versionado com escrita atômica | Accepted | Persistence, §6 |
| [ADR-0006](../adr/0006-pat-no-windows-credential-manager.md) | PAT somente no Windows Credential Manager e no main | Accepted | Secret Store, §6 e §8 |
| [ADR-0007](../adr/0007-transicao-de-estado-por-categoria.md) | Transição de estado por categoria, com escrita única e sem retry em background | Accepted | Gateway, §5.3 |
| [ADR-0008](../adr/0008-semantica-do-timer-de-foco.md) | Semântica do timer de foco | Accepted | Focus & Timer Engine, §5.3 e §5.4 |
| [ADR-0009](../adr/0009-empacotamento-e-distribuicao-interna.md) | Empacotamento e distribuição interna sem assinatura | Accepted | §9 |

## 11. Riscos

| Risco | Impacto | Probabilidade | Mitigação |
|---|---|---|---|
| A barra não aparece sobre jogos ou apps em tela cheia exclusiva, UAC e secure desktop | Médio | Alta | Limitação conhecida do Windows; documentar e testar; não prometer sobreposição nesses casos |
| Consumo de memória do Electron acima da meta com muitos monitores | Médio | Média | Um renderer leve por display, sem polling; medir 24 h e otimizar antes de ampliar o número de monitores suportados |
| Conflito do atalho global com outra ferramenta | Médio | Alta | Detectar falha de registro, avisar na barra e permitir reconfiguração em Settings |
| PAT expirado ou com escopo insuficiente | Alto | Média | Validar na conexão, documentar o escopo `vso.work_write` e manter banner persistente com link de renovação |
| Binding nativo para o Credential Manager indisponível na versão do Electron | Médio | Média | Preferir biblioteca com binários pré-compilados; validar no início da implementação e tratar como gate de release |
| Corrupção do store local | Médio | Baixa | Escrita atômica, `.bak`, validação de schema e recuperação sem apagar dados |
| Timer contar tempo indevido em suspensão, restauração ou crash | Alto | Média | Semântica explícita, eventos de energia, checkpoint e testes de deriva e recuperação |
| Tempo superestimado quando o app fica aberto sem trabalho real | Médio | Média | Exibir a task e o tempo corrente com clareza; a ausência de pausa por inatividade é requisito do brief; reavaliar se o uso real mostrar distorção |
| SmartScreen bloquear o instalador não assinado | Médio | Alta | Documentar o alerta para o time; avaliar assinatura em versão futura |
| Mudança ou depreciação da API 7.1 do Azure DevOps | Médio | Baixa | Versão fixada, testes de contrato e isolamento no Gateway |
| Posicionamento incorreto da barra com DPI misto ou hot-plug | Baixo | Média | Recalcular bounds em eventos de display e testar a matriz de DPI |
| Cache local conter título confidencial | Médio | Baixa | Sem descrições em disco; retenção local; logs sem títulos |
| XSS via HTML de descrição ou critérios de aceite vindos do Azure DevOps | Alto | Média | Tratar o conteúdo como não confiável, renderizar como texto ou sanitizar com allowlist, bloquear scripts/iframes, CSP restritiva e links externos por allowlist |
| Dependência do Chromium embutido no Electron em Windows 10 antigo | Baixo | Baixa | Piso Windows 10 21H2+ e versão estável do Electron no início da implementação |

## 12. Questões abertas

**Nenhuma questão bloqueante para o LLD.**

Decisões adiadas, sem impacto nos limites arquiteturais:

- Autostart com o Windows (fora da v1; se entrar, revisar a semântica de restauração do timer).
- Assinatura de código e atualização automática (fora da v1).
- Tela de histórico, relatórios ou exportação (fora da v1; o store já mantém as sessões).
- Suporte a múltiplas organizações/projetos (fora da v1).
- Valor definitivo do atalho global padrão; o LLD pode fixar um default e a v1 já permite reconfiguração.

## 13. Rastreabilidade

| Requisito | Componente(s) | Fluxo | NFR relacionado |
|---|---|---|---|
| FR-1 | Azure DevOps Gateway, Secret Store, Settings UI | 5.1, 5.2 | NFR-4, NFR-5 |
| FR-2 | Window & Shortcut Manager, Bar UI | 5.3, 5.5 | NFR-1, NFR-8 |
| FR-3 | Bar UI, Azure DevOps Gateway | 5.2 | NFR-4 |
| FR-4 | Focus & Timer Engine, Bar UI | 5.3, 5.4 | NFR-7 |
| FR-5 | Azure DevOps Gateway, Focus & Timer Engine | 5.3 | NFR-4 |
| FR-6 | Persistence, Secret Store | 5.1, 5.4 | NFR-5, NFR-7 |
| FR-7 | Azure DevOps Gateway, Persistence | 5.2 | NFR-4 |
| FR-8 | Azure DevOps Gateway, Bar UI | 5.2, 5.3 | NFR-4 |
| FR-9 | Focus & Timer Engine, Window & Shortcut Manager | 5.3 | NFR-7 |
| FR-10 | Window & Shortcut Manager, Settings UI | 5.1, 5.4, 5.5 | NFR-2, NFR-8 |

Os NFRs e suas formas de verificação estão mapeados na §8.
