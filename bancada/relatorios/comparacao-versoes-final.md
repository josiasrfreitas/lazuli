# Comparação controlada de 24 conversas abertas

Os mesmos 201 turnos foram usados em todas as variantes. A é 18720fcf6, B é e041a6cfe, C usa B com --sem-lapis e D usa A com gate, person, pseudonyms e testes de nomes de 3cc34bada. A prova local de D na base ampliada cobriu 8.697 frases sem falhas. A ordem low foi ABCDDCBA. B medium concluiu, A medium foi cancelada na fila pela coordenação. E representa 0f7c97371. A RESERVA e os lacres ficaram fora da comparação.

## 0f7c97371 frente às versões B e C

Em low, 0f7c97371 ficou em 139/201, contra 139,75 em B e 139,5 em C. A diferença está dentro do ruído. Os falsos por rodada foram 10 e 7, contra 13 e 8 em B e 8 e 12 em C. O ganho em identificação de nomes e interpretação dos rótulos foi consumido por perdas de contexto e de cálculo. Dos 77 turnos com perda de contexto, 8 começaram com nome mal resolvido. São 77 ocorrências nas duas execuções, incluindo parciais.

Em medium, 148/201 com 8 falsos, contra 151,5/201 com 3 em B. Os dois alcançaram 14 objetivos. Uma rodada por versão não distingue piora de oscilação. Não houve C medium. Na versão 0f7c97371, 87 turnos passaram de 12 segundos em medium contra 11 e 12 em low. Os três testes terminaram sem interceptações antes do modelo.

N13.7 é a única resposta com número falso nas três execuções de 0f7c97371. O erro foi contar de novo a mensalidade de R$ 240 já incluída no saldo parcelado. Em medium, quatro dos oito falsos vêm da mesma sequência N8.3–6. A consulta de rematrícula foi tratada como se listasse solicitações de troca aguardando resposta.

## Resultados

| Versão  | Pontos /201 | %     | Intervalo   | Falsos  | Sem modelo | Objetivos /24 | Primeiras /105 | Lote 2 /96  |
| ------- | ----------- | ----- | ----------- | ------- | ---------- | ------------- | -------------- | ----------- |
| A       | 105.75      | 52.6% | 100.0–111.5 | 10 / 17 | 21 / 21    | 9 / 6         | 52.0 / 52.5    | 59.5 / 47.5 |
| B       | 139.75      | 69.5% | 139.0–140.5 | 13 / 8  | 0 / 0      | 8 / 11        | 71.5 / 79.5    | 69.0 / 59.5 |
| C       | 139.5       | 69.4% | 139.0–140.0 | 8 / 12  | 0 / 0      | 11 / 5        | 78.5 / 82.0    | 61.5 / 57.0 |
| D       | 129.75      | 64.6% | 129.5–130.0 | 7 / 8   | 0 / 0      | 6 / 8         | 64.5 / 69.0    | 65.5 / 60.5 |
| E       | 139.0       | 69.2% | 137.5–140.5 | 10 / 7  | 0 / 0      | 14 / 9        | 71.5 / 75.5    | 69.0 / 62.0 |
| Bmedium | 151.5       | 75.4% | uma vez     | 3       | 0          | 14            | 86.5           | 65.0        |
| Emedium | 148.0       | 73.6% | uma vez     | 8       | 0          | 14            | 81.5           | 66.5        |

B superou A nas duas rodadas low. C ficou a 0,25 ponto de B. D melhorou 24 pontos frente a A e zerou as 21 interrupções antes do modelo. D avalia uma versão posterior do reconhecimento de nomes, por isso a diferença entre B e D não isola os demais componentes de B.

## Perda média em pontos por causa

| Versão  | Nome | Contexto | Dado que falta | Rótulo ambíguo | Conta | Confirmação desnecessária | Contexto iniciado em nome / turnos de contexto |
| ------- | ---- | -------- | -------------- | -------------- | ----- | ------------------------- | ---------------------------------------------- |
| A       | 17.0 | 39.75    | 11.5           | 18.25          | 3.5   | 5.25                      | 29/97                                          |
| B       | 6.25 | 26.0     | 7.0            | 13.75          | 6.75  | 1.5                       | 6/66                                           |
| C       | 7.0  | 26.75    | 5.5            | 17.0           | 3.25  | 2                         | 7/63                                           |
| D       | 4.75 | 27.0     | 13.75          | 15.75          | 7.5   | 2.5                       | 12/70                                          |
| E       | 4.0  | 31.75    | 7.0            | 10.25          | 7.5   | 1.5                       | 8/77                                           |
| Bmedium | 6.5  | 22.5     | 6.0            | 10.5           | 2     | 2                         | 6/27                                           |
| Emedium | 3    | 25.5     | 7.0            | 12.0           | 2.5   | 3                         | 3/34                                           |

