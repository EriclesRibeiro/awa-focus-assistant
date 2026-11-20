# Test harness

Convenções dos testes do AWA:

- `helpers/` — fakes compartilhados; `FakeAwa` já cobre a API do preload.
- `contract/` — contratos de borda: canais IPC e API do preload.
- `security/` — superfície exposta, CSP e, quando existirem, papéis de IPC.
- `fixtures/` — dados sintéticos; nunca usar work item real.
- `performance/` — cenários de 10 mil sessões, entram com Persistence.
- `crash/` — falhas injetadas no store, entram com Persistence.

Regras: nenhum teste acessa rede real, nenhum usa PAT real e nenhum depende de relógio/timer sem injeção.
