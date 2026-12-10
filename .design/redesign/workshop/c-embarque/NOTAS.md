# C · Embarque (PROPOSTA, nada aceito)

## Ideia

O inglês é a porta de embarque. O mundo da sinalização de aeroporto empresta só quatro coisas: o
**tipo** (sans humanista hiperlegível e uma condensada para os números grandes), a **paleta** (preto, branco
quente e um amarelo de sinalização), a **densidade** (linhas de 40px, listas de fatos compactas) e **um
gesto**. Navegação, tabelas, abas e campos continuam sendo os controles comuns da web. Não há flip-board,
fonte de LED nem "painel de voos".

## Gesto de assinatura: o amarelo diz "você está aqui"

`--wayfinding #FFD200` aparece só em quatro lugares: o item atual do trilho, a **placa** (cabeçalho de
página com a localização e o número principal em escala monumental, ex. "Alunos · 253"), a aba ativa da
ficha e a linha selecionada da tabela. Ele nunca indica status, nunca é botão, nunca entra em gráfico.
Status usa verde/âmbar/vermelho, sempre com ícone e palavra.

## Estrutura

- **Casca:** trilho preto de 84px com ícone e rótulo curto (Início, Buscar, Pedag., Comerc., Financ.,
  Agenda, Secret., Config.; Sistema e tema no pé). Não há barra superior: a placa ocupa esse lugar.
- **Placa:** migalhas de localização, título em Barlow Condensed 64px e, à direita, a única ação primária
  (preta). No Início a ação é "Próximo: parcelas em atraso", que abre Alunos já filtrado: é o "próximo
  destino" do gesto.
- **Início:** fileira de quatro números monumentais (parcelas em atraso, recebido no mês, alunos ativos,
  conversão). Abaixo, Pendências como tabela densa (destino, área, quantidade, mais antigo com limiar
  14/60 dias), ao lado de Recebimentos (linha SVG com crosshair e tooltip; dezembro marcado como parcial),
  faixa etária (barra empilhada em rampa de tinta) e funil de conversão.
- **Alunos:** busca e filtros em chips na mesma linha (Situação, Pendência, Turma, Mais filtros, todos
  com popover funcional que filtra de verdade e mostra contagens). Tabela sem moldura com linhas de 40px e
  colunas ordenáveis. Hover em tom, seleção em amarelo, ↑/↓ navega e Enter abre a ficha. No estado "ok"
  a tabela não mostra ícone; só atenção e crítico aparecem, para o olho ir direto ao problema.
- **Ficha:** a placa traz as iniciais, o nome monumental, o selo de situação e a turma. Abas logo abaixo.
  Duas colunas: à esquerda os fatos em lista densa (saúde do vínculo, matrícula, contato), à direita
  pendências, histórico e anotações (com estado vazio).
- **Fundamentos:** paleta por papel com contraste medido ao vivo no navegador a partir de `tokens.css`,
  regras de uso, escala tipográfica, espaço, raio, elevação, movimento, status, dados e os componentes
  base desenhados em cada estado.

## Tradeoffs e riscos

- **Amarelo em toda tela.** A placa tem cerca de 125px de altura e cobre a largura toda em todas as páginas.
  Isso orienta, mas pesa, sobretudo no escuro, onde ela é a maior área clara da tela. Se cansar, dá para
  reduzir a placa a uma faixa de 56px nas páginas de trabalho e manter o tamanho monumental só no Início
  e na ficha.
- **Disciplina é o produto.** O gesto só funciona enquanto ninguém usar o amarelo para "destaque". Por isso
  a regra precisa entrar no lint de design (`no-raw-colors` e uso de `--wayfinding` restrito a uma lista
  fechada de componentes).
- **Seleção e status na mesma linha.** Vermelho sobre amarelo não passa (1,75:1 no escuro e 4,45:1 no
  claro). Na linha selecionada, texto e ícones de status passam para tinta preta. Perde-se a cor, mas
  ícone e palavra continuam lá.
