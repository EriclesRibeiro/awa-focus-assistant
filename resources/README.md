# Resources

- `app.ico` — ícone do executável, instalador, desinstalador e atalhos. Marca **AWA 03 — Uma de muitas**: tile dark `#141B23`, trilha ativa `#7CC7FF`, ponto `#F2C36B` e trilhas inativas `#334251`. 7 frames (16–256 px), PNG dentro de ICO.
- `tray.ico` — variante full-bleed para a bandeja, com as trilhas inativas em `#6E7B88` para continuarem legíveis em 16 px. 7 frames (16–256 px).
- `tray.png` — fallback 512×512 do ícone de bandeja, usado pelo `ElectronTray` se o `.ico` não estiver disponível. Também é copiado para o pacote.

Fontes: `docs/design-v0.1.0/assets/brand/awa-logo-app-icon.svg` e `docs/design-v0.1.0/assets/brand/awa-logo-tray-icon.svg`. O `electron-builder.yml` copia os três arquivos para `resources/` no pacote.
