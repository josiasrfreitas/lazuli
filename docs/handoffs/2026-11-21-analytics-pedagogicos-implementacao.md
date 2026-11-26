# Analytics pedagógicos · Handoff de implementação da V1

## Retomar aqui · revisão de Permanência solicitada em 26/11/2026

**Próxima entrega:** repaginar a seção **Permanência** de `/pedagogico/analytics` e o cabeçalho que dá acesso aos três assuntos. A coordenação vai olhar **Indicadores pedagógicos** e **Espera e PPT** depois. A paleta atual e o destaque de “Saídas da escola” foram bem recebidos. O incômodo principal é ter de percorrer três linhas de controles enquanto sobra espaço à direita e, mesmo assim, só conseguir examinar um grupo por vez.

A branch `feat/catalogo-estagios` foi atualizada da `origin` em 26/11. O commit `6bbf19fd` já traz um menu compacto para a demonstração e um estado vazio de Permanência. O menu **Demo** escolhe a composição da demonstração. A navegação entre os três assuntos ainda usa `AnalyticsSections`. Começar pela [página atual](../../apps/web/src/features/pedagogical-analytics/page.tsx), pela [seção de Permanência](../../apps/web/src/features/pedagogical-analytics/retention.tsx) e pela [consulta de origem](../../packages/api/src/dashboard/pedagogical-retention.ts).

### Cabeçalho e comparação

- Aproveitar a largura do desktop. Compor título, navegação de assunto e virada acadêmica numa faixa compacta quando couberem. Trocar o switch de três assuntos por um menu do design system que mostre a seção atual. Manter os links diretos por assunto e o acesso à demonstração. Em tela estreita, permitir quebra com rótulos legíveis.
- Se mantiver **Agrupar por**, usar um dropdown do design system. Acrescentar seletores próprios de **Professor** e **Faixa etária**. Agrupamento define o que aparece lado a lado. Filtros definem quem entra na conta.
- Percurso de referência: selecionar uma virada, colocar Bia e João lado a lado e aplicar a mesma faixa etária aos dois. Comparar saídas, base e taxa na mesma escala. A consulta atual recebe uma dimensão de agrupamento por vez. Para cruzar professor e idade, calcular sobre os alunos que atendem aos dois critérios. Totais agregados de idade e professor, isoladamente, não informam essa interseção.
- Em cada cartão, incluir uma ajuda curta do design system, acessível por foco, mouse e toque. Explicar o que conta, de qual semestre vêm os alunos e qual é o denominador. Deixar o número, a unidade e a base visíveis mesmo com a ajuda fechada.

### O que cada gráfico deve responder

| Pergunta da reunião                                      | Repaginação pedida                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Quantos alunos saíram da escola? Isso merece atenção?    | Manter o destaque de saídas. Mostrar quantidade, alunos na base e taxa. Dar destaque forte a uma piora relevante, tratamento discreto a uma situação estável e um aviso específico quando a base ou os registros limitarem a conclusão. Explicitar a referência da comparação. |
| As saídas estão crescendo de um semestre para outro?     | Acrescentar a **Saídas por período** um subgráfico de linha alinhado às mesmas viradas. Uma opção é manter barras para quantidades e usar a linha para a taxa de saída, com unidade própria. Mostrar a mudança em pontos percentuais e deixar lacunas quando faltar base.      |
| Dos alunos com contrato vencendo, quantos renovaram?     | Rever o título **Renovação contratual**. Mostrar, por exemplo, “6 de 10 alunos com contrato vencendo renovaram até 21/11”. Explicar a data de corte e o vínculo com o semestre do vencimento.                                                                                  |
| Quem já estudava na escola e quem chegou neste semestre? | Rever o título **Matrículas na virada**. Nomear os semestres e os grupos em linguagem da escola. Exemplo confirmado: 20 terminaram o semestre anterior, todos continuaram e chegaram cinco novos. Resultado esperado: **20 de 20 permaneceram**, com **5 novos** à parte.      |

Preservar a permanência **na escola**. Uma troca de turma ou professor mantém o aluno na escola. Uma saída no início de 2026.1 pertence a 2025.2 → 2026.1. Uma saída no fim de 2026.2 pertence a 2026.1 → 2026.2. Preservar o desfecho “sem confirmação” quando o registro é insuficiente.

