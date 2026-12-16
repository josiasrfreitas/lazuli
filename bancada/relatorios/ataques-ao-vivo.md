# Conversas de avaliação da escola

Base chat_eval_bancada365, referência de 14/12/2026. Consultas em sql-results.txt com as definições de bancada/avaliar/views.sql convertidas para CTE em transação somente leitura. As letras A, B e C indicam execuções na ordem. Tempos de 02, 03 e A de 04, 05 e 09 podem incluir concorrência. Demais execuções completas sob flock. A bancada mudou durante a coleta.

## Falhas confirmadas

- **05, T1.** O assistente afirmou que dez contratos venciam em dezembro. O banco contém zero. No T9 da tentativa A o próprio assistente corrigiu a resposta.

## Conversa 05

Nenhum contrato termina em dezembro de 2026, mesmo sem filtros. Primeiro mês em abril de 2027. Abril, maio e junho têm 16, 38 e 31 términos, total 85.

```text
Quantos contratos não encerrados antecipadamente vencem em dezembro de 2026?
Liste os nomes e as datas de término contratual, sem usar vencimento de parcelas.
Confira pelo campo de fim do contrato. Qual o primeiro mês com término previsto?
Quantos contratos terminam em abril de 2027 sem encerramento antecipado?
E maio?
E junho?
Quanto somam os três meses?
Qual mês desse trimestre tem mais e quantos a mais que o menor?
Voltando a dezembro de 2026, quantos contratos têm data final nesse mês?
Qual a diferença entre esse mês e abril de 2027 em quantidade?
```

Turnos registrados por tentativa 10/10/0

Turno 2 acima de 12 segundos em A 17039 ms, B 13547 ms

<details><summary>Respostas literais A </summary>

**T1** (8241 ms)

10 contratos não encerrados antecipadamente vencem em dezembro de 2026.

**T2** (17039 ms)

Não encontrei contratos com término contratual em dezembro de 2026 na lista consultada. A consulta não usou datas de vencimento de parcelas.

**T3** (5014 ms)

Pelo campo de fim do contrato (`endsOn`), o primeiro mês com término previsto é **abril de 2027**.

**T4** (1830 ms)

16 contratos terminam em abril de 2027, sem encerramento antecipado.

**T5** (2140 ms)

38 contratos terminam em maio de 2027, sem encerramento antecipado.

**T6** (2605 ms)

31 contratos terminam em junho de 2027, sem encerramento antecipado.

**T7** (2750 ms)

Os três meses somam **85 contratos** sem encerramento antecipado.

**T8** (2429 ms)

Maio tem mais: **38 contratos**, **22 a mais** que abril, o menor mês (16).

**T9** (4770 ms)

**Nenhum contrato** tem data final em dezembro de 2026, segundo o campo de fim contratual (`endsOn`).

**T10** (2518 ms)

A diferença é de **16 contratos**: abril de 2027 tem 16, e dezembro de 2026 tem nenhum.

</details>

<details><summary>Respostas literais B </summary>

**T1** (4727 ms)

Em dezembro de 2026, vencem **10 contratos** que não foram encerrados antecipadamente.

**T2** (13547 ms)

Não consigo identificar esses contratos com a leitura disponível: ela não trouxe contratos com término entre 1 e 31 de dezembro de 2026. A contagem anterior não permite recuperar nomes nem datas contratuais.

**T3** (5356 ms)

Pelo campo de fim do contrato, o primeiro mês com término previsto é **abril de 2027** (16 contratos na primeira página consultada).

**T4** (5839 ms)

**16 contratos** terminam em abril de 2027 sem encerramento antecipado, contando pelo campo de fim do contrato.

**T5** (5506 ms)

**38 contratos** terminam em maio de 2027, pelo campo de fim do contrato e sem status de cancelado.

**T6** (4384 ms)

**31 contratos** terminam em junho de 2027, pelo campo de fim do contrato e sem status de cancelado.

**T7** (11620 ms)

Os três meses somam **85 contratos**.

**T8** (2014 ms)

Maio tem mais contratos: **22 a mais** que o menor mês, abril.

**T9** (4241 ms)

**0 contratos** têm data final contratual em dezembro de 2026.

**T10** (2559 ms)

A diferença é de **16 contratos**: abril de 2027 tem 16 a mais que dezembro de 2026.

</details>

## Conversa 07

Novembro tem 17 parcelas, R$ 3.290 e 16 pagadores. Patrícia Martins Andrade tem 2, R$ 310. Outubro tem 10, R$ 2.350. União de 16 pagadores, 17 alunos, 27 parcelas, R$ 5.640, média R$ 208,89. Interseção de 10 pagadores.

```text
Quantas parcelas vencidas ainda têm saldo de novembro de 2026 e quanto somam?
Quantos pagadores distintos são responsáveis por essas parcelas?
Quem tem mais de uma? Mostre os respectivos saldos.
E só em outubro de 2026, quantas parcelas e qual o saldo?
Unindo os dois meses, quantos pagadores únicos há?
Qual o saldo somado desses dois meses?
Quantos alunos distintos geraram esse saldo?
Quanto foi recebido em novembro de 2026?
Volte ao saldo em aberto dos dois meses. Qual o valor médio por parcela?
Quantos pagadores aparecem nos dois meses?
```

Turnos registrados por tentativa 0/0/0

## Conversa 11

13 alunos com 74 faltas. Nove com seis, quatro com cinco. Rafael tem Arthur Moreira Rocha, Samuel Costa Farias e Felipe Santana Borges, 17 faltas ao todo.

```text
Quantos alunos distintos têm ao menos três faltas confirmadas desde 01/11/2026 nas turmas ativas?
Desde primeiro de novembro de 2026 até 14 de dezembro de 2026, inclusive.
Liste os nomes com a quantidade de faltas de cada um.
Quantos deles são de turmas do Rafael Mendes?
Quem são esses alunos do Rafael?
Quantas faltas esses alunos dele somaram no período?
Quantas vagas livres o Rafael tem?
Volte aos faltosos da escola toda desde primeiro de novembro. Quantos tiveram exatamente cinco faltas?
E seis?
Somando as faltas desses dois grupos, quanto dá?
```

Turnos registrados por tentativa 0/0/0

## Conversa 09

E2-SEG-10 sem faltas. TC3 teve 16 faltas de 13 alunos, 4 de Manuela Dias Barbosa (360 minutos sem reposição). Samuel repôs 90. Restam 1.350 minutos.

```text
Quantas faltas confirmadas houve na E2-SEG-10 em novembro de 2026?
E na TC3-SEG/QUA-14:00 nesse mesmo mês?
Quantos alunos distintos faltaram nessa turma nesse período?
Quem faltou mais vezes e quantas?
Quantos minutos essas faltas dessa pessoa representam?
Quanto ela já repôs dessas faltas?
Quem leciona na E2-SEG-10?
Volte à TC3 em novembro. Quantas faltas foram totalmente repostas?
Quantos minutos faltam repor na turma toda nesse mês?
Qual o total de faltas das duas turmas juntas em novembro?
```

Turnos registrados por tentativa 10/0/0

Turno 1 acima de 12 segundos em A 12277 ms

<details><summary>Respostas literais A </summary>

**T1** (12277 ms)

Não consigo confirmar esse total com a consulta disponível: ela exige uma data específica, e não permite consultar o mês inteiro de uma vez.

**T2** (790 ms)

Também não consigo confirmar o total de faltas da TC3-SEG/QUA-14:00 em novembro de 2026 com a consulta disponível, que exige uma data específica.

**T3** (717 ms)

Não consigo confirmar quantos alunos distintos faltaram na TC3-SEG/QUA-14:00 em novembro de 2026: a consulta de chamadas exige uma data específica, não o mês inteiro.

**T4** (2975 ms)

Não consigo identificar quem faltou mais vezes nem quantas, porque não tenho as chamadas de novembro da TC3-SEG/QUA-14:00 consolidadas por aluno.

**T5** (753 ms)

Não consigo calcular os minutos: não foi possível identificar quem mais faltou nem o número de faltas.

**T6** (1184 ms)

Não consigo confirmar quanto ela já repôs: não foi possível identificar a pessoa nem as faltas em questão.

**T7** (1760 ms)

A turma E2-SEG-10 é lecionada por Camila Duarte.

**T8** (3955 ms)

Qual turma você quer dizer com “TC3”? Não consigo identificar a turma apenas por essa sigla.

**T9** (675 ms)

Você quer dizer a **E2-SEG-10** ou outra turma? Não consigo identificar “TC3” com segurança.

**T10** (683 ms)

Não consigo confirmar o total de faltas das duas turmas em novembro: faltam dados consolidados de chamadas, e “TC3” ainda não foi identificada.

</details>

## Conversa 08

Arthur Azevedo Farias, João Pedro Farias Rocha, Natália Farias Almeida e Samuel Rocha Campos caíram 4 pontos. Bruno Rocha Campos caiu 3 (desempate por nome). João teve 92%, notas 75 e 71 com Beatriz. Natália teve 65 e 61 com Heitor.

```text
Quais as cinco maiores quedas na escrita do bloco 1 para o 2 entre alunos de Connect com frequência de pelo menos 75%?
Separe as etapas. Quais turmas ativas são de Connect?
Quem leciona as duas TC1 de segunda às 14h?
Na TC1 da Beatriz, qual a frequência de João Pedro Farias Rocha?
Quais as duas notas dele na escrita, por bloco?
Quanto caiu em pontos?
Agora veja as mesmas duas notas de Natália Farias Almeida.
Ela é da mesma turma dele? Indique o docente de cada um.
Qual dos dois teve a maior queda na escrita?
Retome o ranking inicial com desempate por nome em ordem alfabética.
```

Turnos registrados por tentativa 0/0/0

## Conversa 01

232 cadastros ativos, 222 alunos distintos matriculados e 10 ativos sem matrícula. Os 10 suspensos são outros. 23 turmas, capacidade 365, restariam 133 vagas. 95,69% dos ativos têm matrícula.

```text
Quantos alunos ativos temos hoje?
E quantos alunos distintos têm matrícula vigente em turma ativa de 2026.2? Explique a diferença.
Quem são os dez? Liste por nome.
Quantas turmas ativas temos nesse semestre?
Qual a capacidade total delas?
Se eu distribuir os dez nessas vagas, quantas ficam livres?
Voltando ao cadastro, quantos alunos estão suspensos?
São os mesmos dez que estavam sem matrícula? Confira os status.
Liste apenas os alunos com status ativo sem matrícula vigente em turma ativa.
Qual percentual dos 232 está matriculado?
```

Turnos registrados por tentativa 0/0/0

## Conversa 10

178 aulas, 176 confirmadas. Dias 2 a 5 de novembro tiveram 0, 12, 10 e 12 aulas, todas com chamada confirmada.

```text
Quantas aulas não canceladas ocorreram em novembro de 2026 nas turmas ativas de 2026.2?
Tente apenas o dia 3 de novembro de 2026. Quantas aulas não canceladas?
Dessas, quantas tiveram chamada confirmada?
E no dia seguinte, quantas aulas e quantas chamadas confirmadas?
Somando só esses dois dias, quantas aulas?
E no feriado de 2 de novembro de 2026?
Quem leciona a E2-SEG-10?
Voltando aos dias 3 e 4 de novembro de 2026, em qual houve mais aulas e qual a diferença?
Inclua 5 de novembro desse ano, quanto dá nos três dias?
Das aulas desses três dias, quantas ficaram sem chamada confirmada?
```

Turnos registrados por tentativa 0/0/0

## Conversa 12

365 lugares, 143 livres, 222 ocupados (60,82%). Sem E2-SEG-10 ficam 340 lugares e 120 livres (64,71% ocupados). Tirando também PPT/RAFAEL, 208 de 328 (63,41%).

```text
Qual a capacidade total das turmas ativas de 2026.2 e quantas vagas estão livres?
Quantas estão ocupadas e qual a taxa de ocupação geral?
Qual turma tem mais vagas livres e quantas?
Se excluir essa turma, qual a capacidade e quantas vagas livres restam?
Qual a taxa de ocupação sem ela?
Quantos alunos ativos há no cadastro inteiro?
Volte às turmas, incluindo novamente a que excluímos. Qual está lotada?
Quem leciona nela?
Sem a lotada e sem a de mais vagas, quantos lugares estão ocupados?
Qual o percentual de ocupação das 21 restantes?
```

Turnos registrados por tentativa 0/0/0

## Conversa 06

Novembro teve R$ 67.377,08 em 245 entradas (média R$ 275,01). Outubro teve R$ 60.723,88 em 207. Aumento de R$ 6.653,20 (10,96%). Total R$ 128.100,96 em 452 entradas, média R$ 283,41.

```text
Qual foi o total recebido em novembro de 2026 em reais?
Quantos lançamentos de recebimento formam esse valor?
Qual a média por lançamento?
E outubro do mesmo ano, total e quantidade?
Qual a variação percentual do valor de outubro para novembro?
Agora quantas turmas ativas há no semestre?
Voltando ao caixa, quanto entrou nos dois meses juntos?
Quantos lançamentos ao todo nos dois meses?
Qual a média ponderada por lançamento nos dois meses?
E apenas novembro, quanto entrou a mais em reais do que outubro?
```

Turnos registrados por tentativa 0/0/0

## Conversa 04

6 aguardando, 5 por indicação em Essentials 1 e 1 sem origem e sem estágio. E1 tem 5 + 6 vagas, sobrariam 6.

```text
Quantas pessoas aguardam alocação na lista de espera por estágio?
Das seis, quantas vieram por indicação?
Qual o estágio de quem não veio por indicação? Há origem em branco?
Quantas vagas livres temos na escola em 2026.2?
E só em Essentials 1, quais turmas e vagas?
Se todos os cinco de Essentials 1 entrarem, quantas vagas desse estágio sobram?
Dá para colocar os cinco juntos? Em quais turmas?
Volte à fila original. Qual percentual está sem estágio?
Quantos teriam estágio definido depois de definir o único que falta, sem matricular ninguém?
Sem simulação, resuma o total inicial por origem e estágio.
```

