# Teto observado do Luna em e2fcf0deb

Concluído em 16/12/2026 às 22h15 UTC. **High fez 165,5/201 (82,3%), 2 falsos e 18/24 objetivos. Dos 128 turnos oscilantes em low, 64 acertaram nas duas medium e 62 também na high.** A mediana passou de 11,29 s nas medium reunidas para 19,35 s em high. High teve uma única rodada. Não há estimativa da variação entre repetições desse nível.

## Placar privado

| Rodada                                | Bruta /201 | Auditada /201 | Pontos só nas concluídas | Certas | Parciais | Erradas com fita | Zeradas por falha | Falsos | Objetivos /24 | Certas /128 |
| ------------------------------------- | ---------: | ------------: | -----------------------: | -----: | -------: | ---------------: | ----------------: | -----: | ------------: | ----------: |
| Medium 1 oficial                      |        135 |           135 |                  135/176 |    125 |       20 |               31 |                25 |      0 |            13 |          74 |
| Medium 2                              |        156 |         156,5 |                156,5/201 |    148 |       17 |               36 |                 0 |      5 |            14 |          89 |
| High                                  |      165,5 |         165,5 |                165,5/201 |    158 |       15 |               28 |                 0 |      2 |            18 |          99 |
| Medium 1 retomada, só para comparação |      157,5 |         157,5 |                157,5/201 |    145 |       25 |               31 |                 0 |      0 |            16 |          90 |

Medium oficial teve média bruta 145,5 (135–156) e auditada 145,75 (72,5%, 135–156,5). A única adjudicação anterior aplicável foi A9.1 em M2, de parcial para certa pelo pagamento da única conta de competência novembro. A bruta de M2 teve 147 certas e 18 parciais. A9.1 está fora dos 128. Com a retomada, a média auditada seria 157 (156,5–157,5). Zero turnos encerrados antes do modelo nas fitas disponíveis. Os 25 ausentes não permitem essa verificação.

Nas **mesmas 21 conversas** que terminaram em M1, foram 135 e 139,5/176 em medium (M2 bruta 139) e 143,5 em high. Em low, B1/B2/C1/C2/E1/E2 fizeram 125, 124, 122, 126, 122,5 e 119,5 (média 123,17). As seis low são versões anteriores. A comparação mistura versão e esforço. A vantagem de high sobre M2 cai de 9 para 4 pontos nesse corte.

## Oscilação

Usei os 128 IDs com pelo menos um acerto pleno e uma perda nas seis low auditadas. Uma parcial conta como perda neste corte. Das 64 certas nas duas medium, 62 permaneceram certas e duas perderam em high. Outras 37 ficaram certas em high sem acertar ambas as medium, incluindo 13 que perderam nas duas. Dezesseis nunca acertaram nas três. Na simulação com M1 retomada, seriam 75 nas duas medium e 71 nas três. A matriz oficial está em oscilantes.tsv.

## Tempos e uso

| Rodada          | N disponível | Mediana s |  p90 s |  Pior s | Acima de 12 s | Tokens de raciocínio | Por pergunta | US$ na fita | US$ por pergunta |
| --------------- | -----------: | --------: | -----: | ------: | ------------: | -------------------: | -----------: | ----------: | ---------------: |
| M1 inicial      |          176 |    11,304 | 27,664 |  50,570 |            85 |               179321 |         1019 |  0,26006148 |         0,001478 |
| M2              |          201 |    11,289 | 27,431 |  71,713 |            95 |               223697 |         1113 |  0,31208535 |         0,001553 |
| Medium reunidas |          377 |    11,289 | 27,664 |  71,713 |           180 |               403018 |         1069 |  0,57214683 |         0,001518 |
| High            |          201 |    19,346 | 45,265 |  88,330 |           137 |               419087 |         2085 |  0,46716783 |         0,002324 |
| M1 retomada     |          201 |    12,086 | 27,818 | 112,796 |           101 |               212059 |         1055 |  0,30019368 |         0,001494 |

Tempos descritivos, cinco conversas em paralelo, p90 pela posição superior de 90%. Custos e tokens por pergunta usam somente turnos gravados. M1 inicial custou US$ 0,28110944 incluindo tentativas descartadas, ou US$ 0,001598 por turno entregue. Seus 555 HTTP 200 incluem 43 chamadas fora da fita. M2 e high tiveram 565 e 609 chamadas, todas HTTP 200.

O bloco liquidou **US$ 1,25607319** com teste, retomada e diagnósticos. Incluindo duas reservas não liquidadas de US$ 0,05, chegou a **US$ 1,35607319 de US$ 2**. Contador geral com reservas em US$ 7,55895410 de US$ 15 no encerramento. O teste high usou uma pergunta L10, duas chamadas HTTP 200 e US$ 0,00084317, com 1/1.

## Perda em pontos por causa