- _(Substituído na Revisão 1: a fonte de texto agora é Source Sans 3.)_ **Atkinson Hyperlegible Next** tem o zero cortado e formas largas. Isso é ótimo para códigos de turma
  (`TC1-SEG/QUA-14:00`) e valores, mas a tela fica com cara mais "funcional" que "elegante". Barlow
  Condensed carrega a personalidade e não pode vazar para rótulos.
- **Densidade.** Em 1024px a tabela de Alunos cabe exatamente (900/900px): some o avatar, o docente
  ganha reticências e os paddings diminuem. Uma coluna nova a mais pede rolagem horizontal ou um painel.
- **O trilho só com ícone e rótulo curto** obriga a abreviar ("Pedag.", "Financ."). Com mais áreas, as
  subpáginas precisam de um segundo nível (submenu ou abas na placa), que ainda não foi desenhado aqui.

## Tokens e componentes em packages/ui

**Só tokens (mapeamento direto):** `--background`, `--foreground`, `--card`, `--popover`, `--muted`,
`--muted-foreground`, `--primary*` (preto no claro, tinta clara no escuro), `--secondary*`, `--accent*`,
`--border*`, `--input`, `--ring`, `--success/warning/destructive/info` e os `-muted`, `--navigation*`,
`--chart-*`, `--lz-font-*`, `--lz-text-*`, `--lz-radius-*`, `--lz-shadow-*` (sm vira `none`) e
`--lz-duration-*`.
**Tokens novos:** `--wayfinding`, `--wayfinding-hover`, `--wayfinding-foreground`, `--wayfinding-muted`,
`--navigation-hover`, `--navigation-active-foreground`, `--chart-grid`, `--chart-forecast`,
`--lz-text-monument`, `--lz-row-height`, `--lz-rail-width`, `--ring-offset`, `--selection-bg/fg`.
**Saem:** `--table-heading` como superfície separada (o cabeçalho da tabela vira texto secundário sobre
o fundo), `--navigation-marker` (o dourado) e os tons bege.
**Mudam em componentes:**

- `DetailHeader` e o título de listagem viram `PageSign` (a placa: migalhas, título monumental,
  meta, slot de ação primária).
- O `Sidebar` vira trilho compacto com o item atual em `--wayfinding`.
- `RecordTabs` com aba ativa preenchida.
- `DataTable`: sem moldura, linha de 40px, `aria-selected` pintado com `--wayfinding`, status do
  selecionado em tinta, ícone "ok" oculto.
- Os filtros viram `FilterChip` com popover.
- `Badge` ganha variantes de status com ícone obrigatório.
- Todas as bordas de cartão somem (degrau de tom).

## Contraste medido (WCAG 2.x)

| Par                                            | Claro                                                                                                      | Escuro                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Tinta / fundo                                  | 17,75 (`#0C0C0C`/`#F4F4F1`)                                                                                | 17,09 (`#F2F2EE`/`#0F0F0E`)                    |
| Tinta / superfície                             | 19,56                                                                                                      | 15,52                                          |
| Secundária / superfície                        | 6,74 (`#5C5C55`)                                                                                           | 7,12 (`#A6A6A0`)                               |
| Secundária / afundada                          | 5,58                                                                                                       | 6,36                                           |
| Primária (texto no botão)                      | 19,56                                                                                                      | 17,43                                          |
| **Tinta preta / amarelo `#FFD200`**            | **13,48**                                                                                                  | **13,48**                                      |
| **Amarelo como texto / fundo claro**           | **1,32: reprovado.** O amarelo nunca é texto nem ícone sobre o fundo claro, só superfície com tinta preta. | 13,22 (passa, mas a regra vale nos dois temas) |
| Trilho: rótulo atual / inativo                 | 17,75 / 7,71                                                                                               | 15,68 / 6,93                                   |
| Contorno de campo (UI ≥3)                      | 3,48 (`#8A8A82`/branco)                                                                                    | 4,03                                           |
| Sucesso / atenção / crítico / info no `-muted` | 5,26 / 5,20 / 5,43 / 5,42                                                                                  | 6,96 / 7,81 / 6,16 / 7,18                      |
| Crítico sobre amarelo (linha selecionada)      | 4,45, por isso vira tinta                                                                                  | 1,75, por isso vira tinta                      |