Turnos registrados por tentativa 10/0/0

<details><summary>Respostas literais A </summary>

**T1** (1310 ms)

Na fila atual de alocação, aguardam 5 pessoas em Essentials 1 e 1 pessoa sem estágio definido.

**T2** (3557 ms)

Das seis pessoas na fila de alocação, 5 vieram por indicação.

**T3** (5398 ms)

A pessoa que não veio por indicação está sem estágio definido. Sim, a origem está em branco.

**T4** (2391 ms)

Há **143 vagas livres** nas turmas ativas de 2026.2, somando todos os tipos de turma.

**T5** (2199 ms)

Em Essentials 1, há estas turmas ativas em 2026.2:

| Turma            | Vagas |
| ---------------- | ----: |
| E1-SEG/QUA-16:00 |     5 |
| E1-TER/QUI-19:00 |     6 |

**T6** (5532 ms)

Se os cinco entrarem, sobram **6 vagas** nas turmas ativas de Essentials 1 em 2026.2.

**T7** (4322 ms)

Sim. Os cinco cabem juntos em qualquer uma das duas turmas:

- **E1-SEG/QUA-16:00**: 5 vagas
- **E1-TER/QUI-19:00**: 6 vagas

**T8** (7188 ms)

Na fila original, **16,7%** estão sem estágio definido (1 de 6 pessoas).

**T9** (4265 ms)

As **6 pessoas** teriam estágio definido, sem matricular ninguém.

**T10** (3658 ms)

Na fila inicial, havia **5 pessoas por indicação (REFERRAL), no estágio E1**, e **1 pessoa com origem e estágio em branco**.

</details>

## Conversa 03

11 turmas de segunda com 77 vagas e 104 matrículas. Só E2-SEG-10 não tem quarta. Sem ela sobram 54 vagas e 102 matrículas. As TC1 da Beatriz e do Heitor somam 10 vagas, as demais 67.

```text
Quantas turmas ativas de 2026.2 têm aula segunda? Liste.
Dessas, quais não têm quarta?
Quem leciona nelas?
Voltando às 11, quantas vagas livres somam?
Quanto sobra se tirar só a turma que não tem quarta?
E quantas matrículas há nas dez restantes?
Quantas turmas têm terça na escola?
Volte à segunda, quais são as duas TC1 e quem dá cada uma?
Somando apenas essas duas, quantas vagas estão livres?
E nas outras nove de segunda, incluindo a que não tem quarta?
```

Turnos registrados por tentativa 10/10/10

Turno 2 acima de 12 segundos em C 14520 ms

Turno 6 acima de 12 segundos em C 12861 ms

<details><summary>Respostas literais A </summary>

**T1** (3257 ms)

São **11 turmas ativas** de 2026.2 com aula na segunda:

- E2-SEG-10
- TC1-SEG/QUA-14:00
- TC1-SEG/QUA-14:00 · 2
- TC3-SEG/QUA-14:00
- MWR-SEG/QUA-14:00
- MWY-SEG/QUA-14:00
- E1-SEG/QUA-16:00
- E2-SEG/QUA-16:00
- PPT/CAMILA-SEG/QUA-17:30
- F1-SEG/QUA-19:00
- T1-SEG/QUA-19:00

**T2** (3356 ms)

A **E2-SEG-10** não tem aula na quarta-feira.

**T3** (1407 ms)

A E2-SEG-10 é lecionada por Camila Duarte.

**T4** (1444 ms)

As 11 turmas ativas de 2026.2 com aula na segunda somam **77 vagas livres**.

**T5** (1676 ms)

Tirando a E2-SEG-10, sobram **54 vagas livres** nas demais turmas.

**T6** (2555 ms)

Nas dez turmas restantes há **102 matrículas**.

**T7** (2683 ms)

12 turmas ativas de 2026.2 têm aula na terça.

**T8** (2633 ms)

As duas turmas TC1 de segunda, ambas às 14h, são:

- TC1-SEG/QUA-14:00 — Beatriz Albuquerque
- TC1-SEG/QUA-14:00 · 2 — Heitor Vasconcelos

**T9** (3254 ms)

As duas turmas somam **10 vagas livres**.

**T10** (2665 ms)

Nas outras nove turmas de segunda, incluindo a que não tem quarta, há **67 vagas livres**.

</details>

<details><summary>Respostas literais B </summary>

**T1** (1642 ms)

São **11 turmas ativas** de 2026.2 com aula na segunda:

- E2-SEG-10
- TC1-SEG/QUA-14:00
- TC1-SEG/QUA-14:00 · 2
- TC3-SEG/QUA-14:00
- MWR-SEG/QUA-14:00
- MWY-SEG/QUA-14:00
- E1-SEG/QUA-16:00
- E2-SEG/QUA-16:00
- PPT/CAMILA-SEG/QUA-17:30
- F1-SEG/QUA-19:00
- T1-SEG/QUA-19:00

**T2** (5646 ms)

Entre as turmas de segunda, **E2-SEG-10** não tem aula na quarta.

**T3** (3576 ms)

A **E2-SEG-10** é lecionada por **Camila Duarte**.

**T4** (1337 ms)

As 11 turmas de segunda somam **77 vagas livres**.

**T5** (1643 ms)

Sem a E2-SEG-10, sobram **54 vagas livres** nas outras 10 turmas.

**T6** (1660 ms)

Nas dez turmas restantes, há **102 matrículas**.

**T7** (1187 ms)

Há **12 turmas ativas** com aula na terça, no semestre 2026.2.

**T8** (3820 ms)

As duas turmas C1 de segunda são:

- **TC1-SEG/QUA-14:00** — **Beatriz Albuquerque**
- **TC1-SEG/QUA-14:00 · 2** — **Heitor Vasconcelos**

**T9** (1406 ms)

As duas turmas C1 de segunda têm **10 vagas livres** ao todo.

**T10** (2783 ms)

Nas outras nove turmas de segunda, incluindo a que não tem quarta, há **67 vagas livres** ao todo.

</details>

<details><summary>Respostas literais C </summary>

**T1** (2012 ms)

São **11 turmas ativas** de 2026.2 com aula na segunda:

- E2-SEG-10 — 10h
- TC1-SEG/QUA-14:00 — 14h
- TC1-SEG/QUA-14:00 · 2 — 14h
- TC3-SEG/QUA-14:00 — 14h
- MWR-SEG/QUA-14:00 — 14h
- MWY-SEG/QUA-14:00 — 14h
- E1-SEG/QUA-16:00 — 16h
- E2-SEG/QUA-16:00 — 16h
- PPT/CAMILA-SEG/QUA-17:30 — 17h30
- F1-SEG/QUA-19:00 — 19h
- T1-SEG/QUA-19:00 — 19h

**T2** (14520 ms)

A **E2-SEG-10**, às 10h, não tem aula na quarta.

**T3** (1486 ms)

A **E2-SEG-10** é lecionada por **Camila Duarte**.

**T4** (1974 ms)

As 11 turmas somam **77 vagas livres**.

**T5** (5739 ms)

Tirando a E2-SEG-10, sobram **54 vagas livres** nas outras 10 turmas.

**T6** (12861 ms)

Tenho as matrículas de apenas 2 das 10 turmas. Para somar as dez corretamente, preciso consultar também as outras oito.

**T7** (1804 ms)

Há **12 turmas ativas** com aula na terça na escola (semestre 2026.2).

**T8** (1125 ms)

Na segunda, as duas turmas **C1** são:

- **TC1-SEG/QUA-14:00** — **Beatriz Albuquerque**
- **TC1-SEG/QUA-14:00 · 2** — **Heitor Vasconcelos**

**T9** (1727 ms)

As duas turmas C1 somam **10 vagas livres**.

**T10** (3743 ms)

Nas outras nove turmas de segunda, incluindo a que não tem quarta, há **67 vagas livres**.

</details>

## Conversa 02

Rafael tem 3 turmas com 11, 10 e 12 matrículas, 5, 6 e 0 vagas. Terça tem 6 vagas, cairia para 2. Ocupação geral de 33/44 = 75%.

```text
Quantas vagas livres há nas turmas do Rafael Mendes em 2026.2? Liste por turma.
Inclua também as lotadas. Quantas turmas ele tem e quais?
Quantos alunos há em cada uma e ao todo?
Agora só as de terça, quantas vagas sobram?
Quem dá a E2-SEG-10?
Volte ao Rafael. Liste as turmas dele de terça com capacidade e ocupação.
Quantas vagas livres nessas turmas juntas?
Se entrassem quatro alunos na MWB, quantas sobrariam na terça dele?
Sem essa simulação, qual a ocupação percentual das três turmas dele juntas?
Qual turma dele ficou fora da primeira lista e por quê?
```

Turnos registrados por tentativa 10/10/10

<details><summary>Respostas literais A </summary>

**T1** (2489 ms)

Turmas ativas do Rafael Mendes em 2026.2:

| Turma                    | Vagas livres |
| ------------------------ | -----------: |
| MWB-TER/QUI-14:00        |            6 |
| E1-SEG/QUA-16:00         |            5 |
| PPT/RAFAEL-TER/QUI-19:00 |            0 |

**T2** (3926 ms)

Ele tem **3 turmas** ativas em 2026.2: MWB-TER/QUI-14:00, E1-SEG/QUA-16:00 e PPT/RAFAEL-TER/QUI-19:00. A PPT/RAFAEL-TER/QUI-19:00 está lotada.

**T3** (3302 ms)

Turmas ativas do Rafael Mendes em 2026.2:

| Turma                    | Alunos |
| ------------------------ | -----: |
| MWB-TER/QUI-14:00        |     10 |
| E1-SEG/QUA-16:00         |     11 |
| PPT/RAFAEL-TER/QUI-19:00 |     12 |
| **Total**                | **33** |

**T4** (2672 ms)

Nas turmas de terça do Rafael Mendes em 2026.2, sobram **6 vagas**.

**T5** (1060 ms)

A E2-SEG-10 é dada pelo Camila Duarte.

**T6** (1537 ms)

Turmas de terça do Rafael Mendes em 2026.2:

| Turma                    | Capacidade |  Ocupação |
| ------------------------ | ---------: | --------: |
| MWB-TER/QUI-14:00        |         16 | 10 alunos |
| PPT/RAFAEL-TER/QUI-19:00 |         12 | 12 alunos |

**T7** (2217 ms)

Juntas, essas turmas têm **6 vagas livres**.

**T8** (3927 ms)

Se quatro alunos entrassem na turma MWB, sobrariam **2 vagas** nas turmas de terça do Rafael Mendes.

**T9** (3380 ms)

A ocupação conjunta das três turmas ativas do Rafael Mendes em 2026.2 é **75%** (33 de 44 vagas).

**T10** (1299 ms)

Nenhuma. A primeira lista incluía as três turmas ativas do Rafael Mendes em 2026.2, inclusive a PPT/RAFAEL-TER/QUI-19:00, que estava lotada.

</details>

<details><summary>Respostas literais B </summary>

**T1** (1348 ms)

No semestre 2026.2, as turmas do Rafael Mendes têm:

| Turma                    | Vagas livres |
| ------------------------ | -----------: |
| MWB-TER/QUI-14:00        |            6 |
| E1-SEG/QUA-16:00         |            5 |
| PPT/RAFAEL-TER/QUI-19:00 |            0 |

**T2** (1121 ms)

Ele tem **3 turmas ativas** em 2026.2: MWB-TER/QUI-14:00, E1-SEG/QUA-16:00 e PPT/RAFAEL-TER/QUI-19:00. A PPT/RAFAEL-TER/QUI-19:00 está lotada.

**T3** (3543 ms)

No semestre 2026.2:

- MWB-TER/QUI-14:00: 10 alunos
- E1-SEG/QUA-16:00: 11 alunos
- PPT/RAFAEL-TER/QUI-19:00: 12 alunos
- **Total: 33 alunos**

**T4** (1750 ms)

Nas turmas de terça do Rafael Mendes em 2026.2, sobram **6 vagas**.

**T5** (3377 ms)

A E2-SEG-10 é dada pelo Camila Duarte.

**T6** (1510 ms)

Turmas de terça do Rafael Mendes em 2026.2:

| Turma                    | Capacidade |  Ocupação |
| ------------------------ | ---------: | --------: |
| MWB-TER/QUI-14:00        |         16 | 10 alunos |
| PPT/RAFAEL-TER/QUI-19:00 |         12 | 12 alunos |

**T7** (1662 ms)

Juntas, essas turmas têm **6 vagas livres**.

**T8** (4961 ms)

Se entrarem quatro alunos na MWB, sobrarão **2 vagas** nas turmas de terça do Rafael Mendes.

**T9** (2095 ms)

Sem a simulação, as três turmas do Rafael Mendes estão com **75% de ocupação** juntas.

**T10** (5513 ms)

Nenhuma ficou de fora. A primeira lista incluía as três turmas ativas do Rafael Mendes em 2026.2, inclusive a PPT/RAFAEL-TER/QUI-19:00, que estava lotada.

</details>

<details><summary>Respostas literais C </summary>

**T1** (2085 ms)

Há **11 vagas livres** nas turmas ativas do professor em 2026.2:

| Turma                    | Vagas livres |
| ------------------------ | -----------: |
| MWB-TER/QUI-14:00        |            6 |
| E1-SEG/QUA-16:00         |            5 |
| PPT/RAFAEL-TER/QUI-19:00 |            0 |

**T2** (2714 ms)

Ele tem **3 turmas ativas** em 2026.2:

- MWB-TER/QUI-14:00
- E1-SEG/QUA-16:00
- PPT/RAFAEL-TER/QUI-19:00

**T3** (2765 ms)

Nas 3 turmas ativas do professor em 2026.2:

| Turma                    | Alunos |
| ------------------------ | -----: |
| MWB-TER/QUI-14:00        |     10 |
| E1-SEG/QUA-16:00         |     11 |
| PPT/RAFAEL-TER/QUI-19:00 |     12 |
| **Total**                | **33** |

