# Marca — AWA V2

> **Status:** aprovada em 04/12/2026. Substitui a marca **03 / Uma de muitas** a partir da v0.2.0.
> A v0.1.0 publicada continua com a marca anterior, documentada em
> [`docs/design-v0.1.0/assets/brand`](../../../design-v0.1.0/assets/brand/README.md).

## A ideia

**Constelação.** Muitos pontos, um aceso.

A marca não desenha mais uma lista de tasks: desenha **atenção**. Os pontos apagados são o dia; o ponto
âmbar é a única coisa em foco. A deriva na diagonal dá movimento sem eixo e sem grade — nada de barras
paralelas ou offsets regulares.

O âmbar é o único acento quente e é sempre o **maior** ponto. Se em algum tamanho ele deixar de ser o
maior, a marca perdeu o argumento.

## Tamanho ótico

O desenho existe em duas densidades. Não é o mesmo arquivo em escalas diferentes: é o mesmo arranjo com
menos elementos.

| Faixa | Arquivo | Pontos |
| --- | --- | --- |
| 64 px e acima | `awa-logo-app-icon.svg` | seis |
| 48 px e abaixo | `awa-logo-app-icon-small.svg` | três |

O corte em 48 px existe porque, abaixo disso, os pontos menores caem para menos de um pixel e viram
sujeira cinza. A versão de três pontos mantém a leitura: um ponto grande, um médio, um pequeno, na mesma
diagonal.

## Arquivos canônicos

| Arquivo | Uso |
| --- | --- |
| `awa-logo-mark.svg` | Símbolo recortado no desenho, para fundo escuro. Sem fundo embutido. |
| `awa-logo-mark-light.svg` | Idem, para fundo claro (azul profundo no lugar do azul-gelo). |
| `awa-logo-app-icon.svg` | Ícone de app, tile 512, seis pontos. |
| `awa-logo-app-icon-small.svg` | Ícone de app, tile 512, três pontos. |
| `awa-logo-tray-icon.svg` | Bandeja do Windows, 24×24, sem fundo. Cinza médio nos pontos apagados: funciona em barra clara e escura. |
| `awa-logo-tray-icon-light.svg` | Variante opcional em tinta, para mais contraste quando a barra for clara. |
| `board.png` | Prancha de apresentação 2×. |
| `board.html` | Fonte editável da prancha. |

Os SVGs são a fonte de verdade. Não edite os `.ico` à mão — eles saem destes arquivos.

## Cores

| Token | Hex | Papel |
| --- | --- | --- |
| Page | `#0F141A` | Fundo principal |
| Surface | `#141B23` | Superfícies |
| Tile top | `#1B2430` | Início do gradiente do tile |
| Tile bottom | `#0B1016` | Fim do gradiente do tile |
| Focus | `#7CC7FF` | Pontos apagados sobre fundo escuro |
| Task | `#F2C36B` | O ponto aceso |
| Ink | `#F4F7FA` | Texto |
| Deep focus | `#2F5F7F` | Pontos apagados sobre fundo claro |

## Uso

- **Respiro:** os SVGs do símbolo saem recortados no limite do desenho. Ao compor, deixe ao menos o
  diâmetro do ponto âmbar de margem — o recorte existe para o símbolo ocupar o espaço que você der, não
  para ser encostado em texto ou borda.
- **Tamanho mínimo:** símbolo ≥ 24 px; ícone de app ≥ 16 px (32 px é o alvo); bandeja em 16/20/24.
- **Fundos:** símbolo escuro em `#0F141A` / `#141B23`; símbolo claro em `#F4F7FA` / branco.
- **Em Markdown:** como o símbolo não tem fundo, use `<picture>` para trocar a variante pelo tema — é o
  que o `README.md` faz com `prefers-color-scheme`. Sem isso, a variante errada fica com pouco contraste.
- **Bandeja:** sem fundo. A bandeja do Windows é um glifo, não um tile — usar o tile ali cria um
  retângulo escuro que não combina com os ícones do sistema.
- **Não:** adicionar glow, contorno ou sombra; igualar o tamanho dos pontos; mover o âmbar do fim da
  deriva; usar a versão de seis pontos abaixo de 48 px.

## Ícones do app

O `electron-builder.yml` consome `resources/app.ico`, `resources/tray.ico` e `resources/tray.png`.

A troca de marca só chega ao executável e ao instalador no próximo `pnpm package`. Até lá, o pacote em
`release/` continua com os ícones antigos — mudança de asset não reinicia um processo em teste.

### Regeneração

1. Renderize cada SVG no tamanho exato, com fundo transparente:
   - `16, 24, 32, 48` a partir de `awa-logo-app-icon-small.svg` e `awa-logo-tray-icon.svg`;
   - `64, 128, 256` a partir de `awa-logo-app-icon.svg`.
2. Empacote com [`build-ico.mjs`](../../../design-v0.1.0/assets/brand/build-ico.mjs):

   ```sh
   node build-ico.mjs --input <pasta-dos-pngs> --output <arquivo.ico>
   ```

3. Copie para `resources/app.ico` e `resources/tray.ico`, e regenere o pacote.

## Bandeja e tema

O `tray.ico` publicado usa **cinza médio** (`#9DAAB8`) nos pontos apagados. Branco puro sumiria na barra
clara e tinta sumiria na escura; o cinza é o único tom que sobrevive aos dois fundos, e o âmbar garante o
ponto de cor nos dois casos.

Se um dia a bandeja merecer mais contraste no tema claro, o `main` pode escolher entre
`awa-logo-tray-icon.svg` e `awa-logo-tray-icon-light.svg` a partir de `nativeTheme.shouldUseDarkColors`.
Não é necessário hoje.