Fontes (após a Revisão 1): Source Sans 3 400–700 e Barlow Condensed 500–700. A Atkinson Hyperlegible Next foi descartada.

## Revisão 1 (PROPOSTA)

- **Barra de protótipo:** a barra fina separada (Direções · nome · "proposta, nada aceito" · Tela ·
  Tema) já era a da C e virou referência para A e B. Sem mudança aqui.
- **Fonte:** a Atkinson Hyperlegible Next desenha o zero com barra como forma padrão. Testei no
  browser `"zero" 0`, `"zero" 1`, `ss01`–`ss05` e `cv01`–`cv03`, e nenhum recurso troca o desenho na
  versão do Google Fonts. Por isso troquei a fonte de UI e dados por **Source Sans 3** (humanista,
  algarismos tabulares, zero sem barra). Como o olho dela é menor, o `body` usa `font-size-adjust: 0.52`
  (≈ +7% de altura-x, mantendo os passos em px). Barlow Condensed fica de fora do ajuste e segue só na
  placa e nos números grandes. Tokens e Fundamentos foram atualizados.
- **Placa:** a altura caiu de ~125px para ~97px (Início 97, Ficha 99, Fundamentos ~100). O título
  monumental foi para 56px (`--lz-text-monument: 3.5rem`). Na ficha, a linha de metadados sobe para o
  lado do nome, e o score de Saúde do vínculo caiu de 64px para 48px, para que o monumental continue
  sendo o maior elemento da tela. A fileira de números do Início fica em 48px.
- **Séries de dados** (`--chart-1..3`, ordem fixa), aplicadas em Recebimentos (recebido = série 1,
  previsto tracejado neutro), Faixa etária e Conversão:

  | Série        | Claro   | Escuro  |
  | ------------ | ------- | ------- |
  | 1 · petróleo | #00959C | #22B3B8 |
  | 2 · violeta  | #6B4FC8 | #9580F0 |
  | 3 · amora    | #A52A6A | #CF4E92 |

  Validador dataviz:
  - **Claro (sobre #FFFFFF e #F4F4F1):** passa em todos os testes. O pior par para daltonismo, entre
    todos os pares, é amora↔petróleo, com ΔE 10,7 (deutan); em visão normal, o pior é amora↔violeta,
    com ΔE 18,7.
  - **Escuro (sobre #1A1A19):** passa em todos os testes. Há um aviso no par não adjacente
    amora↔petróleo, com ΔE 7,8 (deutan), o que é legal com rótulo direto, e todos os usos têm rótulo e
    vão de 2px.
  - **Distância das outras cores:** as matizes ficam longe do amarelo de localização (#FFD200, ~90°),
    do âmbar (#8A5A00), do vermelho (#B4262C) e do verde (#17703F). O violeta é a mais próxima do azul
    informativo (#1F5FAE), mas a diferença de matiz e de luminosidade é clara, e o azul aparece só
    como texto de selo, nunca em gráfico.

- **Linha selecionada (amarelo cheio):** medi no browser todo texto e ícone dentro da linha (nome,
  selos, código da turma, ícones de status, valores, ação de mensagem). Tudo usa tinta #0C0C0C sobre
  #FFD200, com mínimo de **13,48:1** nos dois temas. As cores de status saem da linha selecionada e
  ícone + palavra seguem.
- **1024px:** a tabela de Alunos com linha selecionada cabe sem rolagem horizontal (1024/1024), e
  `alunos-claro-1024.png` foi recapturado.