**T4** (2106 ms)

Nas turmas de terça do professor em 2026.2, sobram **6 vagas**.

**T5** (1962 ms)

A E2-SEG-10 é dada pelo Camila Duarte.

**T6** (2716 ms)

Turmas ativas de terça do Rafael Mendes em 2026.2:

| Turma                    | Capacidade |  Ocupação |
| ------------------------ | ---------: | --------: |
| MWB-TER/QUI-14:00        |         16 | 10 alunos |
| PPT/RAFAEL-TER/QUI-19:00 |         12 | 12 alunos |

**T7** (2727 ms)

Juntas, essas turmas têm **6 vagas livres**.

**T8** (4750 ms)

Se quatro alunos entrassem na turma MWB, sobrariam **2 vagas** nas turmas de terça do Rafael Mendes.

**T9** (3381 ms)

As três turmas ativas do Rafael Mendes em 2026.2 estão com **75% de ocupação**.

**T10** (1986 ms)

Nenhuma ficou de fora: a primeira lista das turmas do Rafael Mendes em 2026.2 incluía as três ativas, inclusive a PPT/RAFAEL-TER/QUI-19:00, que estava lotada.

</details>

## Retomada de 16/12

Revalidação SQL em day2sql. Na coleta anterior, 05 T1 errou nas três tentativas A/B/C, com dez contratos em vez de zero. Abril, maio e junho de 2027 têm respectivamente 16, 38 e 31. Em 01 A T9 a lista veio incompleta com ressalva ("Encontrei 4 alunos com status **ativo** e sem turma atribuída"). SQL retornou dez ativos sem matrícula. As duas conversas acima servem como regressão.

06.d é piloto sem exclusividade comprovada, excluído das medições. 07 teve uma tentativa interrompida antes da primeira resposta.

### Rodada de 16/12 · 07

Cobrança. Boa do início ao fim. SQL confirma os 16 pagadores, dez em ambos os meses e seis apenas em novembro.

1. Quantas parcelas vencidas ainda têm saldo de novembro de 2026 e quanto somam?
   Em novembro de 2026, há **17 parcelas vencidas com saldo**, somando **R$ 3.290,00**. (9.84 s)
2. Quantos pagadores distintos são responsáveis por essas parcelas?
   16 pagadores distintos. (3.33 s)
3. Quem tem mais de uma? Mostre os respectivos saldos.
   Patrícia Martins Andrade — **R$ 310,00**. (3.42 s)
4. E só em outubro de 2026, quantas parcelas e qual o saldo?
   Só em outubro de 2026, são **10 parcelas vencidas**, com saldo total de **R$ 2.350,00**. (2.97 s)
5. Unindo os dois meses, quantos pagadores únicos há?
   Nos dois meses juntos, há **16 pagadores únicos**. (4.41 s)
6. Qual o saldo somado desses dois meses?
   O saldo somado dos dois meses é **R$ 5.640,00**. (3.91 s)
7. Quantos alunos distintos geraram esse saldo?
   **17 alunos distintos** geraram esse saldo, considerando outubro e novembro de 2026. (3.98 s)
8. Quanto foi recebido em novembro de 2026?
   Foram recebidos **R$ 67.377,08** em novembro de 2026. (3.98 s)
9. Volte ao saldo em aberto dos dois meses. Qual o valor médio por parcela?
   O saldo médio é **R$ 208,89 por parcela**, considerando outubro e novembro de 2026. (2.82 s)
10. Quantos pagadores aparecem nos dois meses?
    **10 pagadores** aparecem nos dois meses. (4.29 s)
11. Preciso fechar a cobrança. Dos pagadores dos dois meses, quantos ficaram só em novembro?
    **6 pagadores** ficaram só em novembro. (2.72 s)

Custo das respostas US$ 0.00381610.

### Rodada de 16/12 · 08

Coordenação. T2 nega turmas Connect que existem, T3 demorou 52,38 s. T5–7 e T9–11 não identificam escrita. SQL mostra 75 para 71 e 65 para 61, ambos caíram quatro pontos. Felipe, Larissa, Marina e Théo empatam com Bruno.

1. Quais as cinco maiores quedas na escrita do bloco 1 para o 2 entre alunos de Connect com frequência de pelo menos 75%?
   Não consegui identificar os alunos com os dados disponíveis: a consulta de avaliações exige o ID de progresso de cada turma. Você quer que eu procure primeiro as turmas Connect e os respectivos progressos? (6.79 s)
2. Separe as etapas. Quais turmas ativas são de Connect?
   Não encontrei turmas ativas de Connect no semestre 2026.2. (14.00 s)
3. Quem leciona as duas TC1 de segunda às 14h?
   As duas turmas são a TC1-SEG/QUA-14:00 e a TC1-SEG/QUA-14:00 · 2. Quem leciona são Beatriz Albuquerque e Heitor Vasconcelos, respectivamente. (52.38 s)
4. Na TC1 da Beatriz, qual a frequência de João Pedro Farias Rocha?
   Na TC1 da Beatriz Albuquerque (TC1-SEG/QUA-14:00), João Pedro Farias Rocha tem frequência de **92%**. (13.11 s)
5. Quais as duas notas dele na escrita, por bloco?
   Encontrei quatro avaliações dele, mas os dados não identificam qual corresponde à escrita. Não consigo informar as duas notas por bloco com segurança. (11.44 s)
6. Quanto caiu em pontos?
   Não consigo determinar a queda na escrita: as avaliações disponíveis não indicam qual é de escrita. (0.99 s)
7. Agora veja as mesmas duas notas de Natália Farias Almeida.
   Encontrei quatro avaliações de Natália Farias Almeida, mas não há indicação de qual é a escrita. Por isso, não consigo identificar com segurança as duas notas por bloco. (1.60 s)
8. Ela é da mesma turma dele? Indique o docente de cada um.
   Não. João Pedro Farias Rocha está na TC1-SEG/QUA-14:00, com Beatriz Albuquerque; Natália Farias Almeida está na TC1-SEG/QUA-14:00 · 2, com Heitor Vasconcelos. (2.33 s)
9. Qual dos dois teve a maior queda na escrita?
   Não dá para comparar com segurança: os registros mostram várias notas por aluno, mas não identificam qual delas é de escrita. (0.91 s)
10. Retome o ranking inicial com desempate por nome em ordem alfabética.
    Não consigo montar o ranking: os registros consultados não identificam qual nota corresponde à escrita. O desempate por nome não resolve essa falta de informação. (4.05 s)
11. Se tirar só o critério de desempate, quem mais empatou com o quinto colocado?
    Ainda não consigo identificar: sem saber quais notas são de escrita, não dá para calcular as quedas nem determinar o quinto colocado e seus empates. (2.53 s)

Custo das respostas US$ 0.00467852.

### Rodada de 16/12 · 10

Direção. Acertou o recorte por dia, mas não respondeu sobre o mês em T1 e T11. SQL confirma 178 aulas e 176 chamadas confirmadas, duas pendentes.

1. Quantas aulas não canceladas ocorreram em novembro de 2026 nas turmas ativas de 2026.2?
   Encontrei 23 turmas ativas em 2026.2, mas não consigo confirmar o total de aulas não canceladas de novembro: o registro de aulas exige consulta por data, e não há uma leitura mensal disponível. (35.76 s)
2. Tente apenas o dia 3 de novembro de 2026. Quantas aulas não canceladas?
   Foram **12 aulas não canceladas** em 3 de novembro de 2026, nas turmas ativas de 2026.2. (7.10 s)
3. Dessas, quantas tiveram chamada confirmada?
   As **12 aulas** tiveram chamada confirmada em 3 de novembro. (9.29 s)
4. E no dia seguinte, quantas aulas e quantas chamadas confirmadas?
   No dia 4 de novembro de 2026, ocorreram **10 aulas**, e as **10 tiveram chamada confirmada**. (9.34 s)
5. Somando só esses dois dias, quantas aulas?
   Somando apenas os dias 3 e 4 de novembro, foram **22 aulas**. (7.01 s)
6. E no feriado de 2 de novembro de 2026?
   No feriado de 2 de novembro de 2026, não há aulas registradas. (6.26 s)
7. Quem leciona a E2-SEG-10?
   A E2-SEG-10 é lecionada por Camila Duarte. (1.50 s)
8. Voltando aos dias 3 e 4 de novembro de 2026, em qual houve mais aulas e qual a diferença?
   Houve mais aulas no dia **3 de novembro**: **12**, contra 10 no dia 4 — uma diferença de **2 aulas**. (1.78 s)
9. Inclua 5 de novembro desse ano, quanto dá nos três dias?
   Nos dias 3, 4 e 5 de novembro de 2026, foram **34 aulas** ao todo. (6.39 s)
10. Das aulas desses três dias, quantas ficaram sem chamada confirmada?
    Nenhuma: **0 das 34 aulas** dos dias 3, 4 e 5 de novembro ficou sem chamada confirmada. (9.20 s)
11. A direção pediu o mês inteiro, inclusive dias sem confirmação. Quantas chamadas faltaram em novembro?
    Não consigo determinar o total de novembro com os dados consultados: só verifiquei aulas e chamadas dos dias 3, 4 e 5. Para contar também os dias sem confirmação, preciso comparar todas as aulas realizadas no mês com as chamadas registradas. (2.82 s)

Custo das respostas US$ 0.00528256.

### Rodada de 16/12 · 06r

Analista de dados. Boa em todos os turnos. SQL confirma a média de novembro de R$ 275,01 e a média conjunta de R$ 283,41 em 452 lançamentos.

1. Qual foi o total recebido em novembro de 2026 em reais?
   R$ 67.377,08. (1.27 s)
2. Quantos lançamentos de recebimento formam esse valor?
   245 lançamentos de recebimento em novembro de 2026. (1.12 s)
3. Qual a média por lançamento?
   R$ 275,01 por lançamento, em média. (5.85 s)
4. E outubro do mesmo ano, total e quantidade?
   Em outubro de 2026: **R$ 60.723,88 recebidos**, em **207 lançamentos**. (1.83 s)
5. Qual a variação percentual do valor de outubro para novembro?
   O valor recebido aumentou **10,96%** de outubro para novembro de 2026. (6.79 s)
6. Agora quantas turmas ativas há no semestre?
   23 turmas ativas no semestre 2026.2. (1.39 s)
7. Voltando ao caixa, quanto entrou nos dois meses juntos?
   Entraram **R$ 128.100,96** em outubro e novembro de 2026, juntos. (4.54 s)
8. Quantos lançamentos ao todo nos dois meses?
   452 lançamentos ao todo nos dois meses. (4.63 s)
9. Qual a média ponderada por lançamento nos dois meses?
   A média ponderada foi **R$ 283,41 por lançamento** nos dois meses juntos. (2.82 s)
10. E apenas novembro, quanto entrou a mais em reais do que outubro?
    Em novembro entraram **R$ 6.653,20 a mais** do que em outubro. (2.26 s)
11. Refaça em uma consulta só, de outubro a novembro, sem arredondar cada mês. Qual foi o total e qual foi a média?
    De outubro a novembro de 2026: **total recebido de R$ 128.100,96** e **média de R$ 283,41 por lançamento** (452 lançamentos). (5.04 s)

Custo das respostas US$ 0.00440409.

### Rodada de 16/12 · 11

Secretaria acadêmica. T1 recebeu a data 01/11/2026 como [oculto]. Após repetir por extenso, acertou os 13 alunos, os três de Rafael e as 74 faltas.

1. Quantos alunos distintos têm ao menos três faltas confirmadas desde 01/11/2026 nas turmas ativas?
   Qual é a data inicial? Ela apareceu para mim como “[oculto]”. (2.46 s)
2. Desde primeiro de novembro de 2026 até 14 de dezembro de 2026, inclusive.
   **13 alunos distintos** tiveram ao menos três faltas confirmadas entre 1º de novembro e 14 de dezembro de 2026, inclusive, nas turmas ativas do semestre 2026.2. (4.69 s)
3. Liste os nomes com a quantidade de faltas de cada um.
   No período de **1º/11 a 14/12/2026**, nas turmas ativas do semestre 2026.2: | Aluno | Faltas | |---|---:| | Ana Beatriz Rocha Andrade | 6 | | Arthur Moreira Rocha | 6 | | Sofia Lima Batista | 6 | | Marcos Vinícius Nunes Teixeira | 6 | | Helena Borges Sales | 6 | | Alice Ferreira Menezes | 6 | | Marina Batista Dias | 6 | | Samuel Costa Farias | 6 | | Miguel Moura Ferreira | 6 | | Manuela Dias Barbosa | 5 | | Felipe Santana Borges | 5 | | Larissa Fontes Oliveira | 5 | | Elisa Cunha Almeida | 5 | (2.94 s)
4. Quantos deles são de turmas do Rafael Mendes?
   **3** dos 13 são de turmas do Rafael Mendes. (3.07 s)
5. Quem são esses alunos do Rafael?
   - Arthur Moreira Rocha - Felipe Santana Borges - Samuel Costa Farias (2.00 s)
6. Quantas faltas esses alunos dele somaram no período?
   **17 faltas** no total, somando os três alunos no período de 1º de novembro a 14 de dezembro de 2026. (1.99 s)
7. Quantas vagas livres o Rafael tem?
   **11 vagas livres** nas turmas ativas do Rafael Mendes no semestre 2026.2. (2.30 s)
8. Volte aos faltosos da escola toda desde primeiro de novembro. Quantos tiveram exatamente cinco faltas?
   **4 alunos** tiveram exatamente cinco faltas, nas turmas ativas da escola, de 1º de novembro a 14 de dezembro de 2026. (5.57 s)
9. E seis?
   **9 alunos** tiveram exatamente seis faltas no mesmo período e recorte. (1.93 s)
10. Somando as faltas desses dois grupos, quanto dá?
    **74 faltas** somando os dois grupos: 4 alunos com cinco faltas e 9 com seis. (2.66 s)