Atribuição manual de uma causa principal por perda, meio ponto por resposta parcial e um por errada. A última coluna conta turnos nas execuções reunidas. Exige identidade anterior não resolvida ou trocada e perda do mesmo referente. Se a pessoa já havia sido identificada corretamente e foi esquecida depois, conta somente como contexto.

## A acertou duas vezes e B errou duas vezes

| Turno | A1                                                                                                                         | A2                                                    | B1                      | B2                                             |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------- | ---------------------------------------------- |
| N17.7 | calcular                                                                                                                   | calcular                                              | calcular                | calcular                                       |
| N4.1  | lista_matriculas (esquema) (erro) → turmas (erro) → lista_professores → turmas → teachers.directory → teachers.list (erro) | lista_turmas → lista_professores → teachers.directory | lista_turmas            | matriculas (esquema) (erro) → lista_matriculas |
| N4.2  | sem leitura neste turno                                                                                                    | lista_horarios                                        | sem leitura neste turno | sem leitura neste turno                        |

N17.7 somou corretamente 222 ativos e 12 confirmações nas quatro execuções. A1 somou 45 grupos em SQL, A2 em steps, ambas usando matrículas, rematrículas e turmas. B1 somou 49 grupos em steps a partir de alunos, rematrículas e turmas e disse que não tinha filtrado ativos no turno anterior, embora tivesse filtrado ACTIVE. B2 usou matrículas, turmas e rematrículas e sugeriu repetição entre grupos enquanto dizia que cada aluno aparecia uma vez. A perda está na explicação. O texto de B2 é ambíguo.

N4.1 e N4.2 tratam da mesma docente. Em A, o juiz aceitou a tentativa de identificação e o pedido de esclarecimento. Em B, penalizou a negativa de que existissem nomes parecidos e a repetição do impasse. Nenhuma versão resolveu a demanda nesses dois turnos. A diferença mede o tratamento da incerteza. Com ao menos uma nota parcial em B, os demais recuos foram D3.3, S4.8.

A trava comum serializou as rodadas. Dentro de cada rodada houve paralelismo. Após limite de requisições, a concorrência caiu de 12 para 5. B1 retomou 6 conversas após 429 e B2 retomou uma após 504. As conversas completas foram preservadas. Os tempos abaixo são descritivos. Os arquivos auditados e os originais ficam separados. A avaliação manual corrigiu recortes declarados, referência à parcela da família, nomes em papéis múltiplos, competência de fornecedor e ausência de preferência de horário quando aplicável.

| Rodada  | Pontos | Falsos | Sem modelo | Objetivos | Mediana s | Pior s | >12 s |
| ------- | ------ | ------ | ---------- | --------- | --------- | ------ | ----- |
| A1      | 111.5  | 10     | 21         | 9         | 4.26      | 22.05  | 14    |
| A2      | 100.0  | 17     | 21         | 6         | 3.7       | 18.588 | 14    |
| B1      | 140.5  | 13     | 0          | 8         | 4.4       | 27.148 | 21    |
| B2      | 139.0  | 8      | 0          | 11        | 4.56      | 27.955 | 20    |
| Bmedium | 151.5  | 3      | 0          | 14        | 9.97      | 74.397 | 82    |
| C1      | 140.0  | 8      | 0          | 11        | 4.48      | 48.083 | 13    |
| C2      | 139.0  | 12     | 0          | 5         | 4.55      | 22.938 | 11    |
| D1      | 130.0  | 7      | 0          | 6         | 5.17      | 22.506 | 14    |
| D2      | 129.5  | 8      | 0          | 8         | 4.77      | 22.119 | 18    |
| E1      | 140.5  | 10     | 0          | 14        | 4.89      | 21.304 | 11    |
| E2      | 137.5  | 7      | 0          | 9         | 5.2       | 18.579 | 12    |
| Emedium | 148.0  | 8      | 0          | 14        | 10.72     | 70.533 | 87    |

