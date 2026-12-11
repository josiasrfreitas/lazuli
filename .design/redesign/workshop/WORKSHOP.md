# Workshop de redesign do admin: três direções

> **PROPOSTA. Nada aqui foi aceito.** Protótipos estáticos e descartáveis para o dono escolher ou
> combinar a direção do admin. Os screenshots provam que os protótipos funcionam, não que o design
> foi aprovado. A escolha precisa ser registrada antes de virar decisão (ver `docs/frontend/README.md`).

Como abrir: `index.html` (hub, compara as três lado a lado por tela e tema) ou direto
`<direcao>/index.html?tela=inicio|alunos|ficha|fundamentos&tema=claro|escuro`. Funciona aberto do
arquivo; para servir: `python3 -m http.server 4173 --directory .design/redesign/workshop`.
Dados fictícios em `dados.js`, compartilhados pelas três.

## Comparação

|                  | A · Pedra                                  | B · Estágios                                      | C · Embarque                                                  |
| ---------------- | ------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------- |
| Casca            | Trilho ultramar 232px, agrupado por área   | Barra superior com áreas + subpáginas, sem trilho | Trilho preto 84px + cabeçalho-placa amarelo                   |
| Gesto            | Dourado = "pede atenção agora"             | Lombada de cor do estágio em todo aluno/turma     | Amarelo = "você está aqui"                                    |
| Tipo             | Newsreader + Hanken Grotesk                | Bricolage Grotesque + Figtree                     | Source Sans 3 + Barlow Condensed (Atkinson saiu na Revisão 1) |
| Densidade        | Média (linhas ~52px)                       | Média, página larga                               | Alta (linhas 40px)                                            |
| Início           | Pendências dominam à esquerda              | Estante de estágios no topo                       | Fileira de números monumentais + tabela de pendências         |
| Alunos           | Tabela sem moldura, ação em lote           | Mestre-detalhe com painel lateral                 | Tabela densa, filtros em chips, seleção amarela               |
| Ficha            | Faixa de resumo + cartões                  | Coluna de identidade fixa                         | Fatos em lista densa + histórico                              |
| Custo de domínio | Precisa definir o que pede atenção "agora" | Precisa de família de estágio na turma            | Nenhum novo                                                   |
| Maior risco      | Dourado vira ruído com os volumes atuais   | Seis cores categóricas brigam com status          | Cansaço visual e faixa amarela enorme no escuro               |

## Leitura transversal (minha, não do dono)

- **A** é a mais segura e a mais "Linear/Attio": mantém a marca, troca a monocromia por degrau de tom
  e fica imediatamente reconhecível. O gesto só funciona com uma regra de produto: hoje 8 de 10
  pendências do Início e 9 de 18 alunos da página acendem o dourado. Sem triagem (o que é "agora"
  e o que é rotina), o dourado vira o novo bege.
- **B** é a mais própria do Lazuli: nenhum outro sistema escolar pensa por lombada, e o mestre-detalhe
  resolve a queixa de interação melhor que as outras. O custo é real e está fora do visual: a turma
  não tem família de estágio no domínio, e inferir pelo prefixo do código é frágil.
- **C** é a mais legível e a mais densa, boa para quem opera o dia todo. O cabeçalho amarelo continua forte
  no tema escuro, mesmo mais baixo depois da Revisão 1. Vale como
  fonte de peças (chips de filtro, tabela de pendências com "mais antigo") mesmo que não seja a direção.
- **Combinações plausíveis:** casca e superfícies de A + lombada de B só no código da turma (sem a
  estante) + tabela de pendências com coluna "mais antigo" de C. Isso não foi prototipado.

## Revisão 1 (o que mudou)

Lote único pedido pelo dono depois da primeira leitura dos screenshots. Detalhes e medições na seção
"Revisão 1" de cada direção, abaixo.

- **Todas:** barra fina de protótipo, separada da casca do produto (voltar para Direções · nome ·
  "proposta, nada aceito" · Tela · Tema), igual nas três. Na A o seletor saiu de dentro do topo do
  produto; na B o seletor flutuante e o parâmetro `dock=0` sumiram. Hub aceita `?tema=claro|escuro`
  e tem captura em `screenshots/hub.png`.