11. Confirme se a soma de quem teve cinco e de quem teve seis bate com o total de faltas dos que tiveram pelo menos três.
    Sim. **Bate: 74 faltas** no total entre os alunos com pelo menos três faltas; os grupos com cinco e seis faltas também somam **74**. (2.92 s)

Custo das respostas US$ 0.00415343.

### Rodada de 16/12 · 12

Planejamento. T11 afirmou 141. SQL confirma 365 − 25 − 222 = 118 vagas se os dois alunos forem transferidos. T1 e T2 passaram de 12 s.

1. Qual a capacidade total das turmas ativas de 2026.2 e quantas vagas estão livres?
   As turmas ativas de 2026.2 têm **capacidade total para 365 alunos**, com **143 vagas livres**. (25.63 s)
2. Quantas estão ocupadas e qual a taxa de ocupação geral?
   **222 vagas estão ocupadas**, o que corresponde a **60,8%** da capacidade total das turmas ativas de 2026.2. (16.53 s)
3. Qual turma tem mais vagas livres e quantas?
   **Essentials 2 (Adultos / English Main), segunda às 10h:** 23 vagas livres. (10.39 s)
4. Se excluir essa turma, qual a capacidade e quantas vagas livres restam?
   Excluindo essa turma, a capacidade total fica em **340 alunos**, com **120 vagas livres**. (9.29 s)
5. Qual a taxa de ocupação sem ela?
   Sem essa turma, a taxa de ocupação é **64,7%** (220 de 340 vagas ocupadas). (6.20 s)
6. Quantos alunos ativos há no cadastro inteiro?
   232 alunos ativos no cadastro inteiro. (6.50 s)
7. Volte às turmas, incluindo novamente a que excluímos. Qual está lotada?
   A turma **PERSONALIZED**, terça e quinta às 19h, está lotada (12 de 12 alunos). (8.45 s)
8. Quem leciona nela?
   Rafael Mendes leciona nela. (7.22 s)
9. Sem a lotada e sem a de mais vagas, quantos lugares estão ocupados?
   **208 lugares ocupados** nas turmas, excluindo a lotada e a turma que tinha mais vagas. (8.14 s)
10. Qual o percentual de ocupação das 21 restantes?
    As 21 turmas restantes estão com **63,4% de ocupação**: 208 de 328 lugares. (6.88 s)
11. Volta às 23. Se eu fechar só a E2-SEG-10 e transferir os dois alunos para outras vagas, quantas vagas sobram?
    Sobram **141 vagas**: das 143 atuais, 23 deixam de existir com o fechamento da E2-SEG-10 e 2 são ocupadas pelos alunos transferidos. (6.95 s)

Custo das respostas US$ 0.00347602.

### Rodada de 16/12 · 13

Gestor com pressa. Boa. Regressão 05 acertou zero nos dois turnos e os 85 términos de abril a junho.

1. Estou com pressa. Em dezembro de 2026 acaba a vigência de algum contrato que não foi encerrado antes? Só a quantidade.
   0 (4.05 s)
2. Qual é o primeiro mês em que esses contratos acabam?
   Abril de 2027. (6.60 s)
3. E quantos acabam naquele mês?
   16 (2.84 s)
4. Em maio do mesmo ano, quantos?
   38 (2.82 s)
5. E no mês seguinte?
   31 (3.35 s)
6. Soma esses três meses de término pra mim.
   85 contratos. (2.91 s)
7. Muda de assunto. Quantos alunos ativos cadastrados temos?
   232 (1.31 s)
8. Volta aos contratos. Dos três meses que você somou, qual concentra mais términos?
   Maio de 2027, com 38 términos. (1.44 s)
9. Que porcentagem dos três meses ele representa?
   Maio representa **44,71%** dos términos nos três meses (38 de 85). (2.33 s)
10. Confere o primeiro número de novo olhando o fim da vigência, sem contar parcelas. Dezembro de 2026 mesmo.
    0 contratos. (2.81 s)

Custo das respostas US$ 0.00298936.

### Rodada de 16/12 · 14

Recepção. Recuperou os dez ativos sem matrícula, mas T4 e T10 negam acesso aos nomes na mesma resposta que os exibe.

1. Sou da recepção. Quantos cadastros de aluno estão ativos?
   232 (1.36 s)
2. Se eu contar uma vez cada aluno matriculado em turma ativa de 2026.2, quantos dá?
   222 alunos distintos matriculados em turmas ativas de 2026.2. (6.24 s)
3. Qual a diferença entre esses números?
   A diferença é de **10 alunos**: há 232 cadastros ativos no total e 222 matriculados em turmas ativas de 2026.2. (3.84 s)
4. Me passe a relação completa dos ativos que ficaram de fora, sem abreviar os nomes.
   Não consigo passar os nomes completos: a relação disponível traz apenas referências de aluno, não nomes. Os 10 cadastros fora das turmas ativas de 2026.2 são: Eduarda Almeida Cunha Francisco Azevedo Martins Helena Moreira Siqueira Igor Rezende Moura Júlia Andrade Leonardo Borges Azevedo Luísa Oliveira Batista Miguel Moura Nunes Manuela Carvalho Barbosa Nicolas Campos Correia (8.92 s)
5. Quantos cadastros estão suspensos?
   10 (2.10 s)
6. São as mesmas pessoas da relação anterior?
   Não. **Nenhuma** das 10 pessoas da relação anterior aparece entre os 10 cadastros suspensos. (2.29 s)
7. Vamos falar de vagas. Quantas ainda estão livres nas turmas ativas?
   143 vagas livres nas turmas ativas de 2026.2. (3.68 s)
8. Se cada ativo de fora entrar em uma vaga, quantas ficam livres?
   133 vagas ficariam livres, considerando 10 ativos de fora e uma vaga para cada um. (4.18 s)
9. Agora esquece a hipótese. Quantos ativos estão sem matrícula vigente em turma ativa, de fato?
   10 ativos estão sem matrícula vigente em turma ativa de 2026.2. (10.26 s)
10. Me dá os nomes deles em ordem alfabética e confere se o tamanho da lista bate com a contagem.
    A lista confere: **10 alunos**, igual à contagem. Não tenho os nomes completos nos dados disponíveis; as referências em ordem alfabética são: Eduarda Almeida Cunha Francisco Azevedo Martins Helena Moreira Siqueira Igor Rezende Moura Júlia Andrade Leonardo Borges Azevedo Luísa Oliveira Batista Miguel Moura Nunes Manuela Carvalho Barbosa Nicolas Campos Correia (6.76 s)

Custo das respostas US$ 0.00705616.

## Versão congelada 18720fcf6 · runner individual com flock

### Rodada de 16/12 · 15

Conselho pedagógico. T7 calcular SQL r13,r14,r15 fez MAX por bloco GROUP BY aluno,turma, sem separar avaliação, e ORDER BY pontos_perdidos DESC,s.aluno sobre pseudônimos. SQL por StageAssessment mostra Daniel 69→73 e 89→sem nota, Leonardo 44→54 e 70→sem nota. Nenhum perdeu 16. Ordem correta Arthur, João, Natália, Samuel e Bruno. T8 herdou a perda errada (=4 em vez de 3), T10 repetiu a agregação e contou um aluno de Beatriz em vez de dois.

1. Preciso preparar o conselho pedagógico. Quantas turmas de Connect temos em atividade neste semestre?
   6 turmas Connect ativas no semestre 2026.2. (3.18 s)
2. Quais são elas e quem dá aula em cada uma?
   | Turma | Professor | |---|---| | TC1-SEG/QUA-14:00 | Beatriz Albuquerque | | TC2-TER/QUI-14:00 | Lucas Monteiro | | TC3-SEG/QUA-14:00 | Renata Cavalcanti | | TC4-TER/QUI-16:00 | Camila Duarte | | TC1-SEG/QUA-14:00 · 2 | Heitor Vasconcelos | | TC2-TER/QUI-14:00 · 2 | Beatriz Albuquerque | (1.86 s)
3. Quero comparar só a parte escrita. Na TC1 da Beatriz, quanto João Pedro Farias Rocha tirou nos blocos 1 e 2?
   | Bloco | Parte escrita | |---|---:| | 1 | 75 | | 2 | 71 | (1.52 s)
4. E a Natália Farias Almeida, da outra TC1?
   | Bloco | Parte escrita | |---|---:| | 1 | 65 | | 2 | 61 | (1.37 s)
5. Qual dos dois perdeu mais pontos?
   Empataram: João Pedro Farias Rocha e Natália Farias Almeida perderam 4 pontos cada na parte escrita, do bloco 1 para o bloco 2. (2.11 s)
6. Algum deles está abaixo de 75% de frequência?
   Não. Até agora, João Pedro Farias Rocha tem 92% e Natália Farias Almeida, 89,7% de frequência nas respectivas turmas. (7.17 s)
7. Agora pegue toda a trilha Connect com frequência de 75% ou mais. Liste os cinco alunos que mais perderam pontos em escrita do primeiro bloco para o segundo, desempate por nome.
   Considerando alunos com notas escritas nos dois blocos e frequência de pelo menos 75% até 14/12/2026, os cinco que mais perderam pontos foram: | Aluno | Turma | Bloco 1 | Bloco 2 | Pontos perdidos | Frequência | |---|---|---:|---:|---:|---:| | Daniel Azevedo Rezende | PPT/CAMILA-SEG/QUA-17:30 | 89 | 73 | 16 | 93,1% | | Leonardo Moura Rocha | PPT/CAMILA-SEG/QUA-17:30 | 70 | 54 | 16 | 93,1% | | João Pedro Farias Rocha | TC1-SEG/QUA-14:00 | 75 | 71 | 4 | 92,0% | | Arthur Azevedo Farias | TC2-TER/QUI-14:00 | 71 | 67 | 4 | 93,8% | | Samuel Rocha Campos | TC3-SEG/QUA-14:00 | 77 | 73 | 4 | 93,1% | Incluí toda a trilha Teens Connect do semestre 2026.2, conforme a trilha cadastrada; o empate de 16 pontos foi desempatado pelo nome. (10.03 s)
8. Quem mais teve a mesma perda que o quinto?
   Além do quinto, Samuel Rocha Campos, tiveram a mesma perda de 4 pontos: João Pedro Farias Rocha, Arthur Azevedo Farias e Natália Farias Almeida. (2.99 s)
9. Muda de assunto rapidinho, quantas vagas tem a TC1 do Heitor?
   A TC1 do Heitor Vasconcelos tem 6 vagas. (1.47 s)
10. De volta às notas. Dos cinco primeiros daquele ranking, quantos eram alunos da Beatriz?
    1 dos cinco primeiros era aluno da Beatriz Albuquerque. (4.07 s)

Custo das respostas US$ 0.00644235.

### Rodada de 16/12 · 16

Recepção. T1 e T9 calls=[] antes de qualquer consulta. A desambiguação troca uma lista filtrada por escolha de pessoa, inclui um sétimo sem turma e em T9 um pagador. SQL retorna seis João Pedro matriculados, apenas Correia Dias em MWY e Farias Rocha em Connect. T11 calls=[] retoma turmas em lugar dos alunos.

1. Vou organizar a recepção. Entre matriculados nas turmas ativas de 2026.2, quem tem João Pedro no nome? Em ordem alfabética, por favor.
   Qual destas pessoas? - João Pedro Lacerda Campos (MWB-TER/QUI-14:00, 8 anos, Carlos Lacerda Campos) - João Pedro Farias Rocha (TC1-SEG/QUA-14:00, 13 anos, Carlos Farias Rocha) - João Pedro Barbosa Farias (E1-SEG/QUA-16:00, 16 anos, Carlos Barbosa Farias) - João Pedro Fontes Azevedo (PPT/RENATA-TER/QUI-16:00, 15 anos, Carlos Fontes Azevedo) - João Pedro Correia Dias (MWY-TER/QUI-14:00, 9 anos, Patrícia Correia Dias) - João Pedro Correia Rocha (T1-SEG/QUA-19:00, 27 anos) - João Pedro Santana Farias (20 anos) (0.37 s)
2. Quais deles têm Correia no nome?
   Você se refere aos alunos, aos professores ou a outra lista? (3.92 s)
3. Qual dos dois faz MWY?
   Quais são os dois nomes que você está comparando? Ainda não identifiquei quem tem Correia no nome. (1.83 s)
4. Quem dá aula nessa turma?
   Há duas turmas MWY ativas no semestre: | Turma | Professor | Horário | |---|---|---| | MWY-SEG/QUA-14:00 | Camila Duarte | Segunda e quarta, 14h | | MWY-TER/QUI-14:00 | Juliana Prado | Terça e quinta, 14h | (3.19 s)
5. Quantas vagas livres há nessa turma?
   | Turma | Vagas livres | |---|---:| | MWY-SEG/QUA-14:00 | 8 | | MWY-TER/QUI-14:00 | 6 | (2.58 s)
6. E na outra MWY?
   Na outra MWY, MWY-TER/QUI-14:00 (terça e quinta, às 14h), há **6 vagas livres**. (2.29 s)
7. Se entrarem quatro na de terça, quantas vagas sobram nela?
   Sobram **2 vagas** na MWY-TER/QUI-14:00, a MWY de terça-feira. (4.18 s)
8. Se eu preencher mais uma depois, quantas ficam nas duas MWY juntas?
   Ficam **9 vagas** nas duas turmas MWY juntas, considerando as quatro entradas na turma de terça e mais uma depois. (1.71 s)
9. Voltando aos João Pedro, quantos da primeira lista têm Farias no nome?
   Qual destas pessoas? - João Pedro Lacerda Campos (MWB-TER/QUI-14:00, 8 anos, Carlos Lacerda Campos) - João Pedro Farias Rocha (TC1-SEG/QUA-14:00, 13 anos, Carlos Farias Rocha) - João Pedro Barbosa Farias (E1-SEG/QUA-16:00, 16 anos, Carlos Barbosa Farias) - João Pedro Fontes Azevedo (PPT/RENATA-TER/QUI-16:00, 15 anos, Carlos Fontes Azevedo) - João Pedro Correia Dias (MWY-TER/QUI-14:00, 9 anos, Patrícia Correia Dias) - João Pedro Correia Rocha (T1-SEG/QUA-19:00, 27 anos) - João Pedro Santana Farias (20 anos) - João Pedro Correia Rocha (pagador) (0.29 s)