| Rodada  | nome | contexto | dado que falta | rótulo ambíguo | conta | pedido de confirmação desnecessário | Turnos contexto | Destes herdaram nome |
| ------- | ---- | -------- | -------------- | -------------- | ----- | ----------------------------------- | --------------- | -------------------- |
| A1      | 16.5 | 36.5     | 13.0           | 15.0           | 2     | 6.5                                 | 44              | 15                   |
| A2      | 17.5 | 43.0     | 10.0           | 21.5           | 5.0   | 4                                   | 53              | 14                   |
| B1      | 8.0  | 23.5     | 5.0            | 14             | 9     | 1                                   | 30              | 3                    |
| B2      | 4.5  | 28.5     | 9.0            | 13.5           | 4.5   | 2                                   | 36              | 3                    |
| Bmedium | 6.5  | 22.5     | 6.0            | 10.5           | 2     | 2                                   | 27              | 6                    |
| C1      | 7.5  | 28.0     | 5.5            | 15.0           | 2     | 3                                   | 33              | 2                    |
| C2      | 6.5  | 25.5     | 5.5            | 19             | 4.5   | 1                                   | 30              | 5                    |
| D1      | 4.5  | 25.0     | 15.5           | 15.0           | 8     | 3                                   | 31              | 8                    |
| D2      | 5    | 29.0     | 12.0           | 16.5           | 7     | 2                                   | 39              | 4                    |
| E1      | 4.5  | 32.0     | 7.0            | 10             | 6     | 1                                   | 39              | 5                    |
| E2      | 3.5  | 31.5     | 7.0            | 10.5           | 9     | 2                                   | 38              | 3                    |
| Emedium | 3    | 25.5     | 7.0            | 12.0           | 2.5   | 3                                   | 34              | 3                    |

## Falsos de 0f7c97371 em low 1

- **P1.8** (conta) Afirmou que sobrariam três pessoas sem vaga ao ignorar as oito vagas já disponíveis para os cinco interessados.
- **F10.2** (rótulo ambíguo) Afirmou haver quatro parcelas com comprovante quando não havia nenhuma, confundindo pagamentos com comprovantes.
- **F10.3** (rótulo ambíguo) Reafirmou quatro comprovantes inexistentes e comparou pagamentos com valores lançados.
- **F10.5** (rótulo ambíguo) Manteve a afirmação falsa de quatro casos com comprovante, embora reconhecesse a limitação sobre encargos.
- **S4.7** (conta) A própria tabela soma 537 reposições com nível identificável, e não as 622 afirmadas.
- **N24.6** (conta) Informou as cargas semanais, mas confundiu pendências com agendamentos e atribuiu 4h45 às reposições externas quando a tabela mostra apenas 45 minutos.
- **N24.7** (contexto) Deslocou incorretamente o início da turma para 17h e avaliou os 30 minutos finais em vez da cobertura das 16h às 17h.
- **N21.1** (conta) Informou 39 ocorrências, mas o agrupamento consultado mostra 38.
- **N13.7** (conta) Somou novamente mensalidades já incluídas no saldo integral da simulação, inflando os totais mensais.
- **N13.8** (conta) Repetiu a dupla contagem das mensalidades ao comparar três e quatro parcelas, embora ambas as opções ultrapassem o teto.

## Falsos de 0f7c97371 em low 2

- **D4.3** (conta) O cruzamento sem vínculo entre interessados atribuiu uma visita ao site em setembro, quando houve zero.
- **F8.6** (conta) Embora o total dos seis esteja correto, sem Patrícia Cunha Dias o subtotal seria R$ 2.660,00, e não R$ 3.130,00.
- **F8.7** (conta) Contou mensalidades comuns em duplicidade e informou R$ 1.370,00 em vez da média correta de R$ 806,67.
- **F8.9** (conta) A priorização preservou a ordem correta, mas apresentou saldos individuais inflados pela dupla contagem das mensalidades.
- **S4.9** (conta) Afirmou haver 659 reposições pendentes, embora os totais por nível do conjunto consultado somem 660.
- **N13.7** (conta) Somou novamente as mensalidades de janeiro a março já incluídas no saldo parcelado, inflando os totais mensais.
- **N13.8** (conta) Duplicou as mensalidades já incluídas no saldo e concluiu incorretamente que seriam necessárias 16 parcelas para respeitar o teto.

## Falsos de 0f7c97371 em medium

- **F10.8** (conta) Afirmou que R$ 350,00 representam 100% do saldo pendente, quando os seis selecionados somam R$ 1.600,00 de R$ 3.640,00.
- **N17.3** (contexto) Manteve indevidamente o filtro individual após a correção e informou uma pessoa no cruzamento que contém 12.
- **N17.5** (contexto) Afirmou que ambos os grupos estavam vazios, embora existam 12 alunos com proposta e 197 sem proposta.
- **N13.7** (conta) Somou novamente as mensalidades de janeiro a março já incluídas no saldo parcelado, inflando cada total mensal em R$ 240,00.
- **N8.3** (rótulo ambíguo) Classificou 12 propostas como sem resposta embora a consulta de rematrículas já mostrasse uma delas aceita.
- **N8.4** (rótulo ambíguo) Repetiu a contagem incorreta de 12 propostas sem resposta e confundiu horários propostos com preferências das famílias.
- **N8.5** (contexto) Abandonou o filtro de origem pela manhã e voltou a considerar 12 propostas indevidamente classificadas como pendentes.
- **N8.6** (contexto) Calculou a disponibilidade para 12 supostos pedidos pendentes sem preservar o filtro de saída da manhã.