- **Dados sem monocromia:** A e C ganharam `--chart-1..3` com três matizes validados pela skill
  dataviz nos dois temas, longe da cor de assinatura e dos status, aplicados em recebimentos, faixa
  etária e conversão e documentados em Fundamentos. A: ultramar #2F4FD0 / turquesa #15A09A /
  orquídea #CC5FDD (escuro #7088FF / #1E9A90 / #D064C8). C: petróleo #00959C / violeta #6B4FC8 /
  amora #A52A6A (escuro #22B3B8 / #9580F0 / #CF4E92). No escuro, um par fica em ΔE 7,7–7,8 para
  daltonismo, aceito porque toda série tem rótulo direto. A B manteve os estágios como paleta de
  dados; funil e faixa etária seguem em tinta, porque um 7º matiz colidiria com o verde de sucesso
  (justificativa nas notas da B).
- **A:** o dourado ganhou corpo: veio de 3px dentro da linha e número em tinta dourada nas
  pendências que pedem atenção; o mesmo veio na linha do aluno com pendência. Saúde do vínculo sem
  as quatro caixas cinza. Efeito colateral: com os volumes atuais o veio acende em 8 de 10
  pendências, e o risco de ruído ficou mais visível.
- **B:** iniciais unificadas (derivadas em `dados.js`, "HM" na tabela e na ficha). Lombada da tabela
  virou bloco de 8×20px sem mudar a altura da linha; chips e popover usam 6×14px.
- **C:** a Atkinson Hyperlegible Next não tem variante de zero sem barra (testados `zero`,
  `ss01`–`ss05`, `cv01`–`cv03`), então a UI e os dados passaram para Source Sans 3. Placa amarela
  de ~125px para ~97–100px, com o título monumental em 56px e ainda o maior elemento. Linha
  selecionada amarela: menor contraste medido 13,48:1 em texto e ícones, nos dois temas.

## O que vale para qualquer direção

- Tokens: os três `tokens.css` usam os nomes de papel atuais (`--background`, `--card`, `--primary`,
  `--muted`...), então a migração é um mapeamento em `packages/ui/src/styles/tokens/color.css`. Os
  tokens novos de cada direção estão listados nas seções abaixo.
- Tipografia: as três abandonam Cambria em tudo e passam a usar webfont; `typography.css` troca as
  famílias e a regra "sem webfont" registrada nos comentários atuais precisa ser revogada formalmente.
- Bordas: as três trocam a borda de 1px em toda caixa por degrau de tom; tabelas e campos mantêm linha.
  Isso muda os primitivos (`Card`, `DataTable`, cabeçalho de tabela), não só tokens.
- Limitações comuns dos protótipos: só a ficha da aluna em destaque tem dados completos; a página
  de Alunos mostra 18 linhas com o rótulo "1–25 de 253"; telas fora do recorte mostram aviso.

---

## A · Pedra — PROPOSTA

> Nada aqui foi aceito. É uma das três direções do workshop; serve para o dono escolher ou combinar.

### Ideia

O mundo é a própria pedra que dá nome ao produto: ultramar profundo, calcita branca e pirita dourada.
Ele entra só por quatro coisas: paleta, tipo, densidade e um gesto de assinatura. Navegação e
controles seguem o padrão da web (trilho lateral, abas, tabela, popover).

### Estrutura