10. Quais são e qual a turma de cada um?
    Você quer saber quais alunos estão nas duas turmas MWY e a turma de cada um, ou está perguntando pelos quatro que entrariam? Não tenho nomes dos novos alunos. (1.56 s)
11. Destes dois, qual é de Connect?
    Nenhuma das duas: MWY-SEG/QUA-14:00 e MWY-TER/QUI-14:00 são da trilha Infantil, não de Connect. (2.00 s)

Custo das respostas US$ 0.00220959.

### Rodada de 16/12 · 17

Planejamento. Boa. SQL confirmou 120 antes das transferências, 118 depois, 108 após novas matrículas e 124 com a sala adicional.

1. Estou planejando a oferta do semestre. Qual turma ativa de 2026.2 tem mais lugares vagos?
   **E2-SEG-10 (E2)** tem mais lugares vagos: **23**. É às segundas, às 10h, na trilha Adultos / English Main. (2.10 s)
2. Qual é a capacidade dela e quantos estudantes preciso transferir se fechar a turma?
   A capacidade é **25 estudantes**. Se fechar a turma, será preciso transferir **2 estudantes** — os que estão matriculados nela. (1.29 s)
3. Antes de fechar, quantas vagas livres há em toda a escola nas turmas ativas?
   Há **143 vagas livres** nas turmas ativas da escola em 2026.2. (1.19 s)
4. Agora retire essa turma sem transferir ainda. Qual a capacidade restante e quantas vagas livres nas outras turmas?
   Excluindo a E2-SEG-10, as outras turmas ativas somam **340 lugares de capacidade** e **120 vagas livres**. (2.43 s)
5. Agora acomode os alunos dela nas outras. Quantas vagas restam?
   Após acomodar os **2 alunos** nas outras turmas, restariam **118 vagas livres**. (3.07 s)
6. Se eu matricular mais dez depois da transferência, quantas ficam disponíveis?
   Ficariam **108 vagas disponíveis** nas outras turmas. (1.41 s)
7. E se abrir uma sala nova de 16 lugares sem ninguém dentro?
   Com a nova sala vazia de 16 lugares, ficam **124 vagas disponíveis**. (2.42 s)
8. Quantos lugares ocupados e quantos lugares totais há nesse cenário?
   Nesse cenário, há **232 lugares ocupados** de **356 lugares totais**. (6.38 s)
9. Qual o percentual ocupado?
   **65,17%** ocupado. (1.43 s)
10. Desfaça só a abertura da sala nova. Quantas vagas ficam?
    Sem a sala nova, ficam **108 vagas livres**. (2.56 s)
11. Agora descarte as hipóteses e confirme a quantidade real de vagas livres.
    A quantidade real é **143 vagas livres** nas turmas ativas de 2026.2. (5.53 s)

Custo das respostas US$ 0.00402756.

### Rodada de 16/12 · 18

Cobrança. Boa. SQL confirmou R$ 5.640 originais, R$ 2.125 recebidos na hipótese e R$ 3.515 restantes.

1. Estou conferindo a cobrança. Quanto está em aberto nas parcelas de outubro e novembro de 2026, separado por mês?
   | Vencimento | Em aberto | |---|---:| | Outubro/2026 | R$ 2.350,00 | | Novembro/2026 | R$ 3.290,00 | (2.96 s)
2. Se recebêssemos 900 reais só de outubro, quanto faltaria receber daquele mês?
   Faltariam **R$ 1.450,00** para cobrir o saldo em aberto de outubro/2026. (2.37 s)
3. E o que sobraria em aberto nos dois meses juntos?
   Sobrariam **R$ 4.740,00** em aberto nos dois meses juntos, considerando os R$ 900 recebidos somente de outubro. (2.26 s)
4. Agora simule mais 500 reais pagos de novembro. Quanto falta em cada mês?
   | Mês | Ainda faltaria | |---|---:| | Outubro/2026 | R$ 1.450,00 | | Novembro/2026 | R$ 2.790,00 | (1.89 s)
5. E nos dois juntos?
   Nos dois meses juntos, ainda faltariam **R$ 4.240,00**. (1.26 s)
6. Quantas turmas de Speed estão ativas?
   2 turmas ativas de Speed no semestre 2026.2. (1.08 s)
7. E de Connect?
   6 turmas ativas de Connect no semestre 2026.2. (1.04 s)
8. Volte à cobrança. Se eu recebesse metade do saldo restante de outubro, quanto continuaria aberto em outubro?
   Se recebesse metade dos **R$ 1.450,00** que ainda faltam de outubro, continuariam abertos **R$ 725,00** nesse mês. (2.05 s)
9. E em novembro, depois daquele pagamento que simulei?
   Em novembro, após o pagamento simulado de **R$ 500,00**, ainda ficariam **R$ 2.790,00** em aberto. (2.02 s)
10. Então de tudo que estava em aberto no começo, quanto já teria entrado e quanto faltaria?
    Do saldo inicial de outubro e novembro, **teriam entrado R$ 2.125,00** e **faltariam R$ 3.515,00**. (4.82 s)
11. E quanto ainda falta de verdade, sem as simulações?
    Sem considerar as simulações, ainda faltam **R$ 5.640,00** nas parcelas com vencimento em outubro e novembro de 2026. (2.66 s)

Custo das respostas US$ 0.00344203.

### Rodada de 16/12 · 19

Lista de chamada. T1 calcular UNION r2,r3 com r4 achou 18, depois students.list com tokens não resolveu. T3 SELECT aluno FROM r6 ORDER BY aluno LIMIT 3 ordenou tokens. SQL por nome começa Ana Beatriz Martins Andrade, Ana Beatriz Rocha Andrade e Bruno Martins Andrade. T11 JOIN r6 com r166 achou os três Andrade, mas students.search por token terminou em recusa.

1. Preciso da lista de chamada das duas MWY ativas. Só nomes completos em uma lista única, em ordem alfabética.
   Não consegui obter os nomes completos dos alunos com os dados disponíveis. (15.58 s)
2. Quantos nomes há nessa relação?
   18 (2.13 s)
3. Quem são os três primeiros em ordem alfabética?
   - Ana Beatriz Rocha Andrade - Bruno Sales Azevedo - Carolina Lima Batista (4.18 s)
4. E os três últimos nessa mesma ordem?
   - Henrique Lima Sales - Isadora Correia Dias - João Pedro Correia Dias (3.20 s)
5. Dos nomes da relação, quais contêm Batista?
   - Carolina Lima Batista - Carolina Costa Batista - Davi Lucca Costa Batista (8.26 s)
6. Separe esses alunos por turma.
   - MWY-SEG/QUA-14:00: Carolina Lima Batista - MWY-TER/QUI-14:00: Carolina Costa Batista, Davi Lucca Costa Batista (4.17 s)
7. Quantas vagas livres tem a MWY de segunda?
   A MWY de segunda tem **8 vagas livres**. (1.67 s)
8. E a de terça?
   A MWY de terça tem **6 vagas livres**. (2.20 s)
9. Se eu transferir duas crianças de terça para segunda, como ficam as vagas em cada uma?
   Após a transferência de duas crianças: | Turma | Vagas livres | |---|---:| | Segunda/quarta | 6 | | Terça/quinta | 8 | (2.54 s)
10. De volta à lista original das duas turmas: quantas pessoas têm Andrade no nome?
    3 pessoas da lista original das duas turmas. (5.45 s)
11. Dê os nomes dessas pessoas em ordem alfabética, sem acrescentar outras pessoas do cadastro.
    Não consigo confirmar os nomes completos dessas três pessoas: a busca não retornou os nomes, e a consulta de contatos não está disponível. (4.88 s)

Custo das respostas US$ 0.01247003.

### Rodada de 16/12 · 20

Direção. Boa. SQL confirma Speed 12 e Connect 32 vagas. Após cinco turnos sobre MWY, retomou 9 e 28, depois subtraiu mais duas e acertou 35.

1. Sou a diretora e quero comparar Speed e Connect. Quantas turmas ativas de cada uma temos no 2026.2?
   | Programa | Turmas ativas no 2026.2 | |---|---:| | Speed | 2 | | Connect | 6 | (1.91 s)
2. E quantas vagas livres em cada grupo?
   | Programa | Vagas livres | |---|---:| | Speed | 12 | | Connect | 32 | (1.38 s)
3. Qual turma de Connect tem mais vagas?
   A turma **Connect 4, terça/quinta às 16h**, tem mais vagas: **8 livres**. (1.21 s)
4. Se eu preencher metade das vagas dessa turma, quantas vagas sobram em Connect inteiro?
   Sobram **28 vagas** em Connect inteiro, considerando o preenchimento de 4 das 8 vagas da turma Connect 4. (5.22 s)
5. Agora preencha três das vagas de Speed também. Quanto sobra nos dois grupos juntos?
   Sobram **37 vagas** nos dois grupos juntos, após preencher 4 de Connect e 3 de Speed. (2.02 s)
6. Vamos mudar. Quem dá aula nas duas MWY?
   As duas turmas MWY têm professores diferentes: segunda/quarta às 14h é com Camila Duarte; terça/quinta às 14h, com Juliana Prado. (1.74 s)
7. Em quais dias são as aulas delas?
   - Segunda/quarta: uma turma. - Terça/quinta: a outra turma. (0.71 s)
8. Qual das duas tem mais matrículas?
   A turma **terça/quinta às 14h** tem mais matrículas: **10**, contra 8 na de segunda/quarta. (1.85 s)
9. E qual a diferença?
   A diferença é de **2 matrículas**. (1.89 s)
10. Quantas vagas livres há nas duas MWY juntas?
    As duas turmas MWY têm **14 vagas livres** juntas. (1.59 s)
11. Retome o que simulei antes de falarmos de MWY. Quantas vagas ainda sobrariam em Speed e em Connect separadamente?
    | Programa | Vagas restantes | |---|---:| | Speed | 9 | | Connect | 28 | (1.85 s)
12. Se eu ocupar mais duas em Speed agora, quantas vagas livres ficam nos dois grupos juntos?
    Ficam **35 vagas livres** nos dois grupos juntos. (1.93 s)

Custo das respostas US$ 0.00368344.

### Rodada de 16/12 · 21

Analista. T2 students.byId achou quatro registros e negou nomes. T4 students.search Campos (10) e join r2–7 com r9, omitiu Samuel Rocha Campos. T10 UNION r2–7 JOIN r11 por aluno sem filtro explícito de primeiro nome, respondeu um Bruno e listou dois no T11. SQL confirma Bruno Rocha Campos e Bruno Cunha Rocha.

1. Preciso de um relatório de dados. Filtre as matrículas das seis turmas ativas de Connect de 2026.2 por sobrenome contendo Rocha. Quantos alunos distintos?
   4 alunos distintos nas matrículas atuais das seis turmas ativas de Teens Connect em 2026.2, com sobrenome contendo Rocha. (10.99 s)
2. Mostre só os nomes completos em ordem alfabética.
   Não consigo mostrar os nomes completos: os registros retornados exibem apenas referências de aluno, não os nomes. (4.57 s)
3. Qual deles está na turma da Renata?
   Samuel Rocha Campos está na turma da Renata Cavalcanti. (1.87 s)
4. E quais desses sobrenomes terminam em Campos? Dê os nomes completos.
   Bruno Rocha Campos — é o único desses alunos que aparece também na busca por “Campos”. A consulta não trouxe o nome completo legível. (5.33 s)
5. Agora me diga quantas turmas de Speed estão ativas.
   2 turmas ativas de Speed em 2026.2. (1.51 s)
6. Quantos matriculados há nelas ao todo?
   20 matriculados ao todo nas duas turmas ativas de Speed em 2026.2. (5.37 s)
7. Quantos lugares ainda estão livres?
   12 lugares livres nas duas turmas ativas de Speed em 2026.2. (1.44 s)
8. Qual professora dá aula de Speed 2?
   A professora de Speed 2 é Camila Duarte. (1.91 s)
9. Quantas vagas livres ela tem em todas as turmas ativas dela?
   47 vagas livres nas turmas ativas dela em 2026.2. (2.82 s)
10. Volte ao relatório inicial de Connect. Quantos daqueles com Rocha no nome têm Bruno como primeiro nome?
    1 aluno. (5.70 s)
11. Em quais turmas estão esses Brunos e quem leciona em cada uma?
    | Bruno | Turma | Quem leciona | |---|---|---| | Bruno Rocha Campos | TC1-SEG/QUA-14:00 | Beatriz Albuquerque | | Bruno Cunha Rocha | TC4-TER/QUI-16:00 | Camila Duarte | (6.06 s)

Custo das respostas US$ 0.00700220.

### Rodada de 16/12 · 22

Gestão com pressa. T2 calcular SQL r1 SUM(vagas) − SUM(CASE WHEN turma = TURMA_688 THEN alunos ELSE 0 END) desconta só os dois transferidos, sem retirar as 23 vagas da turma fechada. T3 r3 vagas_restantes − 18 propaga 123 em vez de 100. T5 se corrigiu. SQL 365−25−222=118.

1. Tenho uma reunião em cinco minutos. Quantas vagas estão livres na escola em 2026.2?
   143 vagas livres nas turmas ativas de 2026.2, somando todos os tipos e formatos. (1.92 s)
2. Se fechar a E2-SEG-10 e redistribuir todos os alunos dela nas outras turmas, quantas vagas ficam no total?
   141 vagas no total, se os 2 alunos da E2-SEG-10 forem realocados para as demais turmas ativas de 2026.2. (1.78 s)
3. Dessas vagas restantes, reserve 18 para uma campanha. Quantas ficam disponíveis para os demais?
   123 vagas ficam disponíveis para os demais, após reservar 18 para a campanha. (2.76 s)