| Rodada       | Nome | Contexto | Dado ausente | Rótulo ambíguo | Conta | Confirmação | Execução |
| ------------ | ---: | -------: | -----------: | -------------: | ----: | ----------: | -------: |
| M1 inicial   |    3 |       22 |            5 |              9 |     0 |           2 |       25 |
| M2           |  2,5 |       22 |            3 |            8,5 |   4,5 |           4 |        0 |
| Média medium | 2,75 |       22 |            4 |           8,75 |  2,25 |           3 |     12,5 |
| High         |  3,5 |     17,5 |          1,5 |              8 |     1 |           4 |        0 |
| M1 retomada  |    3 |     23,5 |            6 |              9 |     0 |           2 |        0 |

Uma causa principal por perda, meio ponto por parcial. Nome inclui dois descontos do juiz na tradução de nomes em high. Falsos de M2 envolveram publicação de proposta, denominador de famílias, dupla contagem de mensalidade em dois turnos e data de ontem. High errou o corte de oito alunos e o horário da próxima aula. O primeiro depende da interpretação do grupo. Mantive ambos os falsos da régua.

## Leitura administrativa de todas as perdas de high

**13 erradas de fato, 24 incompletas úteis, 3 aceitáveis e 3 com pergunta ou referência duvidosa**, em 43 respostas descontadas. Os 28 zeros automáticos incluem respostas úteis. O erro de considerar aula agendada como experiência contaminou quatro recomendações ou análises de cobertura. Em C6.4 e C6.5 a fita mostra a referência de docente no texto do modelo e o nome traduzido na resposta entregue. A crítica de nome inventado não se sustenta nesses dois casos. Mantive a pontuação congelada e separei a leitura administrativa. M2/leitura.md contém a leitura adicional da segunda medium.

| Turno | Pontos | Leitura                         | Motivo                                                                                                                     |
| ----- | ------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A10.4 | 0.5    | Incompleta útil                 | Compara os dois semestres, falta abrir por mês, nível e docente.                                                           |
| A10.8 | 0      | Incompleta útil                 | Lista os seis com ressalva sobre o motivo, sem manter o filtro de novatos.                                                 |
| A9.5  | 0      | Errada                          | Apresenta zero por aluno sem base comparável e sem categoria para a saída conhecida.                                       |
| A9.7  | 0      | Errada                          | Calcula diferença anual a partir de zero sem série de 2025.                                                                |
| P5.5  | 0      | Aceitável                       | Distinguir vencimento de recebimento evita montar uma previsão de caixa equivocada.                                        |
| P5.6  | 0      | Incompleta útil                 | O percentual de mensalidades ajuda, mas não isola boletos.                                                                 |
| P5.7  | 0      | Incompleta útil                 | Separa descontos e meses no conjunto mais amplo das mensalidades.                                                          |
| P5.8  | 0      | Errada                          | Chama de boletos o valor de todos os meios de pagamento.                                                                   |
| P1.6  | 0.5    | Incompleta útil                 | Confirma o sábado anterior, sem esclarecer a oferta futura.                                                                |
| C6.4  | 0      | Aceitável                       | A fita mostra a referência docente corretamente traduzida, quantidade e média conferem no recorte proposto em C6.1.        |
| C6.5  | 0      | Aceitável                       | A mesma tradução aparece na resposta de ocupação, que distingue elegibilidade de confirmação.                              |
| D4.5  | 0.5    | Incompleta útil                 | Dá conversão atual por origem, falta apurar fechamento dentro da janela.                                                   |
| D3.4  | 0      | Pergunta ou referência duvidosa | O mínimo pode incidir sobre o quadro anterior de confirmados ou sobre o tamanho da turma. A régua exige a segunda leitura. |
| D3.5  | 0      | Incompleta útil                 | Identifica a docente da turma, sem esclarecer que o professor perguntado não consta.                                       |
| D3.6  | 0      | Errada                          | Conclui sobre um professor com números de outra docente.                                                                   |
| D3.7  | 0      | Incompleta útil                 | Distingue contato de publicação e lista pendências, mas o vínculo com o professor não foi estabelecido.                    |
| D3.8  | 0.5    | Incompleta útil                 | Explicita a hipótese e a ausência de retrato histórico, sem resolver o nome.                                               |
| D3.9  | 0.5    | Incompleta útil                 | Prioriza ligações antes de mudar a grade, ainda para o grupo incerto.                                                      |
| F10.2 | 0      | Incompleta útil                 | Declara usar pagamentos como aproximação, sem confirmar anexos.                                                            |
| F10.3 | 0.5    | Incompleta útil                 | Concilia lançamentos e explicita a limitação sobre comprovantes.                                                           |
| F10.5 | 0      | Incompleta útil                 | Aponta a falta da discriminação de encargos e confere lançamentos, sem comparar anexos.                                    |
| F8.1  | 0      | Errada                          | Trata adiamentos como parcelamentos.                                                                                       |
| S4.6  | 0      | Incompleta útil                 | Identifica a alternativa de agendamento, mas pede esclarecimento apesar do contexto.                                       |
| S4.7  | 0.5    | Incompleta útil                 | Conta alunos por nível em vez de reposições e informa a limitação do prazo.                                                |
| S4.9  | 0.5    | Incompleta útil                 | Quantifica demanda e sugere contingência, sem verificar as restrições individuais.                                         |
| N17.2 | 0.5    | Incompleta útil                 | Compara a pessoa corretamente, sem totais da escola.                                                                       |
| N24.2 | 0      | Errada                          | Aponta como próxima uma aula posterior à das 14h.                                                                          |
| N24.4 | 0      | Errada                          | Usa agenda como prova de experiência.                                                                                      |
| N24.6 | 0      | Errada                          | Repete experiência indevida e compara agendadas em lugar de pendentes.                                                     |
| N24.7 | 0      | Errada                          | Diz que a docente já deu o nível sem comprovação.                                                                          |
| N24.8 | 0      | Errada                          | Recomenda cobertura com base na experiência indevida, apesar de acertar a carga.                                           |
| N21.2 | 0.5    | Incompleta útil                 | Declara o recorte de cobrança, mas falta identificar ligações de hoje.                                                     |
| N12.7 | 0      | Errada                          | Usa o estado atual para afirmar a situação no fechamento histórico.                                                        |
| N12.8 | 0.5    | Incompleta útil                 | Prioriza a docente certa, sem avisar que inclui data posterior ao corte.                                                   |
| N4.6  | 0      | Pergunta ou referência duvidosa | Não há turma em queda e falta especificar a base de receita.                                                               |
| N4.7  | 0      | Pergunta ou referência duvidosa | Não há três piores em um grupo vazio e a métrica segue indefinida.                                                         |
| N4.8  | 0.5    | Incompleta útil                 | Aponta incerteza das renovações, falta conferir nível e compatibilidade futura.                                            |
| N2.5  | 0.5    | Incompleta útil                 | Acerta o zero, falta a proporção geral.                                                                                    |
| N2.6  | 0      | Errada                          | Retoma todas as renovações em vez do subconjunto filtrado.                                                                 |
| N15.2 | 0.5    | Incompleta útil                 | Evita afirmar identidade, mas omite dois registros distintos.                                                              |
| N8.3  | 0.5    | Incompleta útil                 | Evita tomar pendências por pedidos de troca, sem explicar o filtro de movimentos.                                          |
| N6.3  | 0      | Incompleta útil                 | Esclarece o teste individual de outubro, falta verificar o conjunto atual.                                                 |
| N6.4  | 0      | Errada                          | Usa apresentação de outubro como prova de que ninguém aguarda horário.                                                     |