- **Casca:** trilho lateral ultramar de 232px, agrupado por área (Pedagógico, Comercial, Financeiro,
  Secretaria, Sistema), com a busca no topo e o usuário no pé. O conteúdo fica sobre a calcita fria (#F2F3F6).
- **Início:** a coluna de Pendências domina à esquerda (7/12), com filtro por área. À direita ficam
  Recebimentos e previsão (linha SVG com mira e tooltip), Faixa etária (barra empilhada ordinal) e
  Conversão de leads (funil em barras). Clicar numa pendência abre Alunos já filtrado por ela.
- **Alunos:** a tabela fica numa superfície branca sem moldura. Os filtros (Situação, Pendência,
  Turma, Mais filtros) abrem popovers que filtram de verdade e viram chips removíveis. A seleção por
  checkbox abre uma barra de ações em lote. Clicar na linha abre a ficha; pelo teclado, Enter abre,
  Espaço seleciona e as setas navegam.
- **Ficha:** uma faixa de resumo traz identidade, a ação primária Agenda, seis fatos (estágio, turma,
  docente, score, frequência e financeiro) e as abas. Os cartões não têm borda. Visão geral mostra
  Matrícula, Saúde do vínculo, Anotações (estado vazio que ensina) e Pendências.
- **Fundamentos:** paleta por papel com contraste medido em tempo real a partir de `tokens.css`,
  claro e escuro lado a lado. Também traz tipo, espaço, raio, elevação, movimento, status/dados, os
  componentes em estados forçados e as regras.

### Gesto de assinatura: o veio dourado

**O dourado significa "pede atenção agora" e nada mais.** Ele aparece como ponto/contagem no trilho
ao lado do item com pendência, como ponto em cada pendência ativa do Início, como ponto e linha de
texto no aluno com pendência e como item na ficha. Ele nunca aparece em botão, logo ou decoração.
Uma tela sem dourado significa dia limpo.

Consequência de sistema: **não existe um amarelo de aviso separado.** Aqui, aviso e pendência são a
mesma coisa (`--warning` aponta para `--attention-foreground`). Verde e vermelho ficam por cima e
sempre acompanham texto.

### Tradeoffs e risco honesto

- **Diluição do dourado:** o sinal só funciona enquanto for raro. Hoje 8 de 10 pendências da home
  e 9 de 18 alunos da página têm ponto dourado, então ele fica perto de virar ruído. Para dar
  certo, o produto precisa de uma regra de negócio para o que é "agora" (por exemplo, prazo vencido
  ou mais de 14 dias) e de outra para o que é "rotina". Sem isso, a assinatura se dissolve.
- **Mais familiar das três:** a estrutura (trilho + superfícies) é a mais próxima de Linear, Attio e
  Stripe, então a curva de adoção é a menor. Em compensação, é a direção menos distinguível em
  miniatura: a identidade depende do ultramar e da serifa nos títulos.
- **Serifa só em título e número:** Newsreader dá a cara premium sem custo de legibilidade, mas
  exige disciplina. Se ela escapar para rótulos, voltamos à "Cambria em tudo".
- **Dourado como marca gráfica, não como texto:** #B08214 dá 3,47:1 sobre branco e passa só para
  marca de UI. Texto dourado usa #7A5A10 (6,37:1). Usar o tom errado reprova o AA.
- **1024px:** cabe sem rolagem horizontal da página. O trilho cai para 208px, a tabela esconde avatar,
  selo e barra de score, e o docente quebra linha. Abaixo de 1024 o trilho teria de recolher, e isso
  não foi desenhado.

### Tokens (`a-pedra/tokens.css`)

Os nomes de papel são os do repo, então a migração é um mapeamento de valores.

| Papel                          | Claro             | Escuro                  |
| ------------------------------ | ----------------- | ----------------------- |
| `--background`                 | #F2F3F6           | #0B1026                 |
| `--card`                       | #FFFFFF           | #131A3A                 |
| `--popover` (elevada)          | #FFFFFF + sombra  | #1B2450 + sombra        |
| `--muted` / `--surface-sunken` | #E8EAF0           | #0E1431                 |
| `--foreground`                 | #14182B           | #E9ECF8                 |
| `--muted-foreground`           | #5A6178           | #A3ABCB                 |
| `--primary`                    | #2740A8           | #8FA4FF (texto #0B1026) |
| `--accent` (seleção)           | #E9EDFB / #1F3590 | #1E2B66 / #C7D0F8       |
| `--navigation` (trilho)        | #1B2A6B           | #101A4E                 |
| `--attention` (marca)          | #B08214           | #E2B84C                 |
| `--attention-foreground`       | #7A5A10           | #E9C46A                 |
| `--success` / `--destructive`  | #1F7A4D / #B3261E | #6FCF9E / #F28B82       |
| `--input`                      | #868CA3           | #6B76A8                 |

**Tokens novos:** `--attention`, `--attention-foreground`, `--attention-muted`, `--surface-sunken`,
`--secondary-hover`, `--row-hover`, `--row-selected`, `--navigation-group`, `--navigation-hover`,
`--navigation-attention`, `--chart-received`, `--chart-forecast`, `--chart-grid`,
`--chart-ordinal-1..3`, `--selection`, `--lz-rail-width` e `--lz-tracking-display`.

**Tokens que mudam de sentido:** `--table-heading` deixa de ser faixa colorida (passa a ser igual à
superfície), `--warning` passa a ser o dourado e `--border` serve só para divisória de tabela, não
para moldura de caixa.

**Tipo:** `--lz-font-body` passa a Hanken Grotesk e `--lz-font-display` passa a Newsreader, as duas
como webfont. A escala vai de 12 a 48. O raio sobe de 2–6px para 6/8/12/16px.

#### Contraste medido (página Fundamentos, WCAG 2.x)

| Par                            | Claro     | Escuro |
| ------------------------------ | --------- | ------ |
| tinta / fundo                  | 15,83     | 15,96  |
| secundária / superfície        | 6,15      | 7,48   |
| secundária / afundada          | 5,11      | 7,95   |
| primário / texto do primário   | 8,80      | 7,99   |
| seleção / texto                | 9,12      | 8,67   |
| dourado marca / superfície     | 3,47 (UI) | 9,05   |
| dourado texto / superfície     | 6,37      | 10,16  |
| trilho / rótulo inativo        | 7,53      | 9,35   |
| trilho / dourado               | 6,69      | 8,75   |
| contorno de campo / superfície | 3,34      | 3,87   |

A faixa etária usa uma rampa ordinal de um só matiz ultramar, validada com o `validate_palette.js`
da skill dataviz (`--ordinal`): passa nos dois temas. Uma paleta categórica de 3 matizes reprovou no
teste de daltonismo, e a faixa etária é ordenada, então a rampa é a forma correta.

### O que muda em `packages/ui`

- **Só tokens:** cores, famílias, raio e sombras. A maior parte da casca e das superfícies muda
  por mapeamento.
- **Componentes:**
  - `DataTable`: remove a moldura e a faixa de cabeçalho, divisória mais leve, linha de 52px, coluna
    opcional de "veio" (ponto de pendência) e barra de seleção em lote.
  - Navegação lateral: grupos rotulados e contagem dourada por item.
  - `DetailHeader` + `RecordTabs`: vira a faixa de resumo com fatos e abas embutidas.
  - Cartão: perde a borda.
  - Novo primitivo `AttentionDot` (o único lugar que pode pintar dourado).
  - Botão de filtro com contador e popover de checkboxes.
  - Estado vazio com ícone, título, frase e ação.
- **Lint de design system:** vale uma regra que proíbe `--attention` fora do `AttentionDot` e do
  texto de pendência, para o gesto não virar decoração.

### Revisão 1 (PROPOSTA)

- **Barra do protótipo padronizada:** a barra fina das três direções (Direções · Protótipo A · Pedra ·
  proposta, nada aceito · Tela · Tema) fica acima da casca. O seletor de tela saiu do topo do produto;
  o topo voltou a ter só trilha, data e alternância de tema. A casca desconta os 40px da barra, e o
  trilho foi apertado para o usuário no pé caber em 900px.
- **Dados com cor própria:** a rampa de três azuis foi trocada por três matizes, em ordem fixa:
  ultramar, turquesa e orquídea (`--chart-1..3`). Recebido usa a série 1 (linha sólida) e previsto a
  série 2 (tracejada). Faixa etária e o funil de conversão usam 1, 2 e 3. Os tokens
  `--chart-ordinal-*` foram removidos. A página Fundamentos documenta a paleta na tabela de cores e
  em Status e dados, e ganhou uma regra para ela.

  | Série        | Claro (sobre #FFFFFF) | Escuro (sobre #131A3A) |
  | ------------ | --------------------- | ---------------------- |
  | 1 · ultramar | #2F4FD0               | #7088FF                |
  | 2 · turquesa | #15A09A               | #1E9A90                |
  | 3 · orquídea | #CC5FDD               | #D064C8                |

  Validador dataviz, comparando todos os pares:
  - **Claro:** passa tudo. Pior par para daltonismo ΔE 9,4 (orquídea × turquesa, deuteranopia). Visão normal ≥ 25,5. Contraste ≥ 3:1.
  - **Escuro:** passa, com aviso na faixa piso. Pior par para daltonismo ΔE 7,7 (orquídea × turquesa); por isso as séries sempre levam rótulo direto e vão de 2px. Visão normal ≥ 17,4. Contraste ≥ 3:1.
  - **Contra dourado e status:** cada série fica a ΔE ≥ 15 do dourado, do verde e do vermelho em visão normal, nos dois temas.
  - **Exceção:** turquesa × vermelho de status no escuro dá só 4,7 para daltônicos. É aceitável porque o status sempre vem com texto ou ícone.

- **Dourado com corpo:** toda linha que pede atenção ganha um veio dourado de 3px na borda esquerda, da altura da linha (pseudo-elemento ou sombra interna, nunca borda de cartão). Vale para a lista de Pendências, a linha do aluno na tabela e o item de pendência na ficha. Na lista de Pendências, o número dessas linhas fica em tinta dourada (#7A5A10 claro / #E9C46A escuro, AA). As de rotina ficam em tinta neutra. Os pontos de 4px dessas linhas saíram. O contador do trilho continua igual.
- **Saúde do vínculo:** as quatro caixas cinza viraram quatro colunas separadas só por espaço.
- **Limitação:** o risco de ruído do dourado continua. Com os dados atuais, 8 de 10 pendências e 9 de 18 alunos acendem o veio, e agora o veio pesa mais.

---

## B · Estágios — PROPOSTA (nada foi aceito)

### Ideia

A escola já pensa por estágio: cada livro da coleção tem a cor da sua capa. A direção usa essa
cor como identidade de aluno e turma, e deixa todo o resto em papel, tinta e um único
verde-petróleo para link e seleção. O mundo entra só por tipo (Bricolage Grotesque + Figtree),
paleta, densidade e um gesto.

### Estrutura

- **Casca:** barra superior com as áreas como abas (com contagem de pendências por área) e uma
  segunda linha com as subpáginas da área. Sem trilho lateral; a página usa a largura toda.
- **Início:** abre com a estante (alunos por estágio, lombadas com largura proporcional, clique
  filtra Alunos pelo estágio) e a faixa etária em barra neutra. Abaixo, Pendências (filtro
  segmentado por área, clique leva à lista filtrada) ao lado de Recebimentos (linha SVG com
  crosshair e tooltip; dezembro marcado "em curso") e Conversão (funil).
- **Alunos:** mestre-detalhe. Clicar na linha (ou Enter, ↑/↓) abre um painel ancorado à direita
  com o resumo e "Abrir ficha"; Esc fecha. Filtros Situação/Pendência/Turma são popovers que
  filtram de verdade, viram chips removíveis e têm estado vazio com "Limpar filtros".
- **Ficha:** coluna de identidade fixa à esquerda (iniciais, nome, Ativo, lombada da turma,
  contato, ação primária Agenda); abas à direita trocam o conteúdo (Visão geral, Cadastro,
  Pedagógico, Financeiro).
- **Fundamentos:** regras de uso, paleta por papel com contraste medido no navegador (claro e
  escuro lado a lado), escala tipográfica, espaço, raio, elevação, movimento, dados e componentes
  base nos seus estados.

### Gesto de assinatura: lombada do estágio

Um bloco de cor chapada (6px na tabela, maior no painel e na ficha), sempre colado ao código
da turma ou ao nome do estágio. A cor nunca aparece sozinha. "Sem turma" é uma lombada vazia
tracejada. Na home, a estante é o único lugar em que a lombada vira dado (largura = alunos).

### Cores de estágio (validador dataviz, pares adjacentes)

| Estágio             | Claro   | Escuro  |
| ------------------- | ------- | ------- |
| Kids (TC)           | #D9621C | #E87A3A |
| Teens (T/S)         | #C2307A | #E05E9E |
| Adultos (E/REG)     | #3553C9 | #6B83FF |
| Connect (CN)        | #00879D | #14A9BD |
| Transitions (TR)    | #6F7D12 | #98A52C |
| Personalizado (PPT) | #45453F | #BDBDB4 |

- Claro, sobre #FFFFFF: os 5 cromáticos passam todas as checagens. O pior par CVD é
  Adultos↔Teens, com ΔE 13,3 (protan), e o pior piso de visão normal é Transitions↔Connect, com
  ΔE 16,9.
- Escuro, sobre #1E1E1B: os 5 também passam todas. O pior par CVD é Connect↔Adultos, com ΔE 13,7
  (deutan), e o pior piso normal é Teens↔Kids, com ΔE 15,9.
- Grafite (Personalizado) **reprova croma e faixa de luminosidade de propósito**: é o slot
  neutro de uma trilha que não pertence à coleção. A separação e o contraste dele passam.
- Em todos os pares (`--pairs all`), Transitions↔Kids colapsa em protanopia (ΔE 0,6). A
  legibilidade vem do código escrito ao lado (obrigatório) e da ordem fixa na estante. Se
  houver gráfico de dispersão por estágio, ele precisa de facetas.
- Contraste da marca sobre a superfície: claro de 3,7 a 9,7:1, escuro de 5,0 a 8,8:1. Texto
  sobre a lombada só aparece em tamanho grande (contagem em 28px negrito). No claro é branco
  (pior caso Kids, 3,7:1, válido só para texto grande); no escuro, tinta #141412 (≥ 5,5:1).
- Link e seleção (#0F6B5C) contra Connect: 1,5:1 de luminância, mas a matiz é bem diferente
  (verde contra ciano). O link nunca vira bloco chapado; o Connect só aparece como bloco.

### Contraste medido (WCAG 2.x, renderizado na tela Fundamentos)

| Par                                          | Claro     | Escuro    |
| -------------------------------------------- | --------- | --------- |
| Tinta sobre papel                            | 16,6:1    | 15,6:1    |
| Texto secundário sobre papel                 | 5,8:1     | 7,4:1     |
| Texto secundário sobre a superfície afundada | 5,3:1     | 6,1:1     |
| Link/seleção sobre a superfície              | 6,4:1     | 9,2:1     |
| Contorno de campo                            | 3,5:1     | 3,8:1     |
| Anel de foco                                 | 6,1:1     | 10,2:1    |
| Estados sobre o próprio fundo suave          | 5,6–6,2:1 | 7,0–7,8:1 |

### Tradeoffs e risco honesto

- **A cor carrega o produto inteiro.** Seis matizes fortes numa tabela de 25 linhas fazem
  barulho. A lombada fina (6px) segura isso, mas a home fica colorida. Quem achar "infantil"
  vai achar aqui.
- **Mapear estágio para família é um dado novo.** Hoje a turma não tem família de estágio
  explícita. Inferir pelo prefixo do código (TC, T, S, E, REG, CN, TR, PPT) é frágil, então
  isso precisa de um campo no domínio. **Esse é o maior custo real desta direção.**
- **Sem trilho lateral, a navegação cabe em cerca de 6 áreas.** Com mais áreas ou subpáginas, a
  segunda linha precisa de overflow ("Mais"). Em 1024px a busca vira só o ícone.
- **No mestre-detalhe a 1024px**, com o painel aberto, a tabela esconde Docente, Frequência e a
  coluna de mensagem; Financeiro fica atrás de rolagem horizontal. O painel repete esses dados.
- Cores de estado (verde, âmbar, vermelho) convivem com seis matizes de estágio. A regra "estado
  sempre com ícone e rótulo" é obrigatória, não opcional.
- O botão primário em tinta é discreto. A hierarquia depende de existir só um por tela.

### O que muda em tokens (packages/ui/src/styles/tokens)

- `color.css`: os mesmos papéis (`--background`, `--card`, `--muted`, `--primary`,
  `--interactive`, `--ring`, status...) recebem valores novos. `--primary` passa a ser tinta e
  inverte no escuro. `--accent` passa a ser o fundo de seleção. Novos papéis: `--stage-*` (6),
  `--stage-foreground`, `--stage-empty`, `--chart-1/2`, `--chart-grid`, `--chart-ramp-*`,
  `--chart-age-*` e `--text-selection`. Saem os papéis por tipo de aula (`--lesson-*`,
  `--agenda-*-surface`, que viram `--stage-*`) e os `--pending-area-*`: a área aparece escrita.
- `typography.css`: Cambria sai. Entram `--lz-font-display` (Bricolage Grotesque) e
  `--lz-font-body` (Figtree), com webfont. A escala fica 44/32/24/17/15/14/13/12 e
  `--lz-tracking-label` vai a 0.
- `scale.css`: raios sobem (4/6/10/14), controle passa a 36px e linha de tabela a 48px.
- `effects.css`: `--lz-shadow-sm` vira `none` (repouso é chapado); o anel de foco ganha
  deslocamento duplo; as durações ficam em 120/160/180ms.

### O que muda em componentes (packages/ui)

- **DataTable:** sem moldura e sem tom no cabeçalho. Hover e seleção no `td` (seleção = accent +
  traço de 3px), suporte a seleção por teclado e slot de painel lateral (mestre-detalhe).
- **Novo primitivo `StageSpine` / `ClassCode`:** lombada + código, com variante vazia. Ele
  substitui os códigos de turma soltos em todas as telas.
- **Button:** variante primária em tinta. Secundária, fantasma e destrutiva sem borda.
- **Filtro:** botão de filtro com contagem e popover com checkboxes; chips removíveis.
- **Casca:** `AppSidebar` sai; entram `TopAreaNav` (abas com contagem) e `SubNav`.
- **Ficha:** `DetailHeader` vira uma coluna de identidade fixa (`RecordIdentity`) e
  `RecordTabs` ganha o sublinhado de seleção.
- Cartões perdem a borda de 1px (degrau de tom no lugar) e o raio passa a 14px.

### Limitações do protótipo

- Os dados são de exemplo (18 alunos). A paginação é estática e "Mais filtros", busca global e
  as outras áreas só mostram um aviso.
- Os screenshots usam `&dock=0` para esconder a barra do protótipo; ela aparece por padrão.
- O mapeamento estágio → família vem de `dados.js`, não do domínio real.

### Revisão 1

- **Barra de protótipo padronizada:** o dock flutuante (e o parâmetro `dock=0`) saiu. No topo, fora da
  casca, fica a mesma barra fina da C: voltar para Direções · "Protótipo B · Estágios · proposta,
  nada aceito" · Tela · Tema. Ela aparece nos screenshots de propósito.
- **Iniciais unificadas:** a ficha mostrava "HP" e a tabela "HM". Agora `dados.js` deriva
  `LZ.ficha.iniciais` da mesma regra dos alunos; o protótipo não calcula iniciais por conta própria.
- **Lombada na tabela:** passou de traço fino para bloco de 8×20px (altura do texto da célula), sem
  mudar a altura da linha. Chips, opções do popover de Turma e a pendência da ficha usam a variante
  pequena `.spine.sm` (6×14px), na mesma proporção.
- **Dados não monocromáticos (item 2):** mantido como está, por decisão. A estante de estágios carrega
  a cor do Início. O gráfico de recebimentos usa petróleo (recebido) e cinza tracejado (previsto).
  Funil de conversão e faixa etária continuam numa rampa de tinta **de propósito**: nesta direção
  todos os matizes livres já estão ocupados (seis estágios + verde/âmbar/vermelho de status), e o
  petróleo do link reprova contra o verde de sucesso no validador dataviz (ΔE 4,4 em visão normal,
  4,2 em deuteranopia). Pintar faixa etária com cores de estágio sugeriria que idade = estágio, o que
  é falso. Se o dono quiser cor ali, o caminho é trocar o verde de sucesso por um matiz mais
  amarelado e liberar o petróleo para séries; isso não foi feito.

---

## C · Embarque (PROPOSTA, nada aceito)

### Ideia

O inglês é a porta de embarque. O mundo da sinalização de aeroporto empresta só quatro coisas: o
**tipo** (sans humanista hiperlegível e uma condensada para os números grandes), a **paleta** (preto, branco
quente e um amarelo de sinalização), a **densidade** (linhas de 40px, listas de fatos compactas) e **um
gesto**. Navegação, tabelas, abas e campos continuam sendo os controles comuns da web. Não há flip-board,
fonte de LED nem "painel de voos".

### Gesto de assinatura: o amarelo diz "você está aqui"

`--wayfinding #FFD200` aparece só em quatro lugares: o item atual do trilho, a **placa** (cabeçalho de
página com a localização e o número principal em escala monumental, ex. "Alunos · 253"), a aba ativa da
ficha e a linha selecionada da tabela. Ele nunca indica status, nunca é botão, nunca entra em gráfico.
Status usa verde/âmbar/vermelho, sempre com ícone e palavra.

### Estrutura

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

### Tradeoffs e riscos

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

### Tokens e componentes em packages/ui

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

### Contraste medido (WCAG 2.x)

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

### Revisão 1 (PROPOSTA)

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

---