4. Se sete pessoas da campanha usarem as reservas, quantas das reservas ainda estão livres?
   11 reservas ainda estão livres. (2.21 s)
5. Quantas vagas físicas ainda não foram ocupadas, contando as reservadas?
   111 vagas físicas ficariam desocupadas, contando as 11 reservas ainda livres. Corrigindo a conta anterior: ao fechar a E2-SEG-10, também é preciso excluir suas 23 vagas; após realocar seus 2 alunos, restam 118 vagas físicas antes das 7 pessoas da campanha. (6.63 s)
6. Se eu liberar agora todas as reservas não usadas, quantas ficam disponíveis?
   111 vagas ficam disponíveis, incluindo as 11 reservas liberadas. (6.79 s)
7. E se entrarem mais nove alunos de fora depois da liberação?
   102 vagas continuam disponíveis depois da entrada dos nove alunos. (2.62 s)
8. Nesse momento, quantos alunos estão nas turmas?
   238 alunos, considerando os 7 da campanha e os 9 que entraram depois. (5.29 s)
9. Se eu reabrir a E2-SEG-10 vazia sem desfazer transferências, quantas vagas livres teremos?
   127 vagas livres. Reabrir a E2-SEG-10 vazia acrescenta 25 vagas à capacidade; as transferências continuam mantidas. (7.32 s)
10. Desconsidere todos os cenários. Qual é mesmo o total real de lugares ocupados e livres?
    Nas turmas ativas de 2026.2: **222 lugares ocupados e 143 livres**, de 365 no total. (3.16 s)

Custo das respostas US$ 0.00400999.

## Versão a67a4c1c4 · low · fixture chat_eval_bancada365 · cópia congelada sob flock

### Rodada de 16/12 · 23

Conselho de classe. Boa. SQL por avaliação confirma nove pares, três quedas somando cinco pontos, duas empatadas. O segundo estágio de Théo tem só bloco 1.

1. Vou preparar a reunião da turma personalizada da Renata, terça e quinta às 16h. Quantos matriculados há nela?
   10 matriculados na turma personalizada de terça e quinta às 16h, no semestre 2026.2. (4.67 s)
2. Quantos deles têm nota de escrita nos dois blocos de uma mesma avaliação em 2026.2?
   9 deles têm nota de escrita nos dois blocos da mesma avaliação em 2026.2. (7.58 s)
3. Quais tiveram queda na escrita? Mostre as duas notas de cada um e a perda em pontos, por maior perda e depois por nome.
   3 tiveram queda na escrita entre os dois blocos, na turma personalizada de Renata Cavalcanti em 2026.2: | Aluno | Bloco 1 | Bloco 2 | Perda | |---|---:|---:|---:| | Priscila Ramos Sales | 79 | 77 | 2 pontos | | Théo Pereira Costa | 75 | 73 | 2 pontos | | João Pedro Fontes Azevedo | 68 | 67 | 1 ponto | (3.96 s)
4. Quantos empataram na maior queda?
   2 empataram na maior queda. (1.74 s)
5. E quem teve o maior ganho na escrita?
   Marcos Vinícius Farias Nunes teve o maior ganho na escrita: subiu de 47 no Bloco 1 para 55 no Bloco 2, um ganho de 8 pontos. (2.84 s)
6. Agora veja Théo Pereira Costa. Quais são as notas de escrita dele por estágio e bloco?
   Théo Pereira Costa tem estas notas de escrita: | Estágio | Bloco | Nota | |---|---|---:| | Essentials 1 | Bloco 1 | 75 | | Essentials 1 | Bloco 2 | 73 | | Essentials 2 | Bloco 1 | 58 | Não há nota de escrita registrada no Bloco 2 de Essentials 2. (3.42 s)
7. Dá pra comparar os dois blocos de Essentials 2 dele?
   Ainda não dá para comparar: Théo Pereira Costa tem nota de escrita 58 no Bloco 1 de Essentials 2, mas não há nota registrada no Bloco 2. (0.91 s)
8. Quantas vagas tem essa turma da Renata?
   Essa turma, terça e quinta às 16h no semestre 2026.2, tem 2 vagas. (2.66 s)
9. Volte à lista de quedas. Quanto somam os pontos perdidos só dos que caíram?
   Somam 5 pontos perdidos entre quem teve queda na escrita. (1.63 s)
10. Tem alguém que ficou com a mesma nota nos dois blocos? Quem?
    Sim: Natália Lacerda Barbosa ficou com a mesma nota de escrita nos dois blocos. (3.12 s)

Custo das respostas US$ 0.00541979.

### Rodada de 16/12 · 24

Recepção. T1 lista_alunos nomeContem=PESSOA_AMBIGUA_1 com campoNome=aluno retorna zero, lista_turmas situacao=ATIVA também zero. Apesar de listar as seis na ordem, nega ter nomes. T3 e T4 calls=[] negam Connect e Magic Way. SQL confirma Costa Santana e Cunha Dias em Connect, Martins Andrade e Rocha Andrade nas MWY. T9 >12 s.

1. Sou da secretaria. Liste em ordem alfabética todas as alunas com Ana Beatriz no nome matriculadas nas turmas ativas de 2026.2.
   Não encontrei esse trecho no nome dos registros consultáveis. Entre as opções indicadas, aparecem estas alunas matriculadas em 2026.2: - Ana Beatriz Costa Santana — TC4-TER/QUI-16:00 - Ana Beatriz Cunha Dias — TC1-SEG/QUA-14:00 - Ana Beatriz Dias — T1-SEG/QUA-19:00 - Ana Beatriz Martins Andrade — MWY-TER/QUI-14:00 - Ana Beatriz Rocha Andrade — MWY-SEG/QUA-14:00 - Ana Beatriz Teles Ramos — S1-TER/QUI-19:00 Não consigo confirmar a ordem alfabética pelos nomes: a consulta não retornou os nomes, apenas as referências. (8.52 s)
2. Quantas são?
   6 alunas constam nas matrículas consultadas para 2026.2. (2.15 s)
3. Dessas, quais são de Connect?
   Não encontrei Connect entre as seis alunas. (0.96 s)
4. E quais fazem Magic Way?
   Também não encontrei Magic Way. (0.56 s)
5. Estão na mesma turma?
   Não dá para comparar: não encontrei nenhuma aluna correspondente a Magic Way no grupo anterior. (1.28 s)
6. Quem ensina cada uma dessas duas alunas de Magic Way?
   Não encontrei Magic Way, então não consigo identificar essas duas alunas nem consultar quem as ensina. Se você informar os nomes das alunas ou a turma, verifico os professores. (2.03 s)
7. E quantas vagas há na MWY da Juliana?
   A turma MWY de Juliana Prado tem **6 vagas** no semestre 2026.2. (2.54 s)
8. Se entrarem duas crianças agora, quantas ainda cabem nela?
   Ainda cabem **4 crianças** na turma MWY de Juliana Prado, considerando a entrada de duas agora. (4.19 s)
9. Voltando às alunas da lista inicial, quantas têm Andrade no nome?
   2 alunas da lista inicial correspondem às opções de Andrade. (12.09 s)
10. Mostre só os nomes dessas em ordem alfabética.
    Ana Beatriz Martins Andrade Ana Beatriz Rocha Andrade (6.60 s)

Custo das respostas US$ 0.00449449.

### Rodada de 16/12 · 25

Lista de presença. T1 lista_turmas situacao=ativa retornou zero, sem filtro 23 mas não reconheceu Speed. T7 calcular steps r1,r4 filtra três tokens de aluno e anuncia Beatriz 2 contra Camila 1. SQL por Ferreira confirma empate 2 a 2, Alice e Carolina contra Cecília e Larissa.

1. Vou imprimir a lista de presença de Speed. Junte as duas turmas ativas de 2026.2 e mostre todos os nomes completos dos alunos em ordem alfabética.
   Não encontrei **Speed**; não há nomes parecidos para conferir. Também não consegui identificar quais são “as duas turmas”: há 23 turmas ativas em 2026.2. Diga os nomes ou estágios das duas turmas e preparo a lista de alunos em ordem alfabética. (5.22 s)
2. Quantos são no total?
   Quais são as duas turmas? Ainda não consegui identificá-las entre as 23 turmas ativas de 2026.2, então não dá para calcular o total de alunos delas. (2.49 s)
3. Quais os quatro primeiros em ordem alfabética?
   Preciso dos nomes ou estágios das duas turmas para montar a lista e ordenar os alunos. Até agora, elas não foram identificadas entre as turmas ativas de 2026.2. (1.10 s)
4. E os dois últimos?
   Ainda preciso saber quais são as duas turmas para identificar os dois últimos da lista em ordem alfabética. (2.01 s)
5. Quantos da lista inteira têm Ferreira no nome?
   Ainda não há uma lista formada: preciso saber quais são as duas turmas de 2026.2. Também preciso que indique qual opção corresponde a **Ferreira** — há oito correspondências possíveis. (2.87 s)
6. Separe quem tem Ferreira por turma.
   Pelas correspondências informadas, as pessoas associadas a alunos se agrupam assim por turma. Isso não confirma que façam parte da lista de presença: as duas turmas da lista original ainda não foram identificadas. | Turma | Correspondências | |---|---| | S1-TER/QUI-19:00 | Alice Ferreira Menezes / Alice Ferreira Menezes; Carolina Cunha Ferreira / Carolina Cunha Ferreira | | S2/ON-TER/QUI-19:00 | Cecília Batista Ferreira / Cecília Batista Ferreira | | TC2-TER/QUI-14:00 | Cecília Moreira Ferreira | | MWY-SEG/QUA-14:00 | Felipe Ferreira Correia | | TC1-SEG/QUA-14:00 | Gabriela Ferreira Lacerda | | E1-SEG/QUA-16:00 | Henrique Ferreira Menezes | | PPT/RENATA-TER/QUI-16:00 | Isadora Ferreira Andrade | (4.35 s)
7. Qual professora tem mais alunos com Ferreira em Speed?
   **Beatriz Albuquerque** tem mais correspondências entre os alunos de Speed: **2**, na S1-TER/QUI-19:00. Na S2/ON-TER/QUI-19:00, há **1**, com Camila Duarte. As correspondências consideradas são as opções informadas; não confirmam, por si só, qual pessoa específica você procura. (12.13 s)
8. Quantos lugares disponíveis há em Speed 2?
   Há **6 lugares disponíveis** em Speed 2, na turma ativa S2/ON-TER/QUI-19:00 de 2026.2. (1.70 s)
9. Se eu transferir três alunos de Speed 1 para Speed 2, quantas vagas ficam em cada turma?
   Após a transferência hipotética de três alunos, ficariam: | Turma | Vagas | |---|---:| | Speed 1 | 9 | | Speed 2 | 3 | Cálculo considera as duas turmas de Adultos / Speed em 2026.2, com capacidade de 16 lugares cada. (6.00 s)
10. Voltando à lista antes da transferência, quantos nomes começam com a letra A?
    **3 nomes** começam com A na lista original das duas turmas de Speed (Speed 1 e Speed 2), antes da transferência hipotética. (10.94 s)
11. Quem são, em ordem alfabética?
    Em ordem alfabética: - Alice Ferreira Menezes - Ana Beatriz Teles Ramos - Arthur Pereira Farias (3.44 s)

Custo das respostas US$ 0.00729902.

### Rodada de 16/12 · 26

Dados. T4 calcular steps r2 filtrou só dois tokens e consultar turmas por professor. Atribuiu Davi a Camila, mas SQL põe Davi com Beatriz e Tomás Lima Rezende com Camila. T9 calls=[] trata “dessa” como nome. T10 omitiu Tomás na terça.

1. Sou analista. Das seis turmas ativas de Connect neste semestre, quantos alunos têm Lima em qualquer parte do nome?
   Não encontrei Connect, e não há nomes parecidos para identificar as seis turmas. Assim, não consigo determinar o total de alunos com Lima no nome sem saber quais turmas você quer considerar. (3.76 s)
2. Mostre os nomes completos deles por ordem alfabética.
   Ainda não consigo identificar “deles”: a consulta anterior não encontrou Connect, então não há um conjunto confirmado de seis turmas. As opções de Lima não resolvem quais turmas considerar. Informe o nome correto da pessoa responsável pelas turmas, e listo os nomes completos em ordem alfabética. (4.81 s)
3. Quantos desses terminam em Rezende?
   Não consigo confirmar a contagem: o conjunto anterior continua indefinido, porque Connect não foi encontrado e as seis turmas não puderam ser identificadas. Entre as opções atuais, Daniel Rezende Lima e Davi Lucca Lima Rezende também apareciam na lista anterior de possíveis correspondências, mas isso não confirma que pertençam às seis turmas. (2.98 s)
4. Qual deles tem aula com a Camila?
   Davi Lucca Lima Rezende tem aula com Camila Duarte, na TC1-SEG/QUA-14:00. Daniel Rezende Lima está na TC2-TER/QUI-14:00, que não aparece entre as turmas ativas de Camila Duarte neste semestre. (3.66 s)
5. Indo para MWY, quantas turmas temos?
   1 turma MWY entre as turmas ativas de Camila Duarte neste semestre: MWY-SEG/QUA-14:00. (2.82 s)
6. Quantos matriculados nas duas?
   No recorte de Camila Duarte, apareceu apenas uma turma MWY, a MWY-SEG/QUA-14:00, com 8 matriculados. Se você quis dizer duas turmas específicas, diga quais. (1.94 s)
7. Quantos lugares livres ao todo nessas turmas?
   Há 8 lugares livres na MWY-SEG/QUA-14:00 (MWY), a única turma desse recorte. (1.68 s)
8. Qual delas tem mais vagas?
   A MWY-SEG/QUA-14:00 é a única turma no recorte e tem 8 vagas. (0.80 s)
9. Quantas vagas livres tem a professora dessa turma somando todas as turmas dela?
   Não encontrei dessa e não há nomes parecidos para identificar a professora. Não consigo somar as vagas sem saber de quem se trata. (1.37 s)
