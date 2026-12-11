# A · Pedra — PROPOSTA

> Nada aqui foi aceito. É uma das três direções do workshop; serve para o dono escolher ou combinar.

## Ideia

O mundo é a própria pedra que dá nome ao produto: ultramar profundo, calcita branca e pirita dourada.
Ele entra só por quatro coisas: paleta, tipo, densidade e um gesto de assinatura. Navegação e
controles seguem o padrão da web (trilho lateral, abas, tabela, popover).

## Estrutura

- **Casca:** trilho lateral ultramar de 232px com os itens e grupos reais de `nav-items.ts`
  (Pedagógico, Comercial e Pessoas, Financeiro, Sistema), a conta ao lado da marca e a busca no topo
  (Revisão 3; antes havia itens inventados e o usuário no pé). O conteúdo fica sobre a calcita fria (#F2F3F6).
- **Início:** a coluna de Pendências domina à esquerda (7/12), com filtro por área. À direita ficam
  Recebimentos e previsão (linha SVG com mira e tooltip), Faixa etária (barra empilhada ordinal) e
  Conversão de leads (funil em barras). Clicar numa pendência expande o grupo (acordeão), e o botão do
  grupo leva ao destino que o app usa; Alunos abre filtrado só onde o protótipo tem exemplos, e o
  resto avisa que a tela está fora do recorte (Revisão 3).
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
- **Largura mínima:** o piso declarado é 1366×768. Abaixo de 1180 há só ajustes parciais (trilho
  de 208px, tabela sem avatar e barra de score); em 1024 a lista de Pendências vaza e isso não foi
  desenhado. A afirmação anterior de que 1024 cabe estava errada (Revisão 3).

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

## Revisão 2 (PROPOSTA) · diretrizes de tela do `PLANO.md`

Revisão contra as diretrizes 1 a 7, sem mudar paleta, tipos nem a casca em trilho. Onde esta seção
contradiz o que está acima (aviso = dourado, título de 36, saudação), vale esta seção.

- **Cabeçalho compacto (diretriz 1):** a saudação "Olá, Clara." e os títulos de 36px saíram. O topo
  virou o cabeçalho da página, numa linha de 56px: trilha (quando há), título Newsreader 22
  (`--lz-text-h1` passou de 36 para 22), contexto em 13 e, à direita, data, tema e a única ação
  primária (Nova matrícula, Novo aluno). Na ficha o título é o nome na faixa de resumo, e a ação
  primária (Agenda) fica nela. A faixa ficou mais baixa: avatar 44, nome 24, fatos numa linha.
- **Sem rolagem de página (diretriz 2):** a casca tem altura de viewport e `.main` não rola nas telas
  de operação. Quem rola é a lista de Pendências, a coluna da direita do Início, a tabela de Alunos
  (cabeçalho fixo no topo da tabela) e o painel da ficha. Para caber, as linhas de pendência foram
  para 48px, os cartões para 16px de respiro, o gráfico para 124 de altura e os estados vazios da
  ficha ficaram em linha. O trilho foi apertado (itens de 30px) e não rola mais em 768.
  Fundamentos é a exceção registrada: documento longo, o `.main` rola.

  Medido com `document.documentElement.scrollHeight` e a lista de elementos com `overflow` auto/scroll
  e conteúdo maior que a caixa (barra do protótipo de 40px incluída):

  | Tela   | 1366×768 claro | 1366×768 escuro | 1440×900 claro | 1440×900 escuro | Quem rola por dentro                             |
  | ------ | -------------- | --------------- | -------------- | --------------- | ------------------------------------------------ |
  | Início | 768 / 768      | 768 / 768       | 900 / 900      | 900 / 900       | nada (cabe inteiro)                              |
  | Alunos | 768 / 768      | 768 / 768       | 900 / 900      | 900 / 900       | tabela: 942 em 555 / 687                         |
  | Ficha  | 768 / 768      | 768 / 768       | 900 / 900      | 900 / 900       | nada; aba Pedagógico cabe exata (472/472) em 768 |

- **Dourado só nos níveis (diretriz 5):** cada pendência de `dados.js` ganhou `nivel`, calculado com
  as regras de `apps/web/src/lib/pending-urgency.ts` e de `home-pending-rows.ts` (o grupo leva o pior
  caso). O veio de 3px na linha e o ponto no trilho acendem só em `critical` e `attention`. O número
  usa a cor do nível: vermelho (`--destructive`), âmbar (`--warning`), ultramar (`--info`), tinta
  (rotina). Texto dourado saiu de todas as telas; `--attention-foreground` fica reservado.

  | Pendência (Início)            | Fato                    | Regra do app               | Nível     | Dourado |
  | ----------------------------- | ----------------------- | -------------------------- | --------- | ------- |
  | Parcelas em atraso            | mais antiga 132 dias    | overdue ≥ 90               | critical  | sim     |
  | Ocorrências pendentes         | aberta há 91 dias       | occurrenceTone, aberta ≥ 7 | critical  | sim     |
  | Score baixo                   | menor score 41          | healthTone, < 50           | critical  | sim     |
  | Turmas em risco               | abaixo do mínimo        | formationRow, sempre       | attention | sim     |
  | Aulas sem registro            | mais antiga 31 dias     | lessons ≥ 14               | critical  | sim     |
  | Atendimentos sem registro     | mais antigo 20 dias     | appointments ≥ 14          | critical  | sim     |
  | Contratos a criar             | mais antigo 22 dias     | contractWaiting ≥ 14       | critical  | sim     |
  | Próximos livros a adquirir    | fim do estágio          | materials, plainRow        | calm      | não     |
  | Alunos sem turma              | mais antigo 22 dias     | classWaiting 14–29         | attention | sim     |
  | Anexos cadastrais incompletos | falta 1 anexo por aluno | documents, 1 anexo         | info      | não     |

  Alunos (página 1): Miguel (atraso 95 dias) e Gabriela (score 41) são `critical`; João (atraso 45),
  Beatriz (score 58) e Davi (sem turma há 22 dias) são `attention`; Arthur e Samuel (atraso até 29),
  Otávio (1 anexo) são `info`; Helena (turma proposta por confirmar) é rotina. Acendem 5 de 18 linhas,
  contra 9 de 18 antes. Os fatos de atraso em dias e a contagem de anexos foram acrescentados aos dados
  (fictícios) para o nível ser calculável. "Frequência crítica" (Beatriz) virou "Score baixo",
  porque frequência não é um tipo de pendência no app. O trilho acende Alunos, Turmas, Ocorrências,
  Aulas, Atendimentos, Recebíveis e Contratos; Documentos mostra a contagem 13 sem ponto (info).

- **Dourado × âmbar:** na Pedra original aviso e atenção eram o mesmo dourado. Como o nível
  `attention` pinta o número com `--warning`, o aviso virou um âmbar próprio, entre o dourado e o
  vermelho. Dourado é só marca (veio, ponto); âmbar é texto e selo (número attention, score 50–74,
  frequência abaixo de 75, selo "Pede acompanhamento"). Medido na página Fundamentos (ΔE2000, CIELAB
  D65; matiz HSL entre parênteses):

  | Par                          | Claro            | Escuro           |
  | ---------------------------- | ---------------- | ---------------- |
  | dourado-marca                | #B08214 (42°)    | #E2B84C (43°)    |
  | âmbar `--warning`            | #A85200 (29°)    | #FF8A24 (28°)    |
  | vermelho `--destructive`     | #B3261E (3°)     | #F28B82 (5°)     |
  | ΔE dourado × âmbar           | 19,6             | 20,3             |
  | ΔE âmbar × vermelho          | 16,9             | 21,2             |
  | âmbar sobre superfície       | 5,42:1           | 7,21:1           |
  | âmbar sobre fundo            | 4,89:1           | 7,98:1           |
  | âmbar com `--warning-muted`  | 4,92:1 (#FDF2E8) | 6,53:1 (#33210F) |
  | dourado-marca sobre superf.  | 3,47:1 (UI)      | 9,05:1 (UI)      |
  | dourado-marca sobre fundo    | 3,13:1 (UI)      | 10,03:1 (UI)     |
  | informativo sobre superfície | 8,80:1           | 7,22:1           |

  Os tons foram escolhidos por busca: o âmbar que maximiza a menor distância ao dourado e ao
  vermelho, com contraste de texto ≥ 4,5 (claro) e ≥ 7 (escuro). Todos os pares da tabela de cores
  de Fundamentos passam (texto 4,5:1, marca e contorno 3:1) nos dois temas.

- **Uma ação primária (diretriz 3):** Início e Alunos têm uma só, no fim do cabeçalho; a ficha tem
  Agenda na faixa. Estados vazios usam botão secundário pequeno.
- **Tom, fio e sombra (diretriz 4):** saíram o fio entre faixa e abas da ficha, o fio do rodapé do
  popover, a sombra do segmento pressionado e os fios das listas de Fundamentos. Fio ficou só em
  tabela (cabeçalho fixo com linha por `box-shadow` interna) e campo; sombra só em popover e tooltip.
- **Enfeite (diretriz 6):** o ponto dourado decorativo ao lado do contexto do cabeçalho saiu; o
  número-herói da ficha caiu de 56 para 40 e o total da faixa etária deixou de ser serifado.
- **Claro e escuro (diretriz 7):** as três telas e Fundamentos foram medidas e capturadas nos dois.
- **Fundamentos:** novas seções Cabeçalho de página, Níveis de pendência (tabela de regra, cor do
  número e amostra das quatro linhas) e Dourado × âmbar (ΔE2000, matiz e contraste calculados em
  tempo real de `tokens.css`, claro e escuro lado a lado). Tabela de cores ganhou âmbar, selo de aviso,
  informativo e marca dourada sobre o fundo. Tipografia, Status e Regras foram atualizados.
- **Correção:** a barra de Saúde do vínculo ignorava a cor do estado (a cor da série vencia na
  cascata); agora segue verde, âmbar ou vermelho.

### Limitações

- **Ruído do dourado no Início:** seguindo o app, 8 de 10 grupos acendem, porque o pior caso de quase
  todo grupo da fixture já passou do limite. A diretriz está cumprida; diminuir isso é decisão de
  regra de negócio (`URGENCY_LIMITS`), não de cor. A diferença entre crítico e atenção agora aparece
  na cor do número.
- **Âmbar × vermelho no escuro:** contraste entre si 1,01:1 (só matiz separa, ΔE 21,2). Como o número
  sempre vem com título e o nível também vem em texto onde importa, é aceitável, mas vale um olhar do
  dono.
- **Aba Planejamento:** o app tem cinco abas na ficha; o protótipo continua com quatro.
- **Capturas:** Fundamentos foi capturada só no viewport (documento longo, rola).

## Revisão 3 (PROPOSTA) · defeitos do adversário

Assets com `?v=r3`; toda medição abaixo carregou a página com parâmetro novo e conferiu o token
`--attention` lido do CSS (`#a27810`) e as 14 pendências, para não medir versão em cache.

- **Trilho fiel ao app:** itens e grupos de `apps/web/src/components/app-shell/nav-items.ts` para
  ADMIN: Início; Pedagógico (Analytics, Alunos, Docentes, Turmas, Agenda com Aulas e Calendário,
  Estágios); Comercial e Pessoas (Analytics, Colaboradores, Leads); Financeiro (Analytics
  financeiro, Contratos, Recebíveis, Despesas, Parcelas a pagar); Sistema (Log de atividades,
  Ajustes). Saíram Ocorrências, Atendimentos, Livros, Documentos, Configurações, Secretaria e o atalho
  Fundamentos. Para caber em 1366×768 sem rolar: a conta (avatar com nome e papel no rótulo) subiu
  para a linha da marca, Agenda recolhe os filhos (abre pelo chevron) e os itens têm 30px. Medido:
  o trilho não rola em 1366×768 nem em 1440×900. Os itens fora do recorte avisam isso ao clicar.
  O ponto dourado (sem contagem) fica em Alunos (critical: parcelas, ocorrências, atendimentos,
  contratos), Turmas (attention: formação) e Agenda (critical: aulas), os destinos que o app usa.
- **Pendências do Início:** os 14 grupos da home real, na ordem de `home-pending-rows.ts`, com o
  nível que o app pinta na captura `atual/inicio/home/01-home-full.png`: critical 5 (parcelas,
  ocorrências, aulas, atendimentos, contratos), attention 5 (score baixo com menor score 56, turmas em
  risco, alunos sem turma, sem turma no próximo semestre, interessados), info 1 (anexos) e calm 3
  (livros, entradas por confirmar, nivelamentos). O detalhe de Anexos voltou ao texto real. Gabriela
  passou de score 41 para 56, para a tabela não contradizer o "menor score 56". A lista rola por
  dentro (727 em 588 em 1366×768). Cada grupo expande em acordeão com o destino do app: Alunos
  filtrado (parcelas, score, sem turma, anexos, entradas), aviso de "sem exemplos no protótipo"
  para os outros destinos em Alunos, e aviso de "fora do recorte" para Formação de turmas e Agenda.
- **Nível nunca só por cor:** crítico leva triângulo e "Crítico"; atenção leva círculo com
  exclamação e "Atenção" (Início, Fundamentos e item de pendência da ficha). Na tabela, o rótulo da
  pendência começa por "Crítico ·" ou "Atenção ·". Separação medida (ΔE2000 depois da simulação de
  Machado 2009, severidade 1):

  | Par              | Tema   | Normal | Deuteranopia | Tritanopia |
  | ---------------- | ------ | ------ | ------------ | ---------- |
  | dourado × âmbar  | claro  | 17,3   | 7,0          | 11,7       |
  | âmbar × vermelho | claro  | 16,9   | 4,2          | 7,0        |
  | dourado × âmbar  | escuro | 20,3   | 4,9          | 13,2       |
  | âmbar × vermelho | escuro | 21,2   | 13,8         | 3,8        |

  Os pares abaixo de 10 confirmam que a cor sozinha não basta; a forma e a palavra são o sinal
  principal para quem não separa os tons. Fundamentos calcula essas linhas em tempo real.

- **Veio com 3:1 em todo fundo de linha:** `--attention` claro foi de `#B08214` para `#A27810`.
  Contra a superfície 4,02; o fundo 3,62; hover 3,72; selecionada 3,44; `:active` (accent) 3,44;
  seleção em hover 3,20. Escuro: 9,05 / 8,34 / 7,16 / 7,03 / 6,36. Os pares entraram na tabela de
  Fundamentos. Na tabela, o veio virou pseudo-elemento da primeira célula, e o fundo de hover e de
  seleção é pintado por célula, com 1px de sobreposição, o que tirou as costuras.
- **Popover:** fechado, fica `hidden` e `inert`. Aberto, se o foco sai (Tab além do último item ou
  clique fora), ele fecha; quando o Tab passa do fim, o foco volta ao gatilho. Testado: cinco Tabs
  a partir do primeiro item fecham o popover com o foco em "Situação"; "Limpar" mantém o foco dentro.
- **Score com as faixas do domínio** (`student-health.ts`): saudável ≥ 80, atenção 60–79, prioridade
  < 60, na tabela, na faixa e na Saúde do vínculo ("Prioridade"). O nível da pendência Score baixo
  continua vindo de `healthTone` (< 50 crítico, 50–69 atenção), como no app.
- **Segmentado:** o segmento ativo ganhou um traço ultramar de 2px embaixo: 7,32:1 (claro) e 6,31:1
  (escuro) contra a trilha.
- **Barra de rolagem:** sempre visível (estilo próprio, sem barra sobreposta) e com 3:1:
  `--scrollbar-thumb` `#868CA3` claro (3,34 sobre superfície, 3,01 sobre o fundo) e `#6B76A8`
  escuro (3,87 / 4,28).
- **Ficha coerente por aluno:** matrícula, horário, livro e contrato vêm da turma do próprio aluno;
  quem tem parcela em atraso mostra a parcela "Atrasada · N dias" com vencimento calculado; a dívida
  usa a mesma regra de cor na faixa, na tabela de parcelas e no rodapé (cor de nível só se crítico ou
  atenção). A aba Pedagógico de quem não é a aluna de exemplo mostra estado vazio em vez das notas
  dela. O anexo pendente aparece no cadastro de quem o tem.
- **Texto longo:** nome (200px), turma (168px) e docente (150px) truncam com reticências e `title`;
  com nome, turma e docente longos não há rolagem horizontal em 1366 (1060/1060) nem em 1440. Na
  ficha, o nome trunca e o selo fica junto, fora da truncagem.
- **Busca sem resultado:** "Nenhum aluno encontrado para “zzz”" com "Limpar busca"; o cabeçalho diz
  "Nenhum aluno de 253", o rodapé "0 resultados" sem paginação; com filtros, a mensagem é a de filtro.
  O cabeçalho passou a acompanhar busca e filtros ("4 de 253 alunos · 2 pedem atenção").
- **"Pular para o conteúdo"** é o primeiro Tab da página e leva ao `main`.
- **1920:** cabeçalho e conteúdo usam a mesma largura máxima (1360); a ação primária alinha com a
  borda da tabela.

### Medições da Revisão 3 (`scrollHeight` / `innerHeight`)

| Tela   | 1366×768 claro | 1366×768 escuro | 1440×900 claro | 1440×900 escuro | Rola por dentro          |
| ------ | -------------- | --------------- | -------------- | --------------- | ------------------------ |
| Início | 768/768        | 768/768         | 900/900        | 900/900         | lista: 727 em 588 / 720  |
| Alunos | 768/768        | 768/768         | 900/900        | 900/900         | tabela: 942 em 555 / 687 |
| Ficha  | 768/768        | 768/768         | 900/900        | 900/900         | nada                     |

O trilho não aparece entre os contêineres que rolam em nenhuma das medições.

### Fora do protótipo (registrado, não feito)

- Aba Planejamento da ficha (o app tem cinco abas; o protótipo, quatro).
- Popovers de saúde do vínculo e de frequência da ficha.
- Linhas de caso dentro do acordeão de Pendências: o protótipo mostra o destino, não os casos.
- Largura abaixo de 1366 (ver "Largura mínima").