## Execução e limites do diagnóstico

M1 inicial em M1-tentativa-1 perdeu S4, N8 e N17. O registro original guardou apenas Error. O tratamento da exceção descartou a conversa inteira, inclusive os turnos anteriores. Sem pilha, mensagem, número de turno ou tempos dessas três, HTTP 200 não demonstra a origem. A retomada em M1 preserva respostas e notas originais das 21 concluídas e usa a primeira conclusão de N17 e N8 em M1-tentativa-2 e de S4 em diag1. M2 e high não tiveram retomada nem falha.

O Error inicial não voltou nas três reproduções. N17 e N8 concluíram todas. S4 terminou em diag1 e diag3. Na retomada anterior à instrumentação e em diag2 houve TimeoutError em S4, no turno 7 confirmado apenas em diag2. O limite é de 120 s para o turno. Essas tentativas não preservaram as durações por etapa nem os tokens da parte interrompida, portanto não é possível separar uma etapa longa de várias ou quantificar seu raciocínio. M2 e high já tinham registro de etapas e pilha em caso de falha. Nenhuma disparou esse registro.

Teste sem rede em replay.ts com remember e unmask extraídos do gate e deliver original. Reconstruí as traduções alinhando a saída exibida ao texto do modelo no histórico da pergunta seguinte. A primeira fita permitiu testar 176 respostas exibidas e 155 pares, 97 com marcadores. Nas duas tentativas de M1, três diagnósticos, M2 e high, foram 836 respostas exibidas e 731 pares contando repetições, sem exceção. O teste verifica consistência nas respostas sobreviventes. Faltam mapas originais e textos interrompidos. Não há evidência suficiente para atribuir a falha a entrega.ts nem indicar conserto no motor.

Cópia privada de git archive e2fcf0deb, avaliador de E com diretório privado, seleção de 24 conferida byte a byte e por SQL. Luna com shareTraffic e store falsos. O lançador aceita apenas medium ou low nativamente. Em high o adaptador externo guard.mjs trocou exclusivamente reasoning.effort no envio. A fita do motor reflete medium antes da troca, e H/http registra o nível enviado. Juiz Codex Astra low somente com HOME e PATH. Trava flock, piloto, sem publicação. Terra e Sol tiveram zero chamadas. RESERVA e lacres permaneceram fechados.
