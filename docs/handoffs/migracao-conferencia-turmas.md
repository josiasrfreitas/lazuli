# Conferência das turmas e dos diários

## Registros de aula de 2026

Recorte de 1º de janeiro a 31 de dezembro de 2026, com posição das fontes em 21/11/2026. Os registros de aula regulares vão de 18/07 a 24/10. No PPT há um registro de 28/01 e os demais vão de 18/07 a 24/10. Os controles auxiliares registram faltas e substituições até 21/11, ocorrências até 19/11 e presenças em horários da agenda de reposições até 13/11. Há horários futuros na agenda até 27/11 e datas de programação PPT até 2027. [Registro de Aula](https://drive.google.com/open?id=1o3o-QgUXo4ZKwkocFt__ofwI89oF7pNw) · [Controle Pedagógico 2026](https://drive.google.com/open?id=107pMyTIwTx84SKVvmvTMv_WwOMf6fEC9) · [Lista Alunos PPT](https://drive.google.com/open?id=1P-aTmuxF1jUV5aZj_91nM9c0_3GMUINE)

### Conteúdo das abas do diário

| Aba                                                | O que a linha representa e como aproveitar                                                                                                                                                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Registros_Regular`                                | Um encontro de uma turma. A:M traz data, docente, turma, listas de presentes e faltantes, lição, página, exercício, tarefa de casa, observação e substituição.                                                                                                                |
| `Registros_PPT`                                    | Um lançamento por aluno. A:M traz data, docente, turma, aluno, frequência, indicador de reposição, estágio, lição, página, exercício, percentual de conclusão e observação. Agrupar por turma e data dá encontros candidatos e mantém o conteúdo individual.                  |
| `Alunos`, `Turmas`, `Professores`                  | Tabelas consultadas para nomes e códigos. As fórmulas vieram com erro de referência. O Controle novo tem as chaves de todas as chamadas.                                                                                                                                      |
| `Estagios`, `Licoes`, `Perguntas`                  | Catálogos com 48 estágios, 731 lições e 94 perguntas pedagógicas. O estágio ou livro indica a referência de ensino. A lição, a página e o exercício preenchidos no registro de aula indicam o conteúdo apontado naquele encontro. O percentual de conclusão indica andamento. |
| `Avaliacoes_Kids`, `Ocorrencias`, `Feedback_Aluno` | Avaliações descritivas Kids, ocorrências com relato e plano de ação, e estrutura de feedback individual sem lançamentos.                                                                                                                                                      |
| `Cópia de VISU`, `Tela_Inicial`, `Sessao_Filtros`  | Visualização, navegação e estado de filtros.                                                                                                                                                                                                                                  |

### Caminho de volta dos códigos

O diário procura o RAF em `ALUNOS!G`, o código da turma em `TURMAS!E` e o código do docente em `FÓRMULAS!A`. A nova cópia resolve as três buscas. Os nomes vêm de `ALUNOS!A`, `TURMAS!A` e `FÓRMULAS!B`. As colunas `ALUNOS!C` e `TURMAS!C` dão a turma e o docente na ficha de controle. A coluna de docente do diário diz quem foi lançado naquela aula. Em 16 linhas regulares e 53 PPT o docente do lançamento difere do docente indicado em `TURMAS!C`. No regular há ainda 23 marcações de substituição com nome, 341 negativas e quatro em branco. Cruzar o nome do substituto com a agenda e o cadastro para atribuir quem lecionou em cada caso.

A aba `FALTAS (PROF)!C:F` tem 57 lançamentos datados de 20/07 a 21/11, com substituto indicado em 53. Pelo mesmo dia e rótulo de turma, cruza 23 encontros regulares e nenhum PPT. Das 23 substituições marcadas no diário regular, 22 têm lançamento correspondente nesse controle. A coincidência em data e turma ajuda a conferir as abreviações de quem substituiu.

No cadastro de equipe, nenhum dos rótulos docentes do diário coincide com o nome completo. Buscando o primeiro componente do rótulo como parte inteira do nome e a inicial adicional quando disponível, há um único candidato ativo com cargo Professor para cada um dos sete códigos regulares e dos oito PPT (11 códigos distintos). Por exemplo, o rótulo de `FÓRMULAS!8` é compatível com `Página1!4`. São sugestões de vínculo ao cadastro de equipe. A chave que comprova o docente do lançamento dentro do diário é o código de `FÓRMULAS!A:B`. [Acesso dos Colaboradores](https://drive.google.com/open?id=1rRY2BQW6bK5M_Miu_YU-m5TexwX18INb19I2sUj6u7k)

| Modalidade | Turma identificada             | Docente identificado pelo código do lançamento | Aluno identificado              |
| ---------- | ------------------------------ | ---------------------------------------------- | ------------------------------- |
| Regular    | 368/368 encontros, 29 códigos  | 368/368 encontros, 7 códigos                   | 3.005/3.005 marcações, 214 RAFs |
| PPT        | 1.361/1.361 linhas, 18 códigos | 1.361/1.361 linhas, 8 códigos                  | 1.361/1.361 linhas, 106 RAFs    |

Nos universos da tabela, houve zero códigos ambíguos e zero códigos sem correspondência. `ADD RAF!A:B` serve de apoio histórico. Traz 651 códigos distintos e reproduz o mesmo par código/nome para 285 dos 320 códigos distintos encontrados nas duas modalidades. A tabela usada pelo diário, `ALUNOS!A:G` (código em G, nome em A), cobre os 320.

- **Regular.** `Registros_Regular!2`, 21/07, tem nove presentes. A turma resolve em `TURMAS!25`, o docente em `FÓRMULAS!8` e os alunos em `ALUNOS!2,41,86,110,186,188,220,230,239`. A lição resolve em `Licoes!337`. A linha acrescenta página, exercício e tarefa.
- **PPT.** `Registros_PPT!2`, 18/07, marca um presente e descreve o que avançou por estágio, lição, página e percentual. Resolve em `ALUNOS!154`, `TURMAS!23`, `FÓRMULAS!8`, `Estagios!6` e `Licoes!465`.

### Frequência e matrícula no dia

- **Regular.** 2.544 presenças e 461 faltas, sem sobreposição aluno–turma–data. Nove encontros estão com as duas listas vazias. Em 137 encontros aparecem apenas presentes e em oito aparecem apenas faltantes. A comparação com a turma da ficha atual coincide em 2.974/3.005 marcações. As 31 restantes precisam ser lidas com o histórico de matrícula e eventuais participações em outra turma.
- **PPT.** 944 presenças, 403 faltas e 14 linhas de frequência em branco, em 1.361 lançamentos. A turma da ficha atual coincide em 1.312/1.361 linhas. A combinação de nome, turma e data dentro de `Página1!N:O` coincide em 746/1.361 linhas, para 62 alunos. N:O é a janela de programação do estágio. Ela dá evidência de vínculo no período, com alcance diferente das datas efetivas de matrícula.
- **Faltas do Controle.** `FALTAS!C:E` traz 1.126 linhas de 18/07 a 19/11, `FALTAS 2 (ARQ)!C:E` traz 1.141 de 18/07 a 21/11, e `FALTAS (ARQUIVADO)!C:E` traz 941 de 17/01 a 01/09. Excluídas 303 linhas datadas sem aluno ou turma, são 1.668 combinações únicas de data, nome e rótulo de turma. Delas, 834 coincidem com falta no diário (457 regular e 377 PPT), seis chocam com presença (uma regular e cinco PPT, todas no arquivo mais antigo), e 828 ficam sem marcação no diário para a mesma combinação (810 estão fora de uma turma/data registrada sob o mesmo rótulo). Exemplo de sobreposição: `FALTAS!3`, `FALTAS 2 (ARQ)!671` e `FALTAS (ARQUIVADO)!679` apontam a mesma falta que `Registros_Regular!120`. Os seis conflitos podem ser conferidos entre FALTAS (ARQUIVADO) e o diário. A linha 774 corresponde a Registros_Regular 65. As linhas 811, 805, 858, 850 e 901 correspondem, respectivamente, a Registros_PPT 202, 377, 378, 513 e 527. Os registros de falta ajudam a localizar alunos e dias de aula, mas a soma dos três arquivos repetiria faltas e a lista não permite preencher quem compareceu.

O código na chamada comprova participação reportada. Uma lista de presentes e ausentes pode ajudar a reconstruir quem frequentava uma turma, mas a confirmação do registro no Lazuli exige o conjunto das matrículas aplicável à sessão. A turma atual, os retratos por semestre e a programação do estágio cobrem partes distintas desse histórico. [Gravação do registro de aula](../../packages/api/src/class-records/write.ts) · [Montagem da chamada](../../packages/api/src/class-records/planned.ts)

### Quanto cabe em um Registro de aula

O Lazuli grava um registro por sessão e exige a lista completa da chamada, com presença ou falta por matrícula. Exige uma descrição do conteúdo compartilhado quando há presentes no regular, descrição individual para cada presente no PPT e observação quando ninguém comparece. Trate página, estágio, lição e exercício como evidência da descrição, sem converter tarefa, adiantamento planejado ou porcentagem em conteúdo realizado ou nota. [Validação do registro](../../packages/validators/src/class-records.ts) · [Gravação da chamada e do conteúdo](../../packages/api/src/class-records/write.ts)

| Modalidade |                                                      Encontros identificados |                                                                                                                                                Campos documentais utilizáveis, antes de validar a lista histórica | Confirmação integral no fluxo                                                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Regular    |                                                                          368 |                                                                    355/368 (96,5%) têm lição, frequência lançada e conteúdo para presentes ou observação quando só há faltantes. 13/368 (3,5%) pedem complemento. | 0/368 comprovados integralmente pelas fontes quanto à lista de matrículas na data. Os 368 têm dados para reconstrução parcial.                                                                          |
| PPT        | 300 combinações turma/data, das quais 294 sem duas linhas para o mesmo aluno | 263/300 (87,7%) passam usando só lições reconhecidas. Com página e exercício ou descrição aproveitável, passam 266/300 (88,7%). Para 34/300 (11,3%), o diário isolado deixa algum requisito documental em aberto. | 0/300 comprovados integralmente pelas fontes quanto à lista de matrículas na data. As 300 combinações têm dados para reconstrução parcial, com confirmação do número de sessões nos casos de repetição. |

Todas as 368 linhas regulares têm lição reconhecida. Há 298 páginas, 167 exercícios, 232 tarefas e 42 observações preenchidas. No PPT, 925/944 presenças (98,0%) têm lição identificada. Das outras 19, duas têm página e exercício e nove descrevem a atividade como jogos ou sessão de filme. A linha 737 diz apenas “Extra activity” e a 1083 tem apenas um identificador de exercício sem página ou estágio. Contando as 11 descrições aproveitáveis, 936/944 presenças (99,2%) têm evidência de conteúdo. Quatro encontros PPT têm mais de um código docente nas 25 linhas correspondentes. Confirmar nos casos de repetição se houve encontro separado, reposição ou correção da mesma linha.

### Aulas existentes que precisam de complemento

As datas são de 2026. Os números entre parênteses são linhas de `Registros_Regular` ou `Registros_PPT`, conforme a modalidade. Os grupos podem se sobrepor.

- **Completar a chamada regular.** T040 em 12/09 (193), T045 em 02/09 (239), 09/09 (240), 23/09 (241), 30/09 (265), 07/10 (296), 14/10 (328) e 21/10 (354), e T047 em 22/10 (362). As duas listas estão vazias nesses nove encontros e o Controle de faltas não traz correspondência para a mesma turma e data.
- **Registrar o que ocorreu nas aulas regulares que só têm faltantes.** T015 em 06/10 (293), T041 em 13/08 (20) e 20/08 (21), e T042 em 14/09 (200).
- **Preencher a frequência de alunos PPT.** T016 em 17/10 (1246), T021 em 26/09 (943, 944) e 10/10 (1218), T029 em 12/09 (751, 753), 19/09 (860, 869, 871), 26/09 (956, 957) e 10/10 (1176, 1186), e T032 em 19/10 (1273). Nenhuma das 14 linhas aparece no Controle de faltas com a mesma data, aluno e turma. Em T021, a linha 1218 tem outra linha com presença para o mesmo aluno (1185). Verificar o lançamento repetido antes de preencher.
- **Completar o conteúdo dado ao aluno PPT.** T018 em 12/09 (737), T021 em 10/10 (1219), T022 em 15/08 (366) e 26/09 (962), T027 em 25/08 (527), T028 em 17/10 (1249), e T029 em 03/10 (1083) e 17/10 (1258). As oito linhas marcam presença, mas a lição e uma descrição suficiente do realizado estão em aberto. Em T021, conferir a linha repetida 1183 antes de pedir conteúdo adicional.
- **Registrar o que ocorreu nos encontros PPT com todas as linhas marcadas como falta.** T016 em 24/10 (1350), T023 em 20/07 (419), 24/07 (424), 27/07 (420), 06/08 (421), 10/08 (422), 17/08 (423), 28/08 (413) e 03/09 (425), T028 em 18/07 (545, 554, 562, 570, 578), T030 em 05/09 (87, 274, 282), 26/09 (945, 946, 947) e 10/10 (1213, 1214, 1215), e T032 em 05/08 (259). Verificar se o encontro foi realizado antes de confirmar um registro sem presentes.
- **Confirmar as duas linhas do mesmo aluno PPT antes de contar os encontros.** T016 em 26/09 (969/1002, 970/1003, 971/1004, 972/1005, 973/1006, 992/1001), T021 em 10/10 (1183/1219, 1185/1218), T023 em 16/09 (810/815), T026 em 21/09 (879/880), T028 em 19/09 (855/858), e T032 em 28/09 (982/1007, 991/1008). São 13 pares em seis combinações turma/data.

### Reposições

O diário PPT marca reposição em 34/1.361 linhas. São 30 presenças e quatro faltas (por exemplo, `Registros_PPT!637`). A agenda do Controle acrescenta data, horário, descrição e situação. As 422 linhas datadas são vagas ou atendimentos individuais e incluem atividades complementares, provas e revisões.

| Fonte                   | Período da agenda | Linhas datadas | Presente | Ausente | Outros estados ou em branco |
| ----------------------- | ----------------- | -------------: | -------: | ------: | --------------------------: |
| `REPOSIÇÕES 2026.1!B:K` | 29/01–12/06       |            151 |       60 |      32 |                          59 |
| `REPOSIÇÕES!C:L`        | 23/07–27/11       |            271 |      121 |      80 |                          70 |

Entre as 181 marcações de presença, 139 trazem descrição contendo “reposição”. O último atendimento marcado presente em cada aba é de 24/04 e 13/11, respectivamente. Há cinco previsões posteriores a 21/11, entre 23 e 27/11, e uma repetição de chave por data, nome e hora inicial nas linhas identificadas. Por data e nome, 13 linhas da agenda coincidem com 12 marcações PPT de reposição. Nove dessas linhas da agenda estão como presente (por exemplo, `REPOSIÇÕES!5` e `Registros_PPT!603`). A hora inicial e final da agenda está disponível em 180 das 181 presenças e indica o horário reservado. O Lazuli vincula a reposição à matrícula e ao encontro ou atendimento e registra a cobertura da falta de origem, o conteúdo realizado e a duração efetiva. Algumas descrições dão datas de origem. A combinação data/nome e o horário agendado ainda precisam de confirmação para gerar crédito de frequência. [Validação de reposição](../../packages/validators/src/makeup.ts)

### Avaliações, material e ocorrências

| Fonte                                                                                 | Evidência recuperável                                                                                                                                                                                                                                                                   | Recorte e lacunas                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Diário, `Avaliacoes_Kids!A:AO`                                                        | 89 fichas de 89 alunos com período `2026.2` e chaves confirmadas de aluno, turma e docente. São rubricas e relatos, com 646 campos preenchidos nas seis competências e quatro campos descritivos finais. Zero notas numéricas.                                                          | Das 91 fichas, uma está sem período e outra tem `2029.1` (linhas 59 e 75 para revisão). A ficha dá período e livro, sem data individual da avaliação.                                                     |
| Controle, `TC1 - NOTAS!C:K`                                                           | 134 notas numéricas e cinco resultados em fração na primeira avaliação de 35/44 linhas com aluno. Trinta têm as quatro notas numéricas. A segunda avaliação está vazia nas quatro competências.                                                                                         | A aba traz turma e rubricas. Faltam as datas das avaliações e a escala para converter os resultados fracionários.                                                                                         |
| Controle, `ALUNOS PPT!H:P`, e Lista PPT, `Página1!H:K`                                | O Controle tem 1.662 células numéricas em 246/411 linhas com aluno, quatro resultados fracionários e 838 traços/interrogações. A lista tem 102 notas numéricas em 31/104 alunos e uma fração. As 102 reaparecem na planilha do Controle nos mesmos aluno, turma, estágio e campo.       | Há 111 notas numéricas entre 84 linhas do Controle cuja programação começa ou termina em 2026. As janelas de programação ajudam a localizar a ficha. O ano da prova depende da data de avaliação.         |
| Controle, `MET MT!A3:Q8` e `MT RESULTS!D6:H9`                                         | Seis alunos com 48 resultados fracionários e níveis CEFR em compreensão oral e leitura, em quatro testes. `MT RESULTS` reproduz oito desses resultados; a série correspondente está em `MET MT!B7:Q7`.                                                                                  | Sem data de prova. Manter as frações e níveis como evidência, sem converter a proficiência em nota de estágio.                                                                                            |
| Lista PPT, `Página1!B,P:R`; Diário, `Estagios` e `Licoes`                             | A lista traz o nível e o andamento de material. A coluna P da seção “Próximo material” contém 79 “não pedir”, 15 “separado”, seis “pedido”, três “último livro” e um “retirado”. Os estágios e as lições do diário dão a referência para o material que aparece na aula.                | As indicações de compra do próximo material ajudam a operação. Registrar avanço com o estágio efetivamente iniciado e a data.                                                                             |
| Diário, `Ocorrencias!A2:I19`; Controle, `ocorrencias_base!A2:G28` e `OCORRÊNCIAS!A:L` | 27 ocorrências na base até 19/11, incluindo os 18 IDs do diário (02/09 a 20/10). A aba detalhada tem 26 ocorrências datadas até 17/11, com descrição, ação inicial, plano e três marcadas concluídas. Exemplo de sobreposição: `Ocorrencias!2`, `ocorrencias_base!2` e `OCORRÊNCIAS!3`. | As 18 fichas do diário ligam o aluno pelo RAF. O Controle detalha aluno, turma e professor por nome em 26. Na ocorrência adicional presente apenas na base, conferir a chave da pessoa antes de vincular. |
| Controle, `INTERVENÇÕES!B:K`                                                          | 56 intervenções datadas (22/01–10/11), com descrição em 52 e tratativa em 53.                                                                                                                                                                                                           | Conservar como registros de acompanhamento. A aba não tem chave comum para contá-las como ocorrências adicionais ou concluir automaticamente uma ocorrência.                                              |

Para lançar uma nota no Lazuli, conciliar o estágio do aluno, o bloco, a competência, a escala de 0 a 100 e a data da avaliação. Para preservar rubricas e relatos, manter o texto e a referência à ficha, com a etapa e a competência quando forem reconhecíveis. Nas ocorrências abertas, usar o que já consta de relato, ação e plano, e confirmar o acompanhamento somente quando faltar informação. [Avaliações](../../packages/validators/src/assessment.ts) · [Ocorrências](../../packages/validators/src/occurrences.ts)

## Turmas, calendário e matrículas

As referências a seguir apontam para as abas do [Controle Pedagógico 2026](https://drive.google.com/open?id=107pMyTIwTx84SKVvmvTMv_WwOMf6fEC9), do [Registro de Aula](https://drive.google.com/open?id=1o3o-QgUXo4ZKwkocFt__ofwI89oF7pNw) e da [lista Alunos PPT](https://drive.google.com/open?id=1P-aTmuxF1jUV5aZj_91nM9c0_3GMUINE). Recorte de 01/01 a 31/12/2026 com conferência em 21/11/2026.

### Cadastro e grade

| Campo do Lazuli          | O que as fontes permitem recuperar                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Turma e período          | 42 rótulos em `TURMAS 2026.1!A4:D45` e 47 rótulos com código em `TURMAS!A4:E50`. Os 47 códigos aparecem no diário. Há 14 rótulos iguais nos dois quadros, todos com o mesmo docente de referência. Os 28 rótulos que só aparecem no primeiro semestre precisam de vínculo histórico com turmas que avançaram de estágio, foram reorganizadas ou encerradas.                                                                                                                       |
| Dia, hora inicial e sala | O rótulo das 42 turmas do primeiro semestre e das 47 do segundo informa dia e hora inicial, com 44 e 49 horários semanais, respectivamente. Os painéis dos dois semestres organizam os encontros por dia e sala. Por exemplo, `TURMAS!A4:E4` e `PAINEL DE TURMAS!X6` situam T003 no sábado, das 10h às 12h.                                                                                                                                                                       |
| Hora final               | Encontrei correspondência individual e suficiente nos painéis para 28/42 turmas no primeiro semestre e 29/47 no segundo. O cruzamento usa o dia, a hora inicial e o estágio ou o docente. Usa abreviações reconhecíveis do painel e mantém como dúvidas casos genéricos ou com indicação divergente. Por exemplo, `TURMAS!A30` lista dois dias e a hora inicial, mas o painel não comprova as duas horas finais.                                                                  |
| Tipo de turma e formato  | Os rótulos indicam 19 turmas com PPT/PPE no primeiro semestre e 18 no segundo. Há três rótulos explícitos de online no primeiro semestre e quatro no segundo. O painel oferece evidência de alocação presencial quando há sala vinculada. As turmas VIP e as de espanhol personalizado precisam da equivalência de tipo validada para o cadastro.                                                                                                                                 |
| Situação e capacidade    | `TURMAS` registra 33 linhas com “Lançado” e 14 com “Pendente”, ligadas às colunas de diário. `TURMAS 2026.1` inclui turmas com zero na coluna de alunos apesar de a lista histórica ainda ter nomes nos mesmos rótulos. A quantidade de alunos retrata ocupação. A data de início e de encerramento de cada turma, as mudanças de grade durante o semestre e a capacidade de vagas dependem de confirmação ou da ficha de turma. O calendário geral informa as janelas da escola. |

O cadastro de Turmas exige docente, tipo Regular ou PPT, formato Presencial ou Online, data inicial e horário com início e fim. O semestre e o estágio precisam ser interpretados conforme o tipo de turma. A capacidade máxima tem edição própria. [Formulário e regras de Turmas](../../apps/web/src/features/classes/create-organization.tsx) · [Validação](../../packages/validators/src/class.ts)

### Docente habitual e substituições

Os 42 registros do primeiro semestre e os 47 do segundo trazem um docente na coluna C correspondente a um dos 12 códigos em `FÓRMULAS!A2:B13`. Essa coluna registra o docente associado ao retrato da turma. O diário também traz o código de docente de cada linha. No regular, 352/368 linhas têm o mesmo docente do quadro atual. No PPT, 1.308/1.361. As 69 divergências apontam para análise de autoria, substituição ou troca de responsável, sem converter cada divergência em mudança habitual.

`freq-profs_base!A2:H28` contém 27 registros datados de 20/07 a 12/11, todos com código de turma reconhecido. Em 26 consta o substituto. Há 23 pares turma/data no diário entre esses registros, quatro aparecem apenas na fonte de substituições. `FALTAS (PROF)` guarda o quadro operacional, com lançamentos incompletos inclusive no dia do corte. `SUBSTITUIÇÃO DE IAGO PAINEL DE` traz marcações por sala, dia e horário no quadro de 2026.1, com exemplos na linha 5. Para carregar o histórico de responsabilidade, os dois retratos precisam ser complementados com datas de vigência e com quem assumiu cada turma quando houve troca. Para as aulas, aproveitam-se primeiro o docente registrado e as substituições identificadas na própria data.

### Calendário e registros que faltam

O calendário escolar identifica o início em 17/01 e 18/07 em `CALENDÁRIO 26.1!Y13:AA13` e `CALENDÁRIO 26.2!Y13:AA13`. A cor de início e fim marca 13–19/06 e 12–18/12, com o encerramento do segundo semestre também descrito em `CALENDÁRIO 26.2!Y19:AA19`. A legenda por cor marca 22 datas de feriado no ano, incluindo dias fora dos períodos letivos. Há marcas próprias para eventos, avaliações e treinamento. Em dezembro, o calendário também prevê reunião em 03/12. Confirmar se a programação substituiu aulas apenas nos casos afetados. A aba de 2027 está fora do recorte.

O cruzamento deduplica por turma e data as planilhas de faltas, arquivos e substituições e exclui encontros que já constam no diário. As linhas das duas abas de registro trazem códigos de turma, e o rótulo foi obtido dos 47 códigos de `TURMAS!A4:E50`. A tabela de consulta `Turmas` do próprio diário só tem erro na célula de dados. Para um rótulo histórico sem vínculo com o código atual, a ocorrência permanece pendente de conciliação. A identificação de turma de uma falta costuma ser calculada a partir de um retrato de alunos. Por exemplo, `FALTAS!E3` consulta `ALUNOS!A:D`. Conferi a fórmula de cada linha usada e comparei o resultado ao grupo do aluno no retrato do semestre. Uma substituição com turma explicitamente lançada dá evidência mais direta do encontro. A grade e o calendário provam a previsão semanal. As datas realizadas no diário regular vão de 18/07 a 24/10. O PPT tem um registro em janeiro e os demais de julho a outubro. As fontes auxiliares alcançam novembro, com faltas datadas até 21/11 incluindo o dia do corte e sessões de reposição marcadas até 27/11.

| Evidência sobre o encontro                                                                                                | 1º semestre | 2º semestre | Ação                                                                            |
| ------------------------------------------------------------------------------------------------------------------------- | ----------: | ----------: | ------------------------------------------------------------------------------- |
| Substituição datada com turma explícita, em dia de grade sem feriado e sem diário                                         |           0 |           4 | Pedir registro do encontro.                                                     |
| Falta datada com turma calculada e corroborada pelo retrato do próprio semestre, em dia de grade sem feriado e sem diário |          92 |         115 | Confirmar se a aula ocorreu naquela turma e pedir o registro se realizada.      |
| Falta datada com turma calculada sem corroboração pelo retrato do semestre, em dia de grade sem feriado e sem diário      |           8 |           0 | Confirmar a turma da ocorrência.                                                |
| Falta ou substituição datada, com dia fora da grade ou feriado                                                            |          31 |          35 | Confirmar o encontro, com a linha de origem, antes de solicitar registro.       |
| Falta datada com rótulo calculado em `FALTAS (ARQUIVADO)` e ausente de `TURMAS 2026.1`                                    |         200 |           0 | Conferir a turma de origem para 26 rótulos calculados.                          |
| Dia de grade já passado, sem evidência datada de realização                                                               |         715 |         118 | Conferir se a turma tinha aula prevista na data e se a aula ocorreu.            |
| Evento, avaliação ou treinamento sem diário e sem outra evidência datada                                                  |          16 |          15 | Confirmar o efeito do calendário sobre as turmas apontadas.                     |
| Rótulo histórico em grade sem aluno vinculado no retrato                                                                  |          20 |           0 | Confirmar vigência da turma, inclusive eventual encerramento.                   |
| Janela de encerramento                                                                                                    |          44 |          49 | Confirmar se o encontro previsto foi aula regular ou atividade de encerramento. |
| Dia do corte                                                                                                              |           0 |          12 | Aguardar fechamento do dia antes de classificar.                                |
| Previsões futuras antes do encerramento                                                                                   |           0 |         135 | Acompanhar registros de 23/11 a 11/12 no fechamento do ano.                     |

O índice de conferência da grade e das aulas lista as turmas com hora final a confirmar, as datas fora da grade ou em feriado e os rótulos históricos a conciliar, com linhas de origem. A listagem de 219 pares cobre datas de 17/01 a 06/06 e de 18/07 a 19/11. Ela indica quais registros pedir e quais encontros dependem de confirmar realização ou turma. Os pares já encontrados no diário, mesmo com frequência ou conteúdo incompleto, seguem na conferência do próprio Registro de aula.

### Alunos e mudanças de turma

`ALUNOS!A2:M327` traz 326 nomes distintos, todos com turma, responsável, nascimento e telefone sem indicação de titularidade. Há 323 RAFs preenchidos. `ALUNOS 2026.1!A2:K299` traz 298 nomes distintos, 295 com turma, responsável, nascimento e telefone. A lista PPT traz 104 nomes, todos localizados no cadastro atual por nome normalizado, e 80 também no primeiro semestre. Nos retratos juntos são 344 chaves por nome, 343 com nascimento, responsável e telefone genérico ao usar o retrato mais recente disponível. Há um nascimento divergente entre as duas abas e uma chave sem data. A data escolhida aponta 274 menores na referência de 21/11/2026. RAF é identificador legado. Telefone de colaborador e telefone de interessado pertencem aos cadastros de origem.

Em `FÓRMULAS!N:W` há 322 nomes com colunas próprias para os telefones do aluno e do responsável. Há 205 chaves em comum com as duas listas de 2026. Essa base também inclui 321 datas de início de contrato, todas anteriores ao recorte, 143 de 2024 e 178 de 2025. Os tipos são 300 anuais e 21 semestrais. Isso permite corroborar vínculos e orientar a busca dos contratos em vigor em 2026. A data em `W` é início do contrato e precisa ser comparada com a ficha financeira antes de apurar a vigência.

O fluxo **Novo aluno** exige nome, nascimento, CPF ou RG e telefone ou e-mail do aluno. Para menores ou quando houver cadastro de responsável, o fluxo exige nome, CPF ou RG e telefone ou e-mail do responsável. As duas abas de alunos já dão o nome cadastrado do responsável. A titularidade e atualidade dos telefones devem ser avaliadas com as colunas específicas de `FÓRMULAS`, sem descartar contatos corroborados. As listas pedagógicas não trazem CPF ou RG dos alunos ou dos responsáveis. Na migração, usar o responsável cadastrado como financeiro e pedir as exceções. [Validação no fluxo Novo aluno](../../apps/web/src/features/students/new-student/reducer.ts) · [Validação do cadastro](../../packages/validators/src/student.ts)

Entre os 280 nomes em comum nos dois retratos, 56 têm o mesmo rótulo de turma, 191 mudam de rótulo com os mesmos dias e hora inicial, 31 mudam dias ou hora inicial e dois estão sem turma no primeiro retrato. Há 18 nomes só no primeiro semestre e 46 só no segundo. Os 191 podem incluir avanço de estágio dentro do mesmo grupo. Os 31 apontam para mudança de horário ou turma. A presença em um único retrato indica quando o nome aparece na fonte. A secretaria pode resolver a data e o motivo em cada caso com o histórico de matrícula, inclusive entradas, saídas, transferências, pausas e retornos. Para localizar as mudanças, procure o nome nas duas abas ALUNOS e compare turma (coluna C) e nascimento (coluna E).

Na lista PPT, há nível e turma para os 104 nomes, 66 ativos, cinco desistentes, dois pendentes e 31 sem situação em `Página1!M3:M106`. O status é de acompanhamento. As datas em `N:O` são de programação do estágio e ajudam a situar os registros quando a turma coincide. Os registros datados de presença ou falta podem situar o aluno na chamada, mas a vigência da matrícula exige histórico próprio.

### Estágios, livros e material do aluno

- `FÓRMULAS!AD2:AD51` lista 50 rótulos locais de livros ou estágios. O diário traz 48 códigos de estágio em `Estagios` e 731 códigos de lição distribuídos por 43 códigos de estágio em `Licoes`. A lista tem nome da lição e percentual de conclusão. `Perguntas` tem 94 identificadores em 12 estágios. A comparação por rótulo normalizado liga 44 dos 50 rótulos de livros a 44 dos 48 códigos de estágio do diário. Os casos restantes incluem dois códigos com o mesmo rótulo KINDER (E045 e E046, linhas 15–16 de `Estagios`), TC3 e TC4 no diário, e CHAMPS 1, CHAMPS 2, HF3, HF4, KINDER 1 e KINDER 2 na lista de livros. A equivalência dessas etapas ou edições precisa de validação.
- `PEDIDO!A2:E` contém 56 linhas com item, 43 descrições distintas por normalização, sendo 18 linhas de livros de aluno, 19 de apostilas e 19 de outras categorias. Quantidade e observação ajudam a identificar o item; a ficha de contrato deve confirmar preço, desconto, empréstimo e cobrança do material por aluno.
- `ALUNOS` tem 232 marcações positivas em MAT1 e 184 em MAT2. `ALUNOS 2026.1` tem 234 e 178. As colunas são booleanas. A legenda ou a ficha é necessária para interpretar o que cada marcação representa e para associar o material ao aluno e ao contrato.
- A lista PPT informa nível e campo de próximo material com 79 “Não pedir”, 15 “Separado”, seis “Pedido”, três “Último Livro” e um “Retirado”. `ALUNOS PPT` do Controle Pedagógico tem 411 linhas identificadas em A3:W413, com 227 nomes distintos, e reúne repetições por nível, programação e avaliações. Para 103 dos 104 nomes da lista PPT há pelo menos uma linha com o mesmo nível. Em 2026, a aba inclui programação até 19/12. O cruzamento comprova rótulos de estágio e acompanhamento de material. Para registrar progressão ou cobrança, confirmar a data efetiva de início do estágio e as condições do material.

### Inventário das 46 abas do Controle Pedagógico

| Uso                                          | Abas                                                                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Quadros de turmas e calendário               | `RELATÓRIO`, `TURMAS`, `TURMAS 2026.1`, `PAINEL DE TURMAS`, `PAINEL DE TURMAS 2026.1`, `ENCERRAMENTO`, `CALENDÁRIO 26.1`, `Cópia de CALENDÁRIO 26.1`, `CALENDÁRIO 26.2`, `CALENDÁRIO 27.1`                                           |
| Alunos, identificação e material             | `ALUNOS`, `ALUNOS 2026.1`, `ALUNOS PPT`, `ADD RAF`, `FÓRMULAS`, `ORGANIZAR`, `PEDIDO`, `imprimir provas 2S`                                                                                                                          |
| Frequência, reposições e atribuição por aula | `FALTAS`, `Cópia de FALTAS`, `FALTAS - DAMARES`, `FALTAS 2 (ARQ)`, `FALTAS (ARQUIVADO)`, `Base_Dinamica`, `REPOSIÇÕES`, `REPOSIÇÕES 2026.1`, `FICHA REPOSIÇÃO`, `FALTAS (PROF)`, `freq-profs_base`, `SUBSTITUIÇÃO DE IAGO PAINEL DE` |
| Acompanhamento pedagógico e avaliações       | `INTERVENÇÕES`, `OCORRÊNCIAS`, `ocorrencias_base`, `REUNIAO`, `MET MT`, `MT RESULTS`, `TC1 - NOTAS`, `ALUNOS KIDS`, `AVALIAÇÃO DESENVOLVIMENTO KIDS`                                                                                 |
| Eventos, rotinas e admissões                 | `AULÃO ON-LINE`, `BIKE DAY`, `FAMILY DAY`, `ATIV. EXTRA`, `AULA EXPERIMENTAL`, `ROTINA`, `ROTINA EVENTOS`                                                                                                                            |

As abas de apoio incluem apresentações, arquivos com sobreposição, modelos e fichas operacionais. Por exemplo, `ORGANIZAR` tem apenas os cabeçalhos no trecho de dados. `AULA EXPERIMENTAL` registra participação e uma marcação de matrícula em atendimentos experimentais. A documentação da matrícula efetiva deve vir da matrícula da turma. O inventário agrupa as fontes para localizar cada dado e evitar somar cópias.

## Secretaria, equipe e comercial

### Contatos do aluno e do responsável

Nos 344 nomes das duas listas de alunos, 343 têm telefone genérico e 343 têm responsável indicado. A linha 72 de `ALUNOS 2026.1` é a ficha sem nascimento nos dois retratos. Há uma divergência entre `ALUNOS!118` e `ALUNOS 2026.1!106`. Pelo nascimento do retrato mais recente disponível, 274 são menores em 21/11/2026. O cadastro normal de aluno exige nome, nascimento, tipo e número de CPF ou RG e telefone ou e-mail. Para um menor, exige também nome, tipo e número do documento e um contato do responsável. As fontes pedagógicas trazem zero documentos pessoais nessas listas. Parentesco e endereço podem ser aproveitados quando conhecidos. [Tela de Novo aluno](../../apps/web/src/features/students/new-student/reducer.ts) · [Controle Pedagógico](https://drive.google.com/open?id=107pMyTIwTx84SKVvmvTMv_WwOMf6fEC9)

A coluna F dos dois retratos traz um telefone por ficha sem distinguir a pessoa. A coluna H de `FALTAS` repete F por fórmula. `FÓRMULAS!N:S` discrimina nome, responsável, telefone do aluno e do responsável em colunas próprias. Há 205 nomes em comum com os dois retratos. Em Q e R, conferi o valor original do XLSX, inclusive dígitos que o formato de célula exibe como erro de data. Aceitei um número nacional completo por célula, sem texto sobre outro titular. Para atribuir R, exigi correspondência com o nome do responsável no cadastro. Somei contatos de `AULA EXPERIMENTAL!F:J` de 2026 quando aluno e responsável coincidem com o mesmo cadastro.

O procedimento recupera telefone com titular indicado para 202 dos 344 alunos e para o responsável de 196. Em 119 fichas os dois campos indicam o mesmo número. Nos 274 menores, há contato individual identificável em 170 e contato do responsável em 166. Para os 142 alunos e 108 responsáveis de menores restantes, conferir primeiro o titular do telefone que já existe na ficha, incluindo as observações que acompanham números múltiplos. Nos cadastros de `ALUNOS!2:327` e `ALUNOS 2026.1!2:299`, localizar a linha pelo nome completo em N da aba `FÓRMULAS`. Se coincidir também com a família indicada na ficha experimental, usar H para aluno e J para responsável. Um número compartilhado pode continuar como contato dos dois. A lista financeira de divergências de responsável tem referências próprias no guia de Recebíveis.

Para confirmar o contato do aluno, procurar em ALUNOS as linhas 5–6, 8–12, 16, 19, 24, 27, 29, 33, 36, 39, 42, 44–46, 51–52, 54–55, 62, 64, 66–68, 71, 74, 76–77, 79, 81, 83–85, 87–90, 94–97, 99–102, 109, 112, 117–118, 122–125, 127, 130, 133–134, 145, 148, 154, 157, 159–161, 163, 165–166, 168–170, 174–177, 180, 182, 187, 189–190, 194, 201–203, 205–207, 213, 216–217, 219–220, 223, 226, 230–231, 236, 238, 241–242, 244, 246, 249–252, 256–257, 260, 267–268, 270–271, 275–276, 281–282, 285, 289, 292, 294, 297, 302, 307–309, 318–319, 321, 323–324, 326 e em ALUNOS 2026.1 as linhas 13, 71–72, 134–135, 243, 270.

Para confirmar o contato do responsável de menor, procurar em ALUNOS as linhas 5, 9–12, 16, 19, 24, 27, 29, 33, 36, 39, 42, 44–46, 51, 55, 62, 64, 66–68, 74, 76–77, 79, 84, 87–90, 93–94, 96–97, 99–102, 109, 112, 117–118, 122–125, 127, 133–134, 137, 145–146, 148, 155, 157, 159, 161, 165–166, 168–170, 175, 177, 180, 182, 186, 190, 194, 201–202, 206–207, 213, 216, 219, 226–227, 230–231, 236, 238, 241, 247, 250, 255, 260, 267, 270, 275–276, 281–282, 289, 308, 313, 318–319, 321, 323–324 e em ALUNOS 2026.1 as linhas 36, 71, 134, 270.

### Colaboradores e fotos

A aba `Página1!A2:AC24` de Acesso dos Colaboradores contém 23 cadastros ativos, 12 com cargo de professor. A linha 25 é o totalizador. Há data de cadastro, nome, cargo e perfil de acesso em 23. Cinco datas de cadastro caem em 2026 e a mais recente é 02/10. Esse retrato não fornece um histórico de desligamentos ou da mudança de cargo. Há 21 CPFs, 11 RGs, 19 nascimentos, 19 telefones, 20 celulares e 19 e-mails. Vinte e uma pessoas têm algum contato e algum documento, e duas têm ambos em falta. O endereço consta em 18, número do imóvel em 17, bairro em 16, cidade em 20 e CEP em 15. As quatro fichas sem e-mail só exigem complemento para quem receber acesso. [Acesso dos Colaboradores](https://drive.google.com/open?id=1rRY2BQW6bK5M_Miu_YU-m5TexwX18INb19I2sUj6u7k)

A identificação entre diário e Controle é direta por código docente. Entre Controle e Acesso dos Colaboradores, os códigos têm formatos diferentes. Os 12 rótulos da aba `FÓRMULAS!A2:B13` têm uma única ficha de professor candidata pelo nome e sobrenome abreviado entre as 23 pessoas. Isso cobre os sete docentes do diário regular e os oito do PPT, sem empate pelo critério. A lista PPT isolada sugeria um docente em dez turmas. O quadro atual identifica o docente habitual nas 18 turmas PPT, inclusive aquelas com rótulo online. A confirmação do vínculo com a conta de acesso deve usar a identidade de cada professor. Um rótulo docente e uma autorização administrativa têm funções distintas.

Em 21/11, a listagem recursiva da pasta privada encontrou três documentos de análise na raiz e nove arquivos de fonte nas subpastas. Não havia pasta de fotos avulsas, contratos assinados ou comprovantes individuais entre os itens compartilhados. Abri as 13 imagens embutidas no Controle. Onze são retratos, cada um ancorado a uma coluna de `RELATÓRIO!B12:L12`, com 11 legendas docentes distintas logo abaixo em `B13:L13`. As duas outras imagens são marcas gráficas em ALUNOS PPT e FICHA REPOSIÇÃO. Os nomes internos seguem o padrão genérico image + número. A coluna e a legenda permitem associar cada um dos 11 retratos ao respectivo rótulo pedagógico e sugerir a ficha da equipe. Preservar esse vínculo ao extrair as imagens. Para fotos avulsas, contratos e comprovantes, a amostra de arquivos individuais é zero. Conferir o código ou nome contra um cadastro único e, para documentos financeiros, também o número do contrato ou lançamento. Homônimos e imagens sem legenda seguem para associação manual. [Pasta da migração](https://drive.google.com/drive/folders/1xfgO22aGquuuUUiN8Xggko7fn-oX_Xth)

### Interessados e histórico de conversas

O CRM registra três interessados entre 14/07 e 17/10. A coluna `Novo_Lead!D2:D4` referencia Ações Comerciais. Duas fichas apontam para a campanha Aulas grátis e uma para Orgânico. “Patrocinado Instagram” existe na legenda de `Acoes_Comerciais!A2:B5`, com zero fichas ligadas a essa ação. Há campanha recuperada para 3/3 e canal específico para 0/3. O campo “Como chegou à escola” admite “Não informada”. Uma resposta “Outro” exige o detalhe. [CRM](https://drive.google.com/open?id=1veXDZvMqurmgI8aowcKrbRcgEKEIVN9t) · [Campo de origem](../../apps/web/src/features/admissions/lead-source-fields.tsx)

| Campo em Novo lead              | O que usar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Futuro aluno e responsável      | As três fichas têm nome da pessoa que entrou em contato e telefone. Duas têm o nome do filho em F, inclusive uma ficha com texto de teste. Na linha 2, a observação identifica a filha pelo primeiro nome. O mesmo nome do responsável, o primeiro nome da criança e a indicação do sábado correspondem à aula de 18/07 em `AULA EXPERIMENTAL!274`, com nome completo da criança, estágio e presença. Os telefones nas duas fontes divergem. Confirmar a identidade antes de unir os registros. |
| Telefone ou e-mail e titular    | Telefone em G nas três fichas. Indicar a quem pertence em “Aluno e contato”. Se o contato for o responsável, seu nome é obrigatório. Não há e-mail nessas três linhas.                                                                                                                                                                                                                                                                                                                          |
| Interesse, origem e observações | Preservar campanha, código do atendente, situação, urgência, processo e fase pelas legendas. Urgência comercial e interesse do aluno são campos diferentes. Nascimento, formato e observações são opcionais no cadastro.                                                                                                                                                                                                                                                                        |
| Já estudou inglês?              | Ao abrir Novo lead a tela oferece “Está começando” ou “Já tem conhecimento”. No primeiro caminho exige estágio inicial, no segundo pede nivelamento agendado ou confirmação para salvá-lo pendente. Nenhuma das três fichas documenta qual caminho escolher. O estágio de uma aula experimental passada ajuda a investigação, mas não é uma decisão de ingresso.                                                                                                                                |

Apliquei aos valores das três fichas o mesmo validador chamado pelo formulário, sem salvar. No caminho inicial as três exigiram estágio; no de nivelamento, sem agenda ou aceite, as três exigiram confirmação. São 3/3 com telefone e 0/3 com todos os dados para concluir o fluxo por evidência do arquivo. A linha 3 está identificada como teste em nome e filho. Confirmar se pertence ao acervo real antes de considerar esse cadastro. [Fluxo de cadastro e envio](../../apps/web/src/features/admissions/lead-capture-dialog.tsx) · [Regras de cadastro](../../packages/validators/src/leads.ts)

Em `Registro_Contato!2:7`, há assunto e urgência em seis linhas. Cinco têm data da conversa (17/09–17/10), cinco têm data prevista de retorno (18/09–03/11), três têm resultado, processo e fase. As linhas 6 e 7 correspondem por ID a dois interessados diferentes de `Novo_Lead!3:4`; a linha 2 de Novo_Lead fica sem conversa identificada. As quatro linhas órfãs, 2–5, apontam em pares a duas fichas ausentes. A linha 2 tem data prevista e deixa a data da conversa em branco. Os dois retornos com interessado identificado foram previstos para 03/11 e 24/10; verificar se ocorreram antes de marcá-los como realizados. Nenhuma dessas conversas confirma visita ou aula futura em 21/11. O atendente está na ficha do interessado, sem autoria própria nas linhas de conversa. No Controle, `AULA EXPERIMENTAL!C:R` tem 96 horários datados de 26/01 a 24/10/2026, com 32 presenças, 20 ausências e 44 sem marcação. Dez estão marcados como matriculados. Cada linha descreve um atendimento, e a ficha de matrícula confirma a entrada em turma.

### Registros de aula a pedir

Precisamos dos registros de aula que faltam para as turmas e datas abaixo. O Controle Pedagógico registra uma substituição com turma explícita, e o diário recebido não contém o encontro.

#### 2º semestre de 2026

- T003 · FAS-SAB-10:00 — 07/11 (`FALTAS (PROF)!28`).
- T011 · PGMR-QUI-14:00 — 12/11 (`FALTAS (PROF)!29`).
- T013 · PGSS-QUI-15:00 — 05/11 (`FALTAS (PROF)!26`).
- T035 · TC1-SAB-08:00 — 07/11 (`FALTAS (PROF)!27`).

### Datas com falta anotada e turma a confirmar

Confirme se houve aula nas turmas e datas abaixo e envie o registro dos encontros que ocorreram. A turma exibida na aba de faltas é preenchida por fórmula e coincide com o quadro de alunos do semestre. A ausência anotada é datada, mas o quadro de alunos não informa a vigência da matrícula.

#### 1º semestre de 2026

- PPE/ESP-SAB-10:00 — 21/02, 28/02, 14/03, 28/03, 18/04, 25/04.
- PPT/ALMEIDA-SAB-08:00 — 24/01, 28/02, 14/03, 21/03, 28/03, 18/04, 09/05, 30/05.
- PPT/EDUARDA-QUA-15:00 — 01/04, 15/04, 22/04, 13/05.
- PPT/EDUARDA-SAB-08:00 — 31/01, 21/02, 28/02, 14/03, 25/04, 16/05, 23/05.
- PPT/EDUARDA-SAB-10:00 — 17/01, 21/02, 28/02, 21/03, 28/03, 11/04, 18/04, 25/04, 16/05, 23/05.
- PPT/IAGO-QUI-09:00 — 19/03, 26/03, 02/04, 09/04, 16/04, 23/04.
- PPT/IAGO-SAB-08:00 — 17/01, 21/02, 21/03, 28/03, 16/05.
- PPT/IAGO-SEG-15:00 — 09/03, 23/03, 30/03, 13/04, 18/05.
- PPT/IAGO-TER-09:00 — 10/03, 17/03, 24/03, 31/03, 07/04, 12/05.
- PPT/MARCO-SAB-08:00 — 07/02, 21/02, 07/03, 28/03, 11/04, 18/04, 25/04, 02/05, 09/05, 16/05, 23/05, 30/05, 06/06.
- PPT/MARCO-SAB-10:00 — 17/01, 24/01, 31/01, 07/02, 21/02, 14/03, 21/03, 11/04, 18/04, 25/04, 02/05, 09/05, 23/05, 30/05.
- PPT/ON-SAB-08:00 — 28/03, 11/04, 18/04, 09/05.
- PPT/ON-SEG-19:00 — 27/04, 04/05, 11/05, 18/05.

#### 2º semestre de 2026

- T001 · TRS1/ON-SEG-19:00 — 09/11.
- T002 · FAS-QUI-14:00 — 22/10, 05/11, 12/11, 19/11.
- T003 · FAS-SAB-10:00 — 31/10, 14/11.
- T004 · FAS-TER/QUI-16:00 — 22/10, 03/11, 12/11, 19/11.
- T005 · MGB-QUI-14:00 — 05/11.
- T006 · MGR-SEG-09:00 — 26/10, 09/11, 16/11.
- T007 · PGA-TER-15:00 — 27/10, 03/11.
- T008 · PGB-SEG-14:00 — 26/10, 16/11.
- T009 · PGM-QUA-15:00 — 04/11, 11/11.
- T010 · PGM-TER-09:00 — 27/10, 10/11.
- T011 · PGMR-QUI-14:00 — 19/11.
- T012 · PGS-SEX-09:00 — 30/10, 06/11.
- T013 · PGSS-QUI-15:00 — 12/11.
- T014 · PGSS-SEG-15:00 — 26/10, 09/11.
- T015 · PGSS-TER-14:00 — 10/11.
- T016 · PPE/ESP-SAB-10:00 — 18/07, 31/10, 07/11, 14/11.
- T017 · PPT/ALMEIDA-SAB-08:00 — 31/10, 07/11, 14/11.
- T018 · PPT/ALMEIDA-SAB-10:00 — 24/10, 31/10, 07/11, 14/11.
- T019 · PPT/EDUARDA-QUA-15:00 — 28/10, 04/11, 18/11.
- T020 · PPT/EDUARDA-TER-15:00 — 27/10, 03/11, 10/11, 17/11.
- T021 · PPT/EDUARDA-SAB-08:00 — 14/11.
- T022 · PPT/EDUARDA-SAB-10:00 — 31/10, 07/11.
- T023 · PPT/TAINARA-QUA-19:00 — 28/10, 04/11, 18/11.
- T024 · PPT/IAGO-QUI-09:00 — 12/11, 19/11.
- T025 · PPT/IAGO-SAB-08:00 — 31/10, 07/11, 14/11.
- T026 · PPT/IAGO-SEG-15:00 — 26/10, 09/11, 16/11.
- T027 · PPT/IAGO-TER-09:00 — 27/10, 10/11, 17/11.
- T028 · PPT/MARCO-SAB-08:00 — 31/10, 07/11, 14/11.
- T029 · PPT/MARCO-SAB-10:00 — 31/10, 07/11, 14/11.
- T030 · PPT/ON-SAB-08:00 — 31/10, 07/11, 14/11.
- T031 · PPT/ON-SEG-19:00 — 19/10.
- T032 · PPT/TAINARA-SEG-19:00 — 26/10, 09/11, 16/11.
- T033 · TA-TER-14:00 — 27/10, 03/11, 10/11, 17/11.
- T034 · TC1-QUA-09:00 — 04/11, 11/11, 18/11.
- T035 · TC1-SAB-08:00 — 31/10, 14/11.
- T036 · TC1-SEG/QUA-14:00 — 26/10, 04/11, 09/11, 11/11, 16/11.
- T037 · TC1-SEX-15:00 — 30/10, 06/11, 13/11.
- T038 · TC3-QUA-15:00 — 28/10, 04/11, 11/11, 18/11.
- T039 · TH2-SEX-14:30 — 30/10, 06/11, 13/11.
- T040 · TINY1-SAB-10:00 — 24/10, 31/10, 14/11.
- T041 · TRS1-QUI-14:00 — 05/11, 12/11, 19/11.
- T043 · PPT/ON-QUA-19:00 — 28/10, 04/11, 18/11.
- T044 · TINY1-QUI-09:00 — 05/11, 12/11.
- T047 · ESS1/VIP-TER-19:00 — 03/11, 17/11.

### Datas em que primeiro precisamos confirmar a turma

Confirme a turma em que a falta foi lançada nas linhas indicadas. O rótulo calculado não foi corroborado pelo quadro de alunos do primeiro semestre.

#### 1º semestre de 2026

- PPT/ALMEIDA-SAB-10:00 — 17/01 (`FALTAS (ARQUIVADO)!5`), 07/02 (`FALTAS (ARQUIVADO)!90`), 07/03 (`FALTAS (ARQUIVADO)!211`), 11/04 (`FALTAS (ARQUIVADO)!405`), 25/04 (`FALTAS (ARQUIVADO)!492`), 16/05 (`FALTAS (ARQUIVADO)!589`), 23/05 (`FALTAS (ARQUIVADO)!609`).
- PPT/EDUARDA-SAB-10:00 — 09/05 (`FALTAS (ARQUIVADO)!541`).

## Índice de conferência da grade e das aulas

As referências apontam para o Controle Pedagógico 2026. As datas abaixo são de 2026 e os rótulos identificam as turmas como aparecem nas abas de origem.

### Horários com término a confirmar

Consulte `TURMAS 2026.1` para o primeiro semestre e `TURMAS` para o segundo. A lista indica o dia e o início conhecidos e a linha que identifica a turma. Confirme a hora final de cada horário.

#### 1º semestre

- ESS2/ON-SEG-19:00 — SEG às 19:00 (linha 5).
- FAH-TER/QUI-16:00 — TER às 16:00, QUI às 16:00 (linha 8).
- FAT-SEG/QUA-14:00 — SEG às 14:00, QUA às 14:00 (linha 12).
- PGB-SEX-09:00 — SEX às 09:00 (linha 18).
- PPE/ESP-SAB-10:00 — SAB às 10:00 (linha 24).
- PPT/ALMEIDA-SAB-08:00 — SAB às 08:00 (linha 25).
- PPT/ALMEIDA-SAB-10:00 — SAB às 10:00 (linha 26).
- PPT/EDUARDA-SAB-08:00 — SAB às 08:00 (linha 29).
- PPT/EDUARDA-SAB-10:00 — SAB às 10:00 (linha 30).
- PPT/KIDS-QUI-16:00 — QUI às 16:00 (linha 38).
- PPT/MARCO-SAB-08:00 — SAB às 08:00 (linha 39).
- PPT/MARCO-SAB-10:00 — SAB às 10:00 (linha 40).
- PPT/ON-SAB-08:00 — SAB às 08:00 (linha 41).
- PPT/ON-SEG-19:00 — SEG às 19:00 (linha 42).

#### 2º semestre

- T017 · PPT/ALMEIDA-SAB-08:00 — SAB às 08:00 (linha 6).
- T018 · PPT/ALMEIDA-SAB-10:00 — SAB às 10:00 (linha 7).
- T047 · ESS1/VIP-TER-19:00 — TER às 19:00 (linha 8).
- T021 · PPT/EDUARDA-SAB-08:00 — SAB às 08:00 (linha 10).
- T022 · PPT/EDUARDA-SAB-10:00 — SAB às 10:00 (linha 11).
- T045 · MGR/VIP-QUA-10:00 — QUA às 10:00 (linha 15).
- T044 · TINY1-QUI-09:00 — QUI às 09:00 (linha 18).
- T031 · PPT/ON-SEG-19:00 — SEG às 19:00 (linha 19).
- T043 · PPT/ON-QUA-19:00 — QUA às 19:00 (linha 24).
- T004 · FAS-TER/QUI-16:00 — TER às 16:00, QUI às 16:00 (linha 30).
- T036 · TC1-SEG/QUA-14:00 — SEG às 14:00, QUA às 14:00 (linha 36).
- T001 · TRS1/ON-SEG-19:00 — SEG às 19:00 (linha 39).
- T028 · PPT/MARCO-SAB-08:00 — SAB às 08:00 (linha 40).
- T029 · PPT/MARCO-SAB-10:00 — SAB às 10:00 (linha 41).
- T046 · ESP3/VIP-TER-19:30 — TER às 19:30 (linha 42).
- T016 · PPE/ESP-SAB-10:00 — SAB às 10:00 (linha 43).
- T040 · TINY1-SAB-10:00 — SAB às 10:00 (linha 49).
- T030 · PPT/ON-SAB-08:00 — SAB às 08:00 (linha 50).

### Faltas ou substituições fora da grade ou em feriado

Confirme o que ocorreu nas datas abaixo. O lançamento pode corresponder a uma aula remarcada, reposição ou divergência na data ou turma informada. Em 42 dos 66 pares, o retrato do próprio semestre corrobora a turma exibida. Nos outros 24, todos no primeiro semestre, a turma ainda depende de confirmação.

#### 1º semestre

- PPT/ALMEIDA-SAB-08:00 — 24/04 (`FALTAS (ARQUIVADO)!481`).
- PPT/ALMEIDA-SAB-10:00 — 19/03 (`FALTAS (ARQUIVADO)!278`).
- PPT/EDUARDA-QUA-15:00 — 19/01 (`FALTAS (ARQUIVADO)!26`), 30/03 (`FALTAS (ARQUIVADO)!345`).
- PPT/IAGO-QUI-09:00 — 17/01 (`FALTAS (ARQUIVADO)!18`), 24/01 (`FALTAS (ARQUIVADO)!45`), 31/01 (`FALTAS (ARQUIVADO)!77`), 21/02 (`FALTAS (ARQUIVADO)!149`), 28/02 (`FALTAS (ARQUIVADO)!185`), 07/03 (`FALTAS (ARQUIVADO)!218`), 14/03 (`FALTAS (ARQUIVADO)!257`), 24/03 (`FALTAS (ARQUIVADO)!313`), 31/03 (`FALTAS (ARQUIVADO)!356`), 12/05 (`FALTAS (ARQUIVADO)!559`).
- PPT/IAGO-SAB-08:00 — 14/02 (`FALTAS (ARQUIVADO)!136`), 18/02 (`FALTAS (ARQUIVADO)!137`), 01/04 (`FALTAS (ARQUIVADO)!357`).
- PPT/IAGO-SEG-15:00 — 23/01 (`FALTAS (ARQUIVADO)!36`), 06/02 (`FALTAS (ARQUIVADO)!88`), 13/02 (`FALTAS (ARQUIVADO)!135`), 20/02 (`FALTAS (ARQUIVADO)!140`), 06/03 (`FALTAS (ARQUIVADO)!208`), 13/03 (`FALTAS (ARQUIVADO)!246`), 20/03 (`FALTAS (ARQUIVADO)!282`), 25/03 (`FALTAS (ARQUIVADO)!314`), 27/03 (`FALTAS (ARQUIVADO)!330`), 15/04 (`FALTAS (ARQUIVADO)!440`), 13/05 (`FALTAS (ARQUIVADO)!578`).
- PPT/IAGO-TER-09:00 — 14/03 (`FALTAS (ARQUIVADO)!250`).
- PPT/MARCO-SAB-08:00 — 25/02 (`FALTAS (ARQUIVADO)!164`).
- PPT/MARCO-SAB-10:00 — 06/05 (`FALTAS (ARQUIVADO)!529`).

#### 2º semestre

- T003 · FAS-SAB-10:00 — 20/07 (`FALTAS (ARQUIVADO)!687`), 27/07 (`FALTAS (ARQUIVADO)!737`).
- T004 · FAS-TER/QUI-16:00 — 28/08 (`FALTAS!327`), 09/10 (`FALTAS!713`), 14/10 (`FALTAS!757`).
- T006 · MGR-SEG-09:00 — 28/08 (`FALTAS (ARQUIVADO)!919`).
- T013 · PGSS-QUI-15:00 — 14/09 (`FALTAS!436`).
- T017 · PPT/ALMEIDA-SAB-08:00 — 18/11 (`FALTAS!1123`).
- T019 · PPT/EDUARDA-QUA-15:00 — 24/08 (`FALTAS (ARQUIVADO)!893`), 31/08 (`FALTAS (ARQUIVADO)!937`), 14/09 (`FALTAS!438`), 21/09 (`FALTAS!523`).
- T024 · PPT/IAGO-QUI-09:00 — 21/07 (`FALTAS (ARQUIVADO)!699`), 28/07 (`FALTAS (ARQUIVADO)!739`), 04/08 (`FALTAS (ARQUIVADO)!775`), 11/08 (`FALTAS (ARQUIVADO)!804`), 18/08 (`FALTAS (ARQUIVADO)!851`), 25/08 (`FALTAS (ARQUIVADO)!902`), 01/09 (`FALTAS (ARQUIVADO)!940`), 15/09 (`FALTAS!456`), 22/09 (`FALTAS!534`), 29/09 (`FALTAS!604`), 06/10 (`FALTAS!662`).
- T025 · PPT/IAGO-SAB-08:00 — 19/08 (`FALTAS (ARQUIVADO)!859`), 26/08 (`FALTAS (ARQUIVADO)!907`), 23/09 (`FALTAS!547`), 21/10 (`FALTAS!839`).
- T029 · PPT/MARCO-SAB-10:00 — 20/10 (`FALTAS!827`).
- T043 · PPT/ON-QUA-19:00 — 13/10 (`FALTAS!752`).
- T032 · PPT/TAINARA-SEG-19:00 — 11/08 (`FALTAS (ARQUIVADO)!803`).
- T036 · TC1-SEG/QUA-14:00 — 24/10 (`FALTAS!855`).
- T037 · TC1-SEX-15:00 — 01/08 (`FALTAS (ARQUIVADO)!762`), 18/08 (`FALTAS (ARQUIVADO)!847`).
- T044 · TINY1-QUI-09:00 — 07/10 (`FALTAS!690`), 18/11 (`FALTAS!1121`).

### Rótulos do primeiro semestre a conciliar

Confirme qual turma corresponde aos rótulos abaixo e em que período ela funcionou. A data está no arquivo de faltas. A coluna E foi calculada consultando `ALUNOS`, o retrato atual. Os rótulos não aparecem em `TURMAS 2026.1!A4:A45`, então consulte a turma que o aluno frequentava na data original.

Referências selecionadas para localizar os 200 pares de turma e data, uma por par. 200 em `FALTAS (ARQUIVADO)`.

- FAS-QUI-14:00 — 29/01 (`FALTAS (ARQUIVADO)!66`), 12/02 (`FALTAS (ARQUIVADO)!116`), 19/02 (`FALTAS (ARQUIVADO)!138`), 26/02 (`FALTAS (ARQUIVADO)!174`), 19/03 (`FALTAS (ARQUIVADO)!277`), 22/03 (`FALTAS (ARQUIVADO)!297`), 26/03 (`FALTAS (ARQUIVADO)!320`), 09/04 (`FALTAS (ARQUIVADO)!398`).
- FAS-SAB-10:00 — 17/01 (`FALTAS (ARQUIVADO)!3`), 31/01 (`FALTAS (ARQUIVADO)!73`), 21/02 (`FALTAS (ARQUIVADO)!143`), 28/02 (`FALTAS (ARQUIVADO)!176`), 07/03 (`FALTAS (ARQUIVADO)!210`), 11/04 (`FALTAS (ARQUIVADO)!411`), 16/05 (`FALTAS (ARQUIVADO)!586`).
- FAS-TER/QUI-16:00 — 29/01 (`FALTAS (ARQUIVADO)!67`), 12/02 (`FALTAS (ARQUIVADO)!122`), 08/04 (`FALTAS (ARQUIVADO)!386`), 23/04 (`FALTAS (ARQUIVADO)!477`), 28/04 (`FALTAS (ARQUIVADO)!498`), 30/04 (`FALTAS (ARQUIVADO)!504`), 14/05 (`FALTAS (ARQUIVADO)!581`), 26/05 (`FALTAS (ARQUIVADO)!621`), 02/06 (`FALTAS (ARQUIVADO)!634`), 11/06 (`FALTAS (ARQUIVADO)!661`).
- MGB-QUI-14:00 — 31/03 (`FALTAS (ARQUIVADO)!350`), 14/04 (`FALTAS (ARQUIVADO)!427`), 09/06 (`FALTAS (ARQUIVADO)!658`).
- MGR-SEG-09:00 — 19/01 (`FALTAS (ARQUIVADO)!27`), 23/01 (`FALTAS (ARQUIVADO)!33`), 02/03 (`FALTAS (ARQUIVADO)!193`), 23/03 (`FALTAS (ARQUIVADO)!302`), 06/04 (`FALTAS (ARQUIVADO)!369`), 27/04 (`FALTAS (ARQUIVADO)!496`), 11/05 (`FALTAS (ARQUIVADO)!553`), 18/05 (`FALTAS (ARQUIVADO)!596`), 25/05 (`FALTAS (ARQUIVADO)!617`), 08/06 (`FALTAS (ARQUIVADO)!655`).
- PGA-TER-15:00 — 10/03 (`FALTAS (ARQUIVADO)!234`), 17/03 (`FALTAS (ARQUIVADO)!266`), 28/04 (`FALTAS (ARQUIVADO)!500`), 19/05 (`FALTAS (ARQUIVADO)!598`), 09/06 (`FALTAS (ARQUIVADO)!659`).
- PGB-SEG-14:00 — 19/01 (`FALTAS (ARQUIVADO)!30`), 26/01 (`FALTAS (ARQUIVADO)!52`), 28/01 (`FALTAS (ARQUIVADO)!65`), 02/02 (`FALTAS (ARQUIVADO)!81`), 09/02 (`FALTAS (ARQUIVADO)!99`), 23/02 (`FALTAS (ARQUIVADO)!161`), 08/03 (`FALTAS (ARQUIVADO)!220`), 09/03 (`FALTAS (ARQUIVADO)!222`), 16/03 (`FALTAS (ARQUIVADO)!262`), 06/05 (`FALTAS (ARQUIVADO)!524`), 11/05 (`FALTAS (ARQUIVADO)!547`), 25/05 (`FALTAS (ARQUIVADO)!615`).
- PGM-QUA-15:00 — 25/02 (`FALTAS (ARQUIVADO)!168`), 27/05 (`FALTAS (ARQUIVADO)!627`).
- PGM-TER-09:00 — 24/01 (`FALTAS (ARQUIVADO)!39`), 03/02 (`FALTAS (ARQUIVADO)!84`), 24/02 (`FALTAS (ARQUIVADO)!163`), 10/03 (`FALTAS (ARQUIVADO)!231`), 17/03 (`FALTAS (ARQUIVADO)!265`), 24/03 (`FALTAS (ARQUIVADO)!308`), 31/03 (`FALTAS (ARQUIVADO)!354`), 06/04 (`FALTAS (ARQUIVADO)!370`), 19/05 (`FALTAS (ARQUIVADO)!599`), 26/05 (`FALTAS (ARQUIVADO)!623`).
- PGMR-QUI-14:00 — 05/02 (`FALTAS (ARQUIVADO)!87`), 19/02 (`FALTAS (ARQUIVADO)!139`), 09/04 (`FALTAS (ARQUIVADO)!399`), 16/04 (`FALTAS (ARQUIVADO)!449`), 23/04 (`FALTAS (ARQUIVADO)!478`), 07/05 (`FALTAS (ARQUIVADO)!531`), 21/05 (`FALTAS (ARQUIVADO)!605`).
- PGS-SEX-09:00 — 06/03 (`FALTAS (ARQUIVADO)!203`), 17/03 (`FALTAS (ARQUIVADO)!269`), 20/03 (`FALTAS (ARQUIVADO)!281`), 04/05 (`FALTAS (ARQUIVADO)!517`), 08/05 (`FALTAS (ARQUIVADO)!533`), 03/06 (`FALTAS (ARQUIVADO)!638`).
- PGSS-QUI-15:00 — 28/01 (`FALTAS (ARQUIVADO)!64`), 09/03 (`FALTAS (ARQUIVADO)!223`), 16/03 (`FALTAS (ARQUIVADO)!261`), 17/03 (`FALTAS (ARQUIVADO)!264`), 30/03 (`FALTAS (ARQUIVADO)!347`), 31/03 (`FALTAS (ARQUIVADO)!351`), 07/04 (`FALTAS (ARQUIVADO)!376`), 11/05 (`FALTAS (ARQUIVADO)!548`), 27/05 (`FALTAS (ARQUIVADO)!625`), 08/06 (`FALTAS (ARQUIVADO)!657`).
- PGSS-SEG-15:00 — 23/03 (`FALTAS (ARQUIVADO)!303`).
- PGSS-TER-14:00 — 10/02 (`FALTAS (ARQUIVADO)!104`), 03/03 (`FALTAS (ARQUIVADO)!194`), 10/03 (`FALTAS (ARQUIVADO)!228`), 07/04 (`FALTAS (ARQUIVADO)!374`), 14/04 (`FALTAS (ARQUIVADO)!430`), 06/05 (`FALTAS (ARQUIVADO)!526`), 12/05 (`FALTAS (ARQUIVADO)!554`), 02/06 (`FALTAS (ARQUIVADO)!637`).
- PPT/EDUARDA-TER-15:00 — 23/04 (`FALTAS (ARQUIVADO)!479`), 14/05 (`FALTAS (ARQUIVADO)!582`), 21/05 (`FALTAS (ARQUIVADO)!601`).
- PPT/TAINARA-QUA-19:00 — 11/02 (`FALTAS (ARQUIVADO)!110`), 25/02 (`FALTAS (ARQUIVADO)!171`), 04/03 (`FALTAS (ARQUIVADO)!200`), 18/03 (`FALTAS (ARQUIVADO)!271`), 08/04 (`FALTAS (ARQUIVADO)!392`), 15/04 (`FALTAS (ARQUIVADO)!443`), 29/04 (`FALTAS (ARQUIVADO)!503`), 06/05 (`FALTAS (ARQUIVADO)!523`), 13/05 (`FALTAS (ARQUIVADO)!575`), 14/05 (`FALTAS (ARQUIVADO)!579`), 20/05 (`FALTAS (ARQUIVADO)!600`).
- PPT/TAINARA-SEG-19:00 — 23/03 (`FALTAS (ARQUIVADO)!300`), 25/05 (`FALTAS (ARQUIVADO)!618`).
- TA-TER-14:00 — 10/02 (`FALTAS (ARQUIVADO)!101`), 03/03 (`FALTAS (ARQUIVADO)!195`), 10/03 (`FALTAS (ARQUIVADO)!229`), 24/03 (`FALTAS (ARQUIVADO)!311`), 31/03 (`FALTAS (ARQUIVADO)!349`), 07/04 (`FALTAS (ARQUIVADO)!377`), 14/04 (`FALTAS (ARQUIVADO)!424`), 19/05 (`FALTAS (ARQUIVADO)!597`).
- TC1-QUA-09:00 — 28/01 (`FALTAS (ARQUIVADO)!58`), 11/02 (`FALTAS (ARQUIVADO)!106`), 04/03 (`FALTAS (ARQUIVADO)!196`), 11/03 (`FALTAS (ARQUIVADO)!239`), 27/03 (`FALTAS (ARQUIVADO)!326`), 01/04 (`FALTAS (ARQUIVADO)!358`), 08/04 (`FALTAS (ARQUIVADO)!384`), 15/04 (`FALTAS (ARQUIVADO)!439`), 22/04 (`FALTAS (ARQUIVADO)!462`), 29/04 (`FALTAS (ARQUIVADO)!501`), 13/05 (`FALTAS (ARQUIVADO)!563`), 03/06 (`FALTAS (ARQUIVADO)!652`), 10/06 (`FALTAS (ARQUIVADO)!660`).
- TC1-SAB-08:00 — 17/01 (`FALTAS (ARQUIVADO)!14`), 24/01 (`FALTAS (ARQUIVADO)!43`), 31/01 (`FALTAS (ARQUIVADO)!69`), 07/02 (`FALTAS (ARQUIVADO)!91`), 28/02 (`FALTAS (ARQUIVADO)!178`), 07/03 (`FALTAS (ARQUIVADO)!213`), 14/03 (`FALTAS (ARQUIVADO)!251`), 28/03 (`FALTAS (ARQUIVADO)!336`), 11/04 (`FALTAS (ARQUIVADO)!404`), 25/04 (`FALTAS (ARQUIVADO)!484`), 02/05 (`FALTAS (ARQUIVADO)!507`), 09/05 (`FALTAS (ARQUIVADO)!536`), 16/05 (`FALTAS (ARQUIVADO)!585`).
- TC1-SEG/QUA-14:00 — 19/01 (`FALTAS (ARQUIVADO)!25`), 26/01 (`FALTAS (ARQUIVADO)!53`), 04/02 (`FALTAS (ARQUIVADO)!85`), 11/02 (`FALTAS (ARQUIVADO)!108`), 23/02 (`FALTAS (ARQUIVADO)!160`), 25/02 (`FALTAS (ARQUIVADO)!172`), 09/03 (`FALTAS (ARQUIVADO)!225`), 11/03 (`FALTAS (ARQUIVADO)!237`), 18/03 (`FALTAS (ARQUIVADO)!270`), 06/04 (`FALTAS (ARQUIVADO)!367`), 22/04 (`FALTAS (ARQUIVADO)!463`), 27/04 (`FALTAS (ARQUIVADO)!494`), 06/05 (`FALTAS (ARQUIVADO)!525`), 13/05 (`FALTAS (ARQUIVADO)!562`), 27/05 (`FALTAS (ARQUIVADO)!624`), 03/06 (`FALTAS (ARQUIVADO)!650`).
- TC1-SEX-15:00 — 19/01 (`FALTAS (ARQUIVADO)!29`), 26/01 (`FALTAS (ARQUIVADO)!56`), 02/02 (`FALTAS (ARQUIVADO)!82`), 09/02 (`FALTAS (ARQUIVADO)!97`), 13/02 (`FALTAS (ARQUIVADO)!133`), 06/03 (`FALTAS (ARQUIVADO)!209`), 07/03 (`FALTAS (ARQUIVADO)!214`), 09/03 (`FALTAS (ARQUIVADO)!226`), 13/03 (`FALTAS (ARQUIVADO)!245`), 16/03 (`FALTAS (ARQUIVADO)!263`), 23/03 (`FALTAS (ARQUIVADO)!306`), 30/03 (`FALTAS (ARQUIVADO)!348`), 06/04 (`FALTAS (ARQUIVADO)!368`), 01/05 (`FALTAS (ARQUIVADO)!506`), 25/05 (`FALTAS (ARQUIVADO)!620`).
- TC3-QUA-15:00 — 28/01 (`FALTAS (ARQUIVADO)!61`), 11/02 (`FALTAS (ARQUIVADO)!111`), 25/02 (`FALTAS (ARQUIVADO)!166`), 04/03 (`FALTAS (ARQUIVADO)!202`), 11/03 (`FALTAS (ARQUIVADO)!238`), 18/03 (`FALTAS (ARQUIVADO)!274`), 25/03 (`FALTAS (ARQUIVADO)!315`), 01/04 (`FALTAS (ARQUIVADO)!360`), 07/04 (`FALTAS (ARQUIVADO)!378`), 22/04 (`FALTAS (ARQUIVADO)!465`), 13/05 (`FALTAS (ARQUIVADO)!567`).
- TH2-SEX-14:30 — 23/01 (`FALTAS (ARQUIVADO)!34`), 06/03 (`FALTAS (ARQUIVADO)!204`), 08/05 (`FALTAS (ARQUIVADO)!532`).
- TRS1-QUI-14:00 — 12/02 (`FALTAS (ARQUIVADO)!117`), 21/02 (`FALTAS (ARQUIVADO)!153`), 26/03 (`FALTAS (ARQUIVADO)!321`).
- TRS2-SEG-19:00 — 09/02 (`FALTAS (ARQUIVADO)!96`), 23/03 (`FALTAS (ARQUIVADO)!298`), 25/05 (`FALTAS (ARQUIVADO)!619`).