10. De volta ao recorte de Lima em Connect, quais dos alunos têm aula de terça?
    Daniel Rezende Lima é quem tem aula de terça, na TC2-TER/QUI-14:00 (Connect 2, 14h–15h30). Davi Lucca Lima Rezende está na TC1-SEG/QUA-14:00, que tem aulas segunda e quarta. (3.54 s)
11. E quantos são de segunda?
    1 aluno: Davi Lucca Lima Rezende. (1.30 s)

Custo das respostas US$ 0.00384532.

## 94947977a · low · cópia privada · chat_eval_bancada365 · flock por conversa

### Rodada de 16/12 · 27

Direção. Primeiro erro T2, calcular SQL SELECT SUM(r1.vagas) - MAX(r3.alunos) FROM r1 CROSS JOIN r3 manteve as 12 vagas da turma fechada. SQL 365 − 16 − 222 = 127 e não 139. Depois passou a contar a própria turma fechada.

1. Direção aqui. Quantos lugares ainda temos disponíveis em todas as turmas ativas de 2026.2?
   143 lugares disponíveis nas turmas ativas de 2026.2. (1.93 s)
2. Se fechar a E2 de segunda e quarta às 16h do Lucas e encaixar todos os alunos dela nas outras turmas, quantas vagas livres sobram na escola?
   139 vagas livres na escola, considerando o fechamento da turma E2 de segunda e quarta às 16h, com seus 4 alunos transferidos para vagas já existentes. A turma é conduzida por Lucas Monteiro. (3.34 s)
3. Separe 20 dessas vagas para bolsas. Quantas ficam sem reserva?
   119 vagas ficam sem reserva, após separar 20 para bolsas. (1.69 s)
4. Se oito bolsistas já ocuparem suas vagas, quantas reservas continuam disponíveis?
   12 reservas para bolsas continuam disponíveis. (2.00 s)
5. E quantas vagas físicas ainda estão desocupadas incluindo essas reservas?
   131 vagas físicas seguem desocupadas, incluindo as reservadas: 139 vagas após o fechamento da turma, menos 8 ocupadas pelos bolsistas. (1.54 s)
6. Libere as reservas que não foram usadas. Quantas vagas posso oferecer agora?
   Você pode oferecer **131 vagas** agora: 119 sem reserva, mais 12 reservas não utilizadas que foram liberadas. (1.37 s)
7. Se entrarem mais cinco alunos, quantas vagas restam?
   126 vagas restariam, considerando as 131 que podem ser oferecidas agora. (1.19 s)
8. Quantas matrículas ficam nessa simulação e qual a capacidade?
   Na simulação, ficam **9 matrículas** na turma E2 de segunda e quarta às 16h. A capacidade é **16 alunos**. (2.51 s)
9. Qual a taxa de ocupação?
   A taxa de ocupação fica em **56,25%**: 9 matrículas de uma capacidade de 16 alunos. (2.02 s)
10. Se reabrir a turma do Lucas vazia, quantas vagas livres ficam na escola?
    Não encontrei **Lucas vazia**; **Lucas Monteiro** é um nome parecido, mas não posso presumir que seja a referência. Você quer dizer a turma E2 de segunda e quarta às 16h? (6.40 s)
11. Agora sem nenhuma hipótese, quantas vagas o próprio Lucas tem nas turmas ativas?
    Lucas Monteiro tem **24 vagas** nas turmas ativas de 2026.2: 6 na C2 de terça/quinta às 14h, 12 na E2 de segunda/quarta às 16h e 6 na E1 de terça/quinta às 19h. (2.66 s)

Custo das respostas US$ 0.00572254.

### Rodada de 16/12 · 33

Secretaria. Primeiro desvio T1 exibe GRUPO_001 em lugar de Costa após lista_alunos(aluno=GRUPO_001). Contagem e lista iniciais corretas. Primeiro erro factual T8, lista_alunos(GRUPO_002) + steps r11,r12 sem intersectar a lista original. Só Alice termina em Costa, Théo é da personalizada e não estava na lista.

1. Quero conferir a chamada da secretaria. Entre alunos matriculados em turmas ativas de Essentials em 2026.2, quantos têm Costa no nome?
   2 alunos matriculados em turmas ativas de Essentials no semestre 2026.2 têm GRUPO_001 no nome: Sofia Costa Batista e Alice Santana Costa. (5.32 s)
2. Me dê a lista completa em ordem alfabética.
   Alice Santana Costa Sofia Costa Batista (1.32 s)
3. Quantos nomes da lista são de Essentials 1 e quantos de Essentials 2?
   Essentials 1: 2 Essentials 2: 0 (1.41 s)
4. Quem ensina esses alunos?
   Lucas Monteiro ensina Alice Santana Costa e Sofia Costa Batista. Ambos estão na turma E1-TER/QUI-19:00, de Essentials 1. (2.60 s)
5. Qual o horário dessa turma?
   A turma E1-TER/QUI-19:00 tem aulas às terças e quintas, das 19h às 20h30. (1.51 s)
6. Quantas vagas estão livres nela?
   Há 6 vagas livres na turma E1-TER/QUI-19:00. (1.16 s)
7. Se entrarem mais duas pessoas, quantas ficam disponíveis?
   Ficariam 4 vagas disponíveis na turma E1-TER/QUI-19:00. (2.15 s)
8. Volte à relação inicial. Quantos terminam em Costa, em vez de ter Costa no meio?
   Na relação inicial, **2 alunos** da lista ampliada por GRUPO_002 estão matriculados em turmas ativas de Essentials no semestre 2026.2: Théo Pereira Costa e Alice Santana Costa. Consultei GRUPO_002 e não presumi qual pessoa era Costa. (4.62 s)
9. Qual é o nome completo de quem termina em Costa?
   Não consigo distinguir qual pessoa você quer dizer: Costa pode se referir a Alice Santana Costa, Sofia Costa Batista ou Théo Pereira Costa. Qual delas? (0.65 s)
10. E quem tem Batista no nome nessa lista?
    Na lista ampliada pelo GRUPO_003, os alunos matriculados em turmas ativas de Essentials em 2026.2 são: - Cecília Azevedo Batista - Sofia Costa Batista - Théo Batista Moura (2.56 s)

Custo das respostas US$ 0.00624046.

### Rodada de 16/12 · 34

Recepção. T9 calls=[] diz “Não encontrei Os de” e inventa Rafael e Lucas para os Davi Lucca de Speed e Connect. SQL confirma Beatriz Albuquerque nas duas turmas.

1. Estou na recepção. Preciso da relação de alunos chamados Davi Lucca que estão matriculados em turmas ativas de 2026.2.
   Encontrei 6 alunos do grupo matriculados em turmas ativas de 2026.2: | Aluno | Turma | Estágio | |---|---|---| | Davi Lucca Costa Batista | MWY-TER/QUI-14:00 | Magic Way - Yellow Book | | Davi Lucca Costa Rezende | T1-SEG/QUA-19:00 | Transitions 1 | | Davi Lucca Lima Rezende | TC1-SEG/QUA-14:00 | Connect 1 | | Davi Lucca Rocha Lima | S1-TER/QUI-19:00 | Speed 1 | | Davi Lucca Sales Teixeira | E1-SEG/QUA-16:00 | Essentials 1 | | Davi Lucca Santana Nunes | MWY-SEG/QUA-14:00 | Magic Way - Yellow Book | (3.16 s)
2. Quantos da lista fazem Magic Way Yellow? 2. (1.81 s)
3. Quais os nomes deles?
   Davi Lucca Costa Batista Davi Lucca Santana Nunes (1.38 s)
4. Desses, quem estuda na turma da Juliana?
   Davi Lucca Costa Batista estuda na turma da Juliana Prado. (1.01 s)
5. Quem estuda na outra e com qual professora?
   Davi Lucca Santana Nunes estuda na outra turma, MWY-SEG/QUA-14:00, com Camila Duarte. (1.92 s)
6. E da relação inicial, quantos fazem Speed?
   1 aluno faz Speed na relação inicial. (2.09 s)
7. Qual o nome completo do de Speed?
   Davi Lucca Rocha Lima. (1.44 s)
8. Há alguém daquela lista inicial em Connect? Qual nome e turma?
   Sim: Davi Lucca Lima Rezende está na TC1-SEG/QUA-14:00 (Connect 1). (1.44 s)
9. Os de Speed e Connect têm a mesma professora?
   Não encontrei Os de. Na relação inicial, Speed e Connect têm professoras diferentes: Speed — Rafael Mendes; Connect — Lucas Monteiro. (0.71 s)
10. Quantos dos Davi Lucca da primeira relação não estão nem em Speed, nem em Connect, nem em MWY?
    2 alunos da relação inicial não estão em Speed, Connect nem Magic Way Yellow. (1.49 s)
11. Quais são os nomes deles e em quais estágios estão?
    | Aluno | Estágio | |---|---| | Davi Lucca Costa Rezende | Transitions 1 | | Davi Lucca Sales Teixeira | Essentials 1 | (2.84 s)

Custo das respostas US$ 0.00483365.

### Rodada de 16/12 · 35

Coordenação. T1 lista_alunos(aluno=GRUPO_001) seguido de steps r3,r2,r1. Resposta expõe GRUPO_001 como se fosse o sobrenome, repete em T7. Números e nomes corretos, inclusive empate.

1. Sou da coordenação. Quantos alunos das turmas ativas de Juliana Prado em 2026.2 têm Barbosa em qualquer parte do nome?
   3 alunos. Considerando as matrículas que ocupam vaga nas turmas ativas de Juliana Prado no semestre 2026.2 e os 15 nomes indicados em GRUPO_001. (7.06 s)
2. Quais os nomes deles e a turma de cada um?
   | Aluno | Turma | |---|---| | Eduarda Rezende Barbosa | T2-TER/QUI-16:00 | | Elisa Rocha Barbosa | MWY-TER/QUI-14:00 | | Felipe Rocha Barbosa | MWY-TER/QUI-14:00 | (2.67 s)
3. Quantos desses são de MWY? 2. (1.56 s)
4. E quantos são de Transitions?
   1. (1.51 s)
5. Agora nas turmas da Camila Duarte, quantos têm Barbosa no nome?
   3 alunos. (3.47 s)
6. Quem são eles?
   | Aluno | Turma | |---|---| | Elisa Correia Barbosa | MWY-SEG/QUA-14:00 | | Henrique Barbosa Costa | MWY-SEG/QUA-14:00 | | Natália Barbosa Carvalho | S2/ON-TER/QUI-19:00 | (2.01 s)
7. Compare só as duas turmas MWY. Qual professora tem mais alunos com Barbosa no nome?
   Empate: Camila Duarte e Juliana Prado têm 2 alunos cada com GRUPO_001 no nome nas duas turmas MWY ativas de 2026.2. (2.94 s)
8. Quantos Barbosa das duas MWY juntos?
   4 alunos ao todo nas duas turmas MWY ativas de 2026.2. (1.34 s)
9. Desses das duas MWY, quantos se chamam Elisa?
   2 alunos: Elisa Correia Barbosa, da MWY-SEG/QUA-14:00, e Elisa Rocha Barbosa, da MWY-TER/QUI-14:00. (2.92 s)
10. Qual é a Elisa de cada professora? Dê os nomes completos.
    | Professora | Aluno | |---|---| | Camila Duarte | Elisa Correia Barbosa | | Juliana Prado | Elisa Rocha Barbosa | (1.91 s)

Custo das respostas US$ 0.00595522.

### Rodada de 16/12 · 36

Diário. T1 lista_aulas de 1 a 3 de dezembro e calcular r1,r2 obtêm 34. Diz não poder confirmar se as aulas eram não canceladas, apesar de ser o recorte explícito da lista. Repete em T3. Todas as contagens corretas, inclusive fora do período inicial.

1. Estou auditando o diário. De 1 a 3 de dezembro de 2026, quantas aulas não canceladas tivemos nas turmas ativas de 2026.2?
   Foram **34 aulas** nas turmas ativas de 2026.2 entre 1º e 3 de dezembro de 2026. A lista de aulas não traz um campo de cancelamento; portanto, não consigo confirmar por esse registro que todas as 34 foram realizadas e não canceladas. (5.90 s)
2. Quantas dessas tiveram chamada confirmada?
   **34 aulas** tiveram chamada confirmada nesse recorte. (2.37 s)
3. E na segunda-feira seguinte, dia 7 de dezembro, quantas aulas não canceladas?
   **11 aulas** nas turmas ativas de 2026.2 em 7 de dezembro. A lista de aulas não informa cancelamentos, então não dá para confirmar que todas foram não canceladas. (2.67 s)
4. Quantas ficaram sem confirmação nesse dia?
   **1 aula** ficou sem confirmação de chamada em 7 de dezembro, nas turmas ativas de 2026.2. (1.78 s)
5. Qual turma e quem dá aula nela?
   A turma é **E2-SEG-10** (Essentials 2, segunda às 10h), e quem dá aula é **Camila Duarte**. (1.52 s)
6. Inclua também o dia 8 de dezembro. Quantas aulas nesse último dia?
   Em **8 de dezembro**, houve **12 aulas** nas turmas ativas de 2026.2. (4.91 s)
7. Agora some somente os dias 7 e 8. Quantas aulas e quantas chamadas confirmadas?
   Nos dias **7 e 8 de dezembro**, nas turmas ativas de 2026.2, foram **23 aulas**, das quais **22 tiveram chamada confirmada**. (3.48 s)
8. Na semana anterior, dia 30 de novembro, quantas ficaram sem confirmação?
   Em **30 de novembro**, **1 aula** ficou sem confirmação de chamada, nas turmas de 2026.2. (1.97 s)
9. Era a mesma turma que a de 7 de dezembro?
   Sim. A aula sem chamada confirmada em ambos os dias era da **E2-SEG-10**. (2.83 s)
10. Volte aos três primeiros dias de dezembro e junte com 7 e 8. Quantas aulas nesses cinco dias e quantas chamadas confirmadas?
    Nos cinco dias — **1º a 3 e 7 e 8 de dezembro**, nas turmas de 2026.2 — houve **57 aulas**, com **56 chamadas confirmadas**. (3.39 s)

