# Resources

- `app.ico` — ícone do executável, instalador, desinstalador e atalhos. Marca **Constelação**: tile escuro, seis pontos em azul-gelo e um ponto âmbar aceso. 7 frames (16–256 px), PNG dentro de ICO.
- `tray.ico` — glifo da bandeja, sem fundo: três pontos em deriva, o maior em âmbar, os apagados em cinza médio para funcionarem em barra clara e escura. 4 frames (16–48 px).
- `tray.png` — fallback 512×512 do ícone de bandeja, usado pelo `ElectronTray` se o `.ico` não estiver disponível. Também é copiado para o pacote.

Fontes: `docs/design-v0.2.0/assets/brand/awa-logo-app-icon.svg`,
`awa-logo-app-icon-small.svg` e `awa-logo-tray-icon.svg`. O `electron-builder.yml` copia os três arquivos
para `resources/` no pacote.

Os frames de 16, 24, 32 e 48 px do `app.ico` saem do desenho de três pontos; 64, 128 e 256 saem do de seis.
O `tray.ico` não tem frames acima de 48 px porque a bandeja do Windows não os usa.
