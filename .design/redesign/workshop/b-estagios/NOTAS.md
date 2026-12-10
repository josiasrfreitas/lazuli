# B · Estágios — PROPOSTA (nada foi aceito)

## Ideia

A escola já pensa por estágio: cada livro da coleção tem a cor da sua capa. A direção usa essa
cor como identidade de aluno e turma, e deixa todo o resto em papel, tinta e um único
verde-petróleo para link e seleção. O mundo entra só por tipo (Bricolage Grotesque + Figtree),
paleta, densidade e um gesto.

## Estrutura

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

## Gesto de assinatura: lombada do estágio

Um bloco de cor chapada (6px na tabela, maior no painel e na ficha), sempre colado ao código
da turma ou ao nome do estágio. A cor nunca aparece sozinha. "Sem turma" é uma lombada vazia
tracejada. Na home, a estante é o único lugar em que a lombada vira dado (largura = alunos).

## Cores de estágio (validador dataviz, pares adjacentes)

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

## Contraste medido (WCAG 2.x, renderizado na tela Fundamentos)

| Par                                          | Claro     | Escuro    |
| -------------------------------------------- | --------- | --------- |
| Tinta sobre papel                            | 16,6:1    | 15,6:1    |
| Texto secundário sobre papel                 | 5,8:1     | 7,4:1     |
| Texto secundário sobre a superfície afundada | 5,3:1     | 6,1:1     |
| Link/seleção sobre a superfície              | 6,4:1     | 9,2:1     |
| Contorno de campo                            | 3,5:1     | 3,8:1     |
| Anel de foco                                 | 6,1:1     | 10,2:1    |
| Estados sobre o próprio fundo suave          | 5,6–6,2:1 | 7,0–7,8:1 |

## Tradeoffs e risco honesto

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

## O que muda em tokens (packages/ui/src/styles/tokens)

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

## O que muda em componentes (packages/ui)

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

## Limitações do protótipo

- Os dados são de exemplo (18 alunos). A paginação é estática e "Mais filtros", busca global e
  as outras áreas só mostram um aviso.
- Os screenshots usam `&dock=0` para esconder a barra do protótipo; ela aparece por padrão.
- O mapeamento estágio → família vem de `dados.js`, não do domínio real.

## Revisão 1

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