### Cenários para simular antes de escolher o destaque

Usar dados identificados de demonstração. Os números abaixo são exemplos para comparar o comportamento visual. A escola ainda não definiu limiares de alerta nem uma média oficial.

| Cenário                          | Dados ilustrativos                                                                               | O que conferir                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Alta acentuada                   | 2 de 100 saíram na virada anterior e 12 de 100 na atual                                          | A piora de 10 pontos percentuais chama atenção já na primeira leitura. Texto e símbolo mantêm o significado sem depender da cor. |
| Dentro do histórico              | Três viradas com 3, 4 e 3 saídas em bases de 100                                                 | O painel transmite estabilidade. Fica claro quais viradas sustentam a comparação.                                                |
| Contagem sobe, taxa fica estável | 2 de 50 e depois 4 de 100                                                                        | As barras crescem enquanto a linha permanece em 4%. O painel explica o efeito do tamanho da base.                                |
| Diferença que merece contexto    | Bia com 1 saída em 2 alunos e João com 5 em 100, na mesma faixa etária                           | As duas bases aparecem junto às taxas. A amostra pequena recebe um aviso legível.                                                |
| Zero, sem base e sem confirmação | 0 saídas em 20 alunos; outra virada sem alunos de origem; um terceiro caso com desfecho pendente | O primeiro exibe zero observado, o segundo deixa lacuna na taxa e o terceiro mostra a pendência.                                 |

### Transições, carregamento e aceite

- Carregar cada bloco à medida que seus dados chegam. Manter visíveis o cabeçalho, os filtros e os cartões já disponíveis. Reservar espaço para os gráficos durante a espera. Ao trocar o recorte, impedir que números da seleção anterior apareçam como se pertencessem à nova.
- Usar animações leves nas trocas de visualização, seleção de professores e atualização de gráficos. Preservar foco e respeitar a preferência por movimento reduzido.
- Exercitar os cenários no **navegador do Orca**, em desktop e tela estreita, nos temas claro e escuro. Conferir o espaço à direita no cabeçalho, comparação lado a lado, filtros combinados, tooltips por teclado e toque, troca rápida de virada e chegada dos cartões em tempos diferentes. Apresentar Permanência para revisão da coordenação antes de avançar aos outros assuntos.

## Histórico da V1

A V1 foi implementada em `/pedagogico/analytics`, com **Permanência** como assunto inicial. O controle **Ver demonstração** abre o mesmo painel com casos ilustrativos e três composições para a coordenação comparar. O [plano de tarefas](../../.design/analytics-pedagogicos/TASKS.md) registra a regra da base, os cenários testados e as dependências para os motivos de saída e de encaminhamento. A [implementação do painel](../../apps/web/src/features/pedagogical-analytics/page.tsx) reúne os três assuntos. Os critérios originais de entrega seguem abaixo.

## Primeira entrega

Preparar uma demonstração identificada com os mesmos dados nas alternativas de composição interna. Manter a navegação por assunto já escolhida. Dar destaque a saídas e base na primeira tela. Aplicar a cor semântica aos números, marcas, legendas e resumos. Validar os três percursos abaixo no navegador do Orca, em desktop e celular, nos temas claro e escuro. Registrar a composição escolhida com a coordenação e atualizar o checklist ao concluir cada entrega. Seguir o [guia de frontend](../frontend/README.md).

| Percurso no protótipo                                       | Resultado esperado com dados de demonstração                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Abrir Permanência e selecionar uma virada                   | Com 20 alunos na base, duas saídas registradas e três transferências internas, mostrar 18 que permaneceram, 90% de permanência e duas saídas. As transferências aparecem no detalhe. Se dez tinham contrato vencendo e seis renovaram até o corte, mostrar 6 de 10 no gráfico de renovação da mesma seção. |
| Abrir Indicadores pedagógicos e trocar score por frequência | Preservar período e agrupamento. Atualizar unidade, valores e cobertura juntos. Uma semana sem chamadas confirmadas aparece como lacuna. Um grupo com registros suficientes e zero ocorrências exibe zero.                                                                                                 |
| Abrir Espera e PPT e escolher um estágio                    | Mostrar separadamente a fila regular na data indicada e os encaminhamentos ao PPT no período. Distinguir quem procurou turma regular, quem escolheu PPT diretamente e quem tem motivo desconhecido. Completar esse motivo depois mantém um único encaminhamento.                                           |

