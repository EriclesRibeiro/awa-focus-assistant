# Checklist de segurança — AWA

Use junto com a skill `code-review` quando o diff tocar segredos, IPC, preload, renderer, CSP, autenticação, store ou packaging.

## PAT e credenciais

- [ ] O PAT existe apenas no main e no Windows Credential Manager.
- [ ] Não aparece em renderer, preload, store, log, URL, mensagem de erro, crash dump ou resposta de IPC.
- [ ] Get/set/delete só por comando de credencial da Settings; a Bar não tem getter/setter.
- [ ] O header `Authorization: Basic ...` nunca é logado; erros do Azure são redigidos.
- [ ] Testes de privacidade varrem store e logs por PAT, título, descrição, critério e header.

## IPC e preload

- [ ] Canais explícitos e tipados; sem `invoke` genérico.
- [ ] Validação de payload com Zod na borda.
- [ ] Autorização por papel: a Bar não chama comando de Settings; Settings não recebe evento exclusivo da Bar sem necessidade.
- [ ] `contextBridge` expõe só o necessário; sem `ipcRenderer`, `require`, `process`, `fs` ou `fetch`.
- [ ] Snapshot de `window.awa` confirma que não há getter/setter de PAT nem função coringa.
- [ ] Conteúdo de work item (título, descrição, critérios) é tratado como não confiável e renderizado como texto.

## Renderer e janelas

- [ ] `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`.
- [ ] CSP de produção: `default-src 'self'`, `connect-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`; sem `unsafe-eval`.
- [ ] Sem conteúdo remoto, `eval`, `new Function` ou HTML injetado.
- [ ] Navegação e `window.open` bloqueados ou validados.
- [ ] Partição/sessão separada para a UI quando aplicável.

## Azure e rede

- [ ] HTTPS; URL base validada; sem redirecionar para host arbitrário.
- [ ] Sem retry automático; 429/5xx tratados explicitamente.
- [ ] Timeout e limite de resposta.
- [ ] Payload validado antes de entrar no domínio.
- [ ] Nenhum título/descrição/critério em log ou telemetria.
- [ ] Testes unitários sem rede; fixtures no lugar de chamadas reais.

## Store e logging

- [ ] Escrita atômica (tmp + fsync + rename) e recuperação de corrupção.
- [ ] Sem segredo/PII no store; outbox não engole erro silenciosamente.
- [ ] Total de tempo derivado das sessões, não persistido.
- [ ] Logs estruturados, com redaction; sem payload bruto, token ou conteúdo de work item.
- [ ] Rotação/limite de log; nada em local inesperado.

## Packaging

- [ ] `@napi-rs/keyring` em `asarUnpack`; binário nativo presente no pacote.
- [ ] Ícones e recursos esperados; `out/renderer/bar.html` e `settings.html` presentes.
- [ ] Sem `.env`, source map com segredo, PAT ou arquivo de desenvolvimento no instalador.
- [ ] `pnpm secret:smoke` no app empacotado antes do release.

## Comandos úteis

```powershell
git diff -- <caminho>
git grep -n -E "Authorization|Basic [A-Za-z0-9+/=]+|PAT|token|password|secret" -- src
pnpm test:security
```
