# A · Pedra — PROPOSTA

> Nada aqui foi aceito. É uma das três direções do workshop; serve para o dono escolher ou combinar.

## Ideia

O mundo é a própria pedra que dá nome ao produto: ultramar profundo, calcita branca e pirita dourada.
Ele entra só por quatro coisas: paleta, tipo, densidade e um gesto de assinatura. Navegação e
controles seguem o padrão da web (trilho lateral, abas, tabela, popover).

## Estrutura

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

## Gesto de assinatura: o veio dourado

**O dourado significa "pede atenção agora" e nada mais.** Ele aparece como ponto/contagem no trilho
ao lado do item com pendência, como ponto em cada pendência ativa do Início, como ponto e linha de
texto no aluno com pendência e como item na ficha. Ele nunca aparece em botão, logo ou decoração.
Uma tela sem dourado significa dia limpo.

Consequência de sistema: **não existe um amarelo de aviso separado.** Aqui, aviso e pendência são a
mesma coisa (`--warning` aponta para `--attention-foreground`). Verde e vermelho ficam por cima e
sempre acompanham texto.

## Tradeoffs e risco honesto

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

## Tokens (`a-pedra/tokens.css`)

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

### Contraste medido (página Fundamentos, WCAG 2.x)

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

## O que muda em `packages/ui`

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

## Revisão 1 (PROPOSTA)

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