## Sequência e pontos de entrada

O [agrupador #320](https://github.com/josiasrfreitas/lazuli/issues/320) reúne a entrega dentro do [épico #228](https://github.com/josiasrfreitas/lazuli/issues/228). A [página de operações](../../apps/web/src/features/finance-analytics/operations-page.tsx) atende Pedagógico e Comercial. Concentrar as mudanças na entrada pedagógica. Inspecionar também as [consultas atuais](../../packages/api/src/dashboard/operational-analytics.ts) antes de reutilizar um indicador com nome semelhante.

1. **[#321 · Protótipo](https://github.com/josiasrfreitas/lazuli/issues/321).** Partir do seletor de assuntos existente e dos componentes compartilhados. Usar controles pesquisáveis para listas extensas, rótulos acessíveis e um caminho por teclado até os valores de cada gráfico.
2. **[#322 · Permanência](https://github.com/josiasrfreitas/lazuli/issues/322).** Contar alunos distintos. A perda exige saída registrada da escola, inclusive durante a vigência de um contrato. Transferência interna preserva a permanência. Oferecer os recortes escola, professor e faixa etária. A [#318](https://github.com/josiasrfreitas/lazuli/issues/318) cuida dos parâmetros de motivo na rescisão e da decisão explícita de não renovar. Manter saídas históricas sem motivo no total. Um contrato vencido em aberto, sozinho, é insuficiente para registrar churn.
3. **[#323 · Renovação dentro de Permanência](https://github.com/josiasrfreitas/lazuli/issues/323).** A consulta atual de retenção usa matrícula de destino e virada anual. A V1 exige renovação contratual e viradas entre períodos acadêmicos. Partir do vínculo `Contract.renewedFromId` e do [fluxo de renovação](../../packages/api/src/finance/internal/renewal.ts). Contratos longos entram na base de renovação quando vencem. Incluir vencimentos durante o semestre. Uma renovação posterior atualiza o grupo do vencimento original, respeitando a data de corte consultada.
4. **[#324 · Indicadores pedagógicos](https://github.com/josiasrfreitas/lazuli/issues/324).** Usar score como seleção inicial. Oferecer frequência, notas e ocorrências no mesmo explorador, por professor ou faixa etária. Informar cobertura e usar o [cálculo de score do domínio](../../packages/domain/src/student-health.ts). Para cortes históricos, verificar quais componentes têm evidência datada suficiente.
5. **[#325 · Espera e PPT](https://github.com/josiasrfreitas/lazuli/issues/325).** A [tela atual de demanda](../../apps/web/src/features/finance-analytics/placement-demand.tsx) parte da fila e das vagas atuais. A [#319](https://github.com/josiasrfreitas/lazuli/issues/319) trata da captura do motivo estruturado no cadastro ou na alocação. Até existir essa evidência, informar a cobertura disponível. Só atribuir um encaminhamento à demanda por turma regular quando houver registro dessa procura.

## Decisões para fechar com exemplos

Antes de fixar as consultas das respectivas issues, confirmar com a escola a janela da base de cada virada, os limites das faixas etárias e a data usada para calcular a idade. Testar como atribuir um aluno com dois professores ou troca de titular, e como contar quem teve dois vencimentos no semestre. Em ocorrências, “por 100 alunos” continua como proposta de unidade. Resolver cada ponto na fatia correspondente e registrar a decisão na issue.

## Evidência de entrega

Conferir os totais da demonstração com contagem independente e cobrir as consultas reais com testes proporcionais, especialmente duplicação de alunos, transferência, renovação tardia e ausência de evidência. Verificar foco, rótulos, filtros longos e overflow na rota real. Em tema claro e escuro, zero observado precisa ser legível como valor e ausência de base como estado distinto. Antes de abrir PR ou integrar, revisar o diff e executar os gates do [guia de testes](../testing/README.md), um por vez.