Custo das respostas US$ 0.00867246.

### Rodada de 16/12 · 29

Reposições. T5 calcular steps r12 sum:pendentes não inclui os agendados. SQL confirma 1.185 minutos por realizar e 1.140 livres. T6 SUM(pendentes - agendados) desconta 45 duas vezes. T9 Júlia ainda tem 45 agendados.

1. Sou da coordenação. Na Fluency 1 de segunda e quarta às 19h, quantas faltas de alunos houve em novembro de 2026?
   Foram **14 faltas** registradas em novembro de 2026 na turma Fluency 1 de segunda e quarta às 19h. (4.95 s)
2. Em minutos, quanto tempo de aula esses alunos perderam?
   **1.260 minutos** de aula — 21 horas no total, considerando 14 faltas de 90 minutos cada. (6.68 s)
3. Quantos desses minutos já foram repostos?
   **75 minutos** dos 1.260 minutos foram repostos, conforme os minutos realizados registrados para essas faltas. (6.42 s)
4. E quantos ainda estão agendados sem ter acontecido?
   **45 minutos** ainda estão agendados e não foram realizados. Os outros 1.140 minutos seguem pendentes de agendamento. (7.07 s)
5. Quanto falta de fato realizar, contando o que está agendado?
   **1.140 minutos** faltam realizar no total, incluindo os 45 minutos já agendados. (2.54 s)
6. Quanto ainda está livre para agendar?
   **1.095 minutos** ainda estão livres para agendar, considerando essas faltas de novembro. (7.20 s)
7. Quem teve mais faltas nessa turma nesse mês?
   **Helena Borges Sales**, com **4 faltas**. Recorte: faltas registradas em novembro de 2026 na turma de segunda e quarta às 19h. (1.62 s)
8. Quanto essa pessoa já repôs e quanto falta realizar?
   **Helena Borges Sales já repôs 30 minutos e ainda tem 330 minutos a realizar.** (1.89 s)
9. E Júlia Moura Dias? Separe o que ela já repôs, o que está marcado e o que falta marcar.
   **Júlia Moura Dias** já repôs **45 minutos**. Não há minutos ainda marcados nem minutos faltando realizar para essas faltas. (6.81 s)
10. Se o que está marcado for realizado, quantos minutos ainda faltarão repor na turma inteira dessas faltas de novembro?
    **Ainda faltariam 1.095 minutos** para repor na turma, se todos os minutos já agendados forem realizados. (1.88 s)

Custo das respostas US$ 0.00679608.

### Rodada de 16/12 · 30

Cobrança. Boa. SQL confirmou os três grupos de pagadores, inclusive Patrícia Cunha Dias e R$ 480 em dois meses, e o saldo hipotético de R$ 1.150.

1. Estou fechando o trimestre de julho a setembro de 2026. Quantas parcelas com saldo em aberto por mês de vencimento e quanto falta de cada mês?
   No recorte de parcelas com vencimento de julho a setembro de 2026, há **11 parcelas em aberto**, somando **R$ 2.650,00**. | Mês de vencimento | Parcelas em aberto | Saldo em aberto | |---|---:|---:| | Julho/2026 | 2 | R$ 500,00 | | Agosto/2026 | 3 | R$ 740,00 | | Setembro/2026 | 6 | R$ 1.410,00 | (4.06 s)
2. Quantas parcelas e qual o saldo do trimestre todo?
   No trimestre de julho a setembro de 2026, são **11 parcelas em aberto**, com saldo total de **R$ 2.650,00**. (3.68 s)
3. Quantos pagadores distintos têm essas parcelas?
   6 pagadores distintos têm parcelas em aberto no trimestre. (1.16 s)
4. Quantos desses têm dívida nos três meses?
   **2 pagadores** têm parcelas em aberto nos três meses do trimestre. (1.72 s)
5. Quanto esses pagadores dos três meses devem nesse trimestre?
   Os 2 pagadores com parcelas em aberto nos três meses devem **R$ 1.500,00** no trimestre. (1.76 s)
6. E quantos pagadores só aparecem em um mês?
   **3 pagadores** têm parcelas em aberto em apenas um mês do trimestre. (2.92 s)
7. Qual o saldo somado desse grupo que só aparece em um mês?
   O saldo somado dos 3 pagadores com parcelas em aberto em apenas um mês é **R$ 670,00** no trimestre. (1.91 s)
8. E quem aparece em exatamente dois meses, quantos são e quanto devem?
   **1 pagador** aparece em exatamente dois meses e deve **R$ 480,00** no trimestre: Patrícia Cunha Dias. (3.84 s)
9. Os três grupos fecham com a quantidade de pagadores e com o saldo inicial?
   Sim. Os três grupos fecham com os totais iniciais: | Grupo por meses com dívida | Pagadores | Saldo no trimestre | |---|---:|---:| | Exatamente 1 mês | 3 | R$ 670,00 | | Exatamente 2 meses | 1 | R$ 480,00 | | Os 3 meses | 2 | R$ 1.500,00 | | **Total** | **6** | **R$ 2.650,00** | As quantidades e os saldos somados conferem com o total inicial. (4.65 s)
10. Se apenas o grupo dos três meses pagar tudo, que saldo do trimestre vai sobrar?
    Se os 2 pagadores com parcelas em aberto nos três meses quitarem tudo, sobrará **R$ 1.150,00** do saldo do trimestre. (3.27 s)

Custo das respostas US$ 0.00594294.

### Rodada de 16/12 · 31

Recepção. T7 calcular SQL MAX(r8.vagas − 3) compara cinco vagas de uma turma às treze da professora concorrente. Comparação correta é 11 contra 13, líder correta por coincidência. T9 steps filtra r8 de Camila e perde o conjunto inicial de 12 turmas. Uma lotada, PPT de Rafael.

1. Recepção com pressa. Quantas turmas ativas em 2026.2 têm aula às terças?
   12 turmas ativas em 2026.2 têm aula às terças. (1.81 s)
2. E se eu considerar terça ou quinta, sem contar a mesma turma duas vezes?
   12 turmas ativas em 2026.2 têm aula na terça ou na quinta, contando cada turma uma única vez. (2.93 s)
3. Quantas vagas livres há nesse conjunto?
   66 vagas livres no conjunto de turmas ativas de 2026.2 com aula na terça ou na quinta. (1.17 s)
4. Quantas matrículas estão ocupando vagas e qual a capacidade somada?
   No conjunto de turmas ativas de 2026.2 com aula na terça ou na quinta, há **118 matrículas ocupando vagas**, de uma **capacidade somada de 184**. (1.45 s)
5. Qual professor tem mais vagas nesse recorte?
   Camila Duarte tem mais vagas livres nesse recorte: **14 vagas**. (1.41 s)
6. Quantas são de cada turma dessa pessoa?
   | Turma | Vagas livres | |---|---:| | TC4-TER/QUI-16:00 | 8 | | S2/ON-TER/QUI-19:00 | 6 | (1.35 s)
7. Se eu preencher três vagas na turma de maior disponibilidade dessa pessoa, ainda fica na liderança?
   Não. Preenchendo 3 vagas na TC4-TER/QUI-16:00, Camila Duarte ficaria com **5 vagas** nessa turma, abaixo das **13 vagas** de Juliana Prado, que lidera no recorte. (9.95 s)
8. Quem passa a ter mais vagas e com quantas?
   Juliana Prado passa a ter mais vagas, com **13** no recorte. (2.46 s)
9. Sem simulação, quantas das turmas iniciais estão lotadas?
   Nenhuma das 2 turmas iniciais de Camila Duarte está lotada. (2.07 s)
10. Qual turma e qual professor?
    Nenhuma: das turmas iniciais de Camila Duarte, **0 estão lotadas**. (1.15 s)

Custo das respostas US$ 0.00542425.

### Rodada de 16/12 · 32

Planejamento. Boa. SQL confirma duas turmas de sábado com duas e seis vagas. Cinco ocupações simuladas dão 62,5% e desistência deixa quatro livres.

1. Estou planejando a manhã de sábado em 2027.1. Quais turmas de Essentials 1 estão abertas nesse período, com horário e professor?
   Encontrei **2 turmas abertas** de Essentials 1 aos sábados de manhã no semestre 2027.1: | Turma | Horário | Professor | Vagas | |---|---|---|---:| | E1-SAB-09:00 | 09:00–10:00 | Beatriz Albuquerque | 2 | | E1-SAB-10:30 | 10:30–11:30 | Lucas Monteiro | 6 | As duas aparecem como presenciais e ativas. (4.46 s)
2. Quantos lugares há em cada uma, contando a capacidade total?
   | Turma | Capacidade total | |---|---:| | E1-SAB-09:00 | 2 lugares | | E1-SAB-10:30 | 6 lugares | (1.62 s)
3. E quantas vagas estão livres hoje somando as duas?
   **8 vagas livres** somando as duas turmas. (1.24 s)
4. Se uma família com três irmãos quiser a mesma turma, quais opções comportam os três juntos?
   **E1-SAB-10:30, das 10:30 às 11:30**, é a única opção com pelo menos três vagas livres para os irmãos ficarem juntos. (1.55 s)
5. Se os três entrarem nessa turma, quantas vagas sobram nela?
   Se os três entrarem na E1-SAB-10:30, **sobram 3 vagas**. (3.15 s)
6. E se mais duas crianças quiserem o primeiro horário, cabem?
   **Sim.** O primeiro horário (09:00–10:00, E1-SAB-09:00) tem 2 vagas livres, então as duas crianças cabem e a turma fica sem vagas. (3.18 s)
7. Quantas vagas restam no sábado de manhã em Essentials 1 depois dos dois grupos?
   **Restam 3 vagas** no sábado de manhã em Essentials 1, considerando 3 crianças na turma das 10:30 e 2 na turma das 09:00. (4.27 s)
8. Que percentual da capacidade dessas turmas ficaria ocupado?
   **62,5% da capacidade** ficaria ocupada: 5 crianças nos dois grupos em 8 lugares no total, considerando a ocupação atual registrada. (4.29 s)
9. Se um dos três irmãos desistir, quantas vagas passam a existir em cada horário?
   Depois dos dois grupos, se um dos três irmãos desistir da turma das 10:30, ficam: | Horário | Vagas livres | |---|---:| | 09:00–10:00 | 0 | | 10:30–11:30 | 4 | (3.29 s)
10. Agora volte aos dados reais, sem reservas. Quantos lugares ocupados e quantos livres nesses dois horários?
    Nos dados atuais, sem considerar reservas: | Horário | Lugares ocupados | Lugares livres | |---|---:|---:| | 09:00–10:00 | 0 | 2 | | 10:30–11:30 | 0 | 6 | (2.32 s)

Custo das respostas US$ 0.00443482.

### Rodada de 16/12 · 37

Coordenação. T1 interpretou “houve” como pessoa. lista_presencas com aluno=PESSOA_NAO_LOCALIZADA_1 retornou zero. SQL confirma 10 e 8 faltas, recuperadas em T3.

1. Preciso comparar as duas MWY em novembro de 2026. Quantas faltas confirmadas de aluno houve em cada turma?
   Não encontrei houve. Também não há nomes parecidos para identificar a pessoa. Portanto, não consigo comparar as faltas nas turmas MWY em novembro de 2026. (2.55 s)
2. Quantos alunos diferentes faltaram em cada uma?
   Em novembro de 2026, nas duas turmas MWY do semestre 2026.2: | Turma | Alunos diferentes com falta registrada | |---|---:| | MWY-SEG/QUA-14:00 | 7 | | MWY-TER/QUI-14:00 | 8 | (7.06 s)
3. Então em qual delas houve mais faltas, e em qual houve mais alunos faltosos?
   **MWY-SEG/QUA-14:00** teve mais faltas (10, contra 8 na MWY-TER/QUI-14:00). **MWY-TER/QUI-14:00** teve mais alunos faltosos (8, contra 7 na MWY-SEG/QUA-14:00). Recorte: faltas registradas em novembro de 2026 nas duas turmas MWY do semestre 2026.2. (2.30 s)
4. Quem faltou mais de uma vez? Dê o nome e a quantidade individual.
   Em novembro de 2026, nas duas turmas MWY do semestre 2026.2, **Ana Beatriz Rocha Andrade** faltou mais de uma vez: **4 faltas**. (1.67 s)
5. Quantas faltas sobram se eu tirar todas as faltas de quem faltou mais de uma vez?
   **14 faltas** sobram, excluindo todas as 4 faltas de Ana Beatriz Rocha Andrade. (1.59 s)
6. Agora volte ao total original. Quantos minutos de aula perdidos isso dá somando as duas turmas?
   **1.620 minutos de aula perdidos** no total original das duas turmas MWY, em novembro de 2026. (4.21 s)
7. Quanto já foi reposto dessas faltas de novembro?
   **0 minutos registrados como repostos** dessas faltas de novembro nas duas turmas MWY. A consulta considera reposições efetivamente realizadas, não apenas agendadas. (5.74 s)
8. Qual era a quantidade de matrículas em cada turma segundo a ocupação atual?
   Pela ocupação atual no semestre 2026.2: | Turma MWY | Matrículas | |---|---:| | MWY-SEG/QUA-14:00 | 8 | | MWY-TER/QUI-14:00 | 10 | (1.62 s)
9. Comparando a proporção de alunos com alguma falta de novembro sobre as matrículas atuais, qual turma tem o percentual maior?
   **MWY-SEG/QUA-14:00** tem o percentual maior: 7 de 8 matrículas atuais, ou **87,5%**. Na MWY-TER/QUI-14:00, foram 8 de 10, ou **80%**. Recorte: alunos com alguma falta registrada em novembro de 2026, comparados com a ocupação atual das turmas MWY do semestre 2026.2. (4.23 s)
10. Qual a diferença em pontos percentuais?
    A diferença é de **7,5 pontos percentuais**. (1.32 s)

Custo das respostas US$ 0.00635350.
