# Analytics pedagógicos • perguntas para a próxima sessão

**Página em discussão** — `/pedagogico/analytics`, usada para acompanhar retenção, turmas e frequência, espera e vagas. A próxima sessão começa com um brainstorming com a escola. As perguntas e os gráficos abaixo são propostas para essa conversa. A escolha das visualizações e das regras de atribuição continua em aberto.

## O que motivou a revisão

**1. O campo Turma ultrapassa a borda direita do filtro.** O controle precisa caber no painel mesmo com nomes longos e em uma tela estreita.

![Filtro de turma em tema escuro com a caixa de seleção ultrapassando a borda do painel](2026-11-21-analytics-pedagogicos/01-filtro-fora-do-painel.png)

**2. Encontrar uma turma exige percorrer um menu nativo com muitos códigos parecidos.** A escola pediu busca. Partir do SearchSelect do design system e conferir se a busca encontra uma turma por estágio, professor, dia ou horário quando esses dados estiverem disponíveis. Preservar “Todas as turmas” e verificar seleção por teclado, resultado vazio e retorno do foco ao fechar.

![Menu nativo aberto com uma lista extensa de turmas, sem campo de busca](2026-11-21-analytics-pedagogicos/02-lista-nativa-de-turmas.png)

**3. O recorte mostrado não permite avaliar o desenho de retenção.** Na virada de 2025 para 2026 não há alunos na base de continuidade. Já em 2026.2 há 171 alunos ativos na abertura e zero desistências. São situações diferentes: a primeira taxa é indeterminada e a segunda vale 0%. O código já desenha uma faixa de distribuição quando há elegíveis. É preciso vê-la com dados e decidir se ela responde à pergunta da escola.

![Rematrícula sem alunos elegíveis e tabela de evasão com 171 ativos e zero desistências](2026-11-21-analytics-pedagogicos/03-retencao-sem-base.png)

Outra observação da escola foi que **Espera e vagas** virou uma lista longa. Hoje a tabela cruza estágio e formato e oferece “Só estágios com espera”. Falta uma leitura visual que permita localizar rapidamente onde a demanda aperta, antes de consultar cada linha.

## Perguntas para o brainstorming

Começar por **qual decisão a coordenação tomaria ao ver uma diferença**. Escolher com a escola as perguntas prioritárias antes de definir a composição da página.

| Pergunta para a escola                                                                        | Visualização a experimentar                                                                                                                                                                 | O que precisa ficar explícito                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Em quais grupos a rematrícula está avançando e onde ainda cabe acompanhamento?                | Uma barra horizontal de 100% por professor ou turma de origem, dividida em renovados, recusas e pendentes. Ao selecionar uma barra, mostrar as turmas e as quantidades que explicam a taxa. | Exibir renovados/elegíveis e data de corte. Definir quem recebe a atribuição quando o aluno muda de turma, teve substituto ou cursou mais de uma turma. Evitar contar o mesmo aluno duas vezes no total da escola. |
| A rematrícula está mais adiantada que na virada anterior, na mesma altura da campanha?        | Curvas acumuladas por virada, alinhadas pela semana da campanha. Marcar o ponto correspondente à data de corte.                                                                             | Confirmar se há histórico da base elegível e das efetivações em cada data. Uma fotografia atual não permite reconstruir sozinha o passado.                                                                         |
| Em quais semestres a escola perdeu mais alunos e qual foi o tamanho da perda?                 | Pontos por semestre para a taxa de evasão, com desistências e ativos na abertura junto a cada ponto.                                                                                        | Distinguir período em andamento de semestre encerrado e base pequena de queda expressiva em volume.                                                                                                                |
| Em quais estágios e formatos temos gente esperando ao mesmo tempo que há lugares disponíveis? | Barras pareadas de espera e vagas, ordenadas pelo maior déficit. Clicar no estágio revela o detalhe operacional.                                                                            | Contar interessados e vagas no mesmo recorte. Preservar “formato a definir”. Coincidência por estágio não garante compatibilidade de horário.                                                                      |
| Onde a frequência caiu o suficiente para justificar uma conversa com a turma?                 | Tendência semanal com seleção pesquisável de turma e comparação com o período anterior.                                                                                                     | Mostrar presentes e marcações confirmadas. Uma semana sem chamada fica como lacuna.                                                                                                                                |

**Personalização a discutir** — quais comparações precisam ser rápidas no dia a dia: trocar professor, turma, estágio, formato, período ou data de corte? A taxa por professor foi citada como exemplo de visibilidade para o negócio. Antes de usá-la para comparar docentes, discutir quanto da diferença pode vir do perfil das turmas e do tamanho da base.

## Como tornar as propostas avaliáveis

- Preparar dados locais identificados como demonstração para duas viradas, com professores de bases diferentes, renovação, recusa e pendência. Incluir uma base vazia e outra com elegíveis e zero renovações. Registrar os totais esperados para conferir as taxas.
- Para espera e vagas, preparar casos de fila sem vaga, vaga sem fila e coexistência das duas. Para frequência, incluir queda real e semana sem chamada.
- Explorar três composições diferentes com os mesmos cenários. Em cada uma, pedir que a coordenação localize o grupo que precisa de acompanhamento, explique o denominador e abra o detalhe.
- Dar às séries cores semânticas distintas em claro e escuro, com rótulos legíveis além da cor. Usar o texto para identificar o recorte, explicar a métrica e interpretar exceções. Reservar a tabela para conferir os registros que compõem o gráfico.
- Conferir no Orca em desktop e celular: o filtro permanece dentro do painel, a busca funciona com código longo, as legendas cabem e a troca de recorte atualiza números e gráficos juntos.

## Pontos de partida no repositório

- [Composição da página, abas, rematrícula e evasão](../../apps/web/src/features/finance-analytics/operations-page.tsx)
- [Filtro compartilhado dos Analytics](../../apps/web/src/features/finance-analytics/analytics-filters.tsx) e [SearchSelect do design system](../../packages/ui/src/components/search-select.tsx)
- [Frequência semanal e seletor atual de turma](../../apps/web/src/features/finance-analytics/attendance-trend.tsx)
- [Espera e vagas por estágio e formato](../../apps/web/src/features/finance-analytics/placement-demand.tsx)
- [Consultas dos indicadores operacionais](../../packages/api/src/dashboard/operational-analytics.ts) e [guia de validação de interfaces](../frontend/README.md)
