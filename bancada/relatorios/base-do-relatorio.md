# Base para o relatório do chat

Material guardado em 16/12/2026 a pedido do dono, para um relatório futuro. Só dados fictícios. As comparações principais usam o mesmo juiz, 24 conversas e 201 perguntas. A avaliação de análise aberta tem nota separada.

## Luna com pouco raciocínio em `f5569445d`

A média de L1 e L2 foi **152,75/201 (76,0%)**. A diferença entre as rodadas foi de **20,5 pontos** (10,2 pontos percentuais). As duas custaram juntas US$ 0,32809, cerca de US$ 0,00082 por pergunta. As notas são as brutas de Astra, sem ajustes manuais.

| Rodada | Nota /201 | Falsos | Objetivos /24 | Sem resposta | Reescritas | Mediana s | p90 s | Pior s | Acima de 12 s | Custo US$ |
| ------ | --------: | -----: | ------------: | -----------: | ---------: | --------: | ----: | -----: | ------------: | --------: |
| L1     |     142,5 |      3 |            13 |            0 |          1 |      4,41 |  9,51 |  19,72 |            10 |   0,16175 |
| L2     |       163 |      4 |            13 |            0 |          0 |      5,05 | 11,53 |  16,80 |            17 |   0,16634 |

Nos 185 turnos com resposta nas quatro rodadas de Luna com pouco raciocínio, a média passou de 125 em `e2fcf0deb` para 140,75 em `f5569445d`. Esse recorte exclui duas conversas interrompidas na segunda rodada anterior.

### Análise aberta em `f5569445d`

A rodada `Analise` fez **13/24 (54,2%)**. Foram 11 certas, 4 parciais, 9 erradas, um número falso e 2 de 3 objetivos. Custou US$ 0,01876, com mediana de 4,59 s, p90 de 11,54 s e duas respostas acima de 12 s. O custo das três rodadas foi US$ 0,34685.

| Conversa | Nota /8 |                                                                           Observação |
| -------- | ------: | -----------------------------------------------------------------------------------: |
| A1       |     0,5 |  Interpretou saídas como pagamentos e manteve essa leitura depois da menção à turma. |
| A2       |       7 |                     Explicou por que a frequência caiu com o mesmo número de faltas. |
| A3       |     5,5 | Reconheceu a falta de preferências de horário, mas informou 16 vagas onde havia 106. |

**A1, A2 e A3 deixam de ser inéditas a partir desta rodada.** Podem ser usadas para acompanhar regressões. Uma nova avaliação inédita precisa de outras conversas.

## Memória do grupo em `2231b16cf`

**A memória fica desligada e fora da produção.** Luna com pouco raciocínio fez **150,75/201 (75,0%)** de média, 2 pontos abaixo da referência e 12,5 abaixo do mínimo fixado. Os números falsos passaram de 7 para 11 em 402 respostas. Os objetivos alcançados caíram de 26 para 23 em 48 conversas.

### Critério definido antes de rodar

Com a variação de 20,5 pontos entre as duas rodadas de `f5569445d`, exigimos que a nova média superasse a melhor nota anterior (163) e que cada rodada superasse 152,75. Como as notas variam em meios pontos, o **ganho mínimo na média era de 10,5 pontos, chegando a 163,25/201**. Mais de 7 falsos ou qualquer quebra de execução impediriam recomendar a integração. A margem é operacional e duas rodadas não permitem afirmar significância estatística.

Para atribuir uma melhora à recuperação de contexto, exigimos também queda nos erros de contexto perdido ou filtro ignorado nas posições 4 a 9. As seis conversas inéditas do conjunto Grupo, com desvios e retornos, tiveram nota separada. Alternamos a memória no mesmo commit, com conversas independentes. Astra julgou sem receber a identificação da condição.

### Seis passadas de Luna com pouco raciocínio

| Rodada | Conjunto | Memória   |      Nota | Falsos | Objetivos | Retornos |  Custo US$ |
| ------ | -------- | --------- | --------: | -----: | --------: | -------: | ---------: |
| L1     | 24       | Ligada    | 151,5/201 |      5 |     11/24 |        — | 0,18304481 |
| L2     | 24       | Ligada    |   150/201 |      6 |     12/24 |        — | 0,18657717 |
| X1     | Grupo    | Ligada    |   43,5/48 |      2 |       4/6 |     9/12 | 0,04013366 |
| X2     | Grupo    | Desligada |   43,5/48 |      4 |       5/6 |    10/12 | 0,02839493 |
| X3     | Grupo    | Ligada    |   46,5/48 |      1 |       6/6 |    12/12 | 0,03516696 |
| X4     | Grupo    | Desligada |     43/48 |      2 |       5/6 |    10/12 | 0,02814106 |

Nas 24 conversas, os erros de contexto e filtro nas posições 4 a 9 caíram de 40 para 36. As perdas de pontos nas posições 1 a 3 passaram de 17,5 para 18, nas posições 4 a 6 de 47,5 para 46,5 e nas posições 7 a 9 de 31,5 para 36. O custo por pergunta subiu 12,7%.

**Defeito do relógio.** A bancada fixava 14/12/2026 às 12h, mas a memória inseriu a data real de leitura, 16/12, nos mesmos pedidos. Em N21.4 e N21.7 de L2, o chat tratou 16/12 como hoje. Mantivemos as notas originais. Mesmo descontando esses dois falsos, restariam 9, acima do limite de 7. O efeito isolado do relógio não foi medido.

No Grupo, a memória ligada fez **90/96 contra 86,5/96**, com 3 falsos contra 6. Nos retornos fez 21/24 contra 20/24, com 2 falsos de cada lado. Nesse recorte, perdeu um ponto no primeiro par e ganhou dois no segundo. Por pergunta, acrescentou em média 857 tokens de entrada e 188 ms. O conjunto Grupo deixa de ser inédito.

As seis passadas somaram 594 turnos sem falha de execução e custaram **US$ 0,50145859**. Encerramos os testes de Luna. A reserva de US$ 1,05 para uma rodada final de Terra no motor portado depende de autorização separada do dono para ser usada.

## Mesmo código (`e2fcf0deb`), mudando só o modelo e o quanto ele pensa

| Modelo           |         Nota | Números falsos | Sem resposta | Mediana s | p90 s | Pior s | Acima de 12 s | US$ por pergunta respondida |
| ---------------- | -----------: | -------------: | -----------: | --------: | ----: | -----: | ------------: | --------------------------: |
| Luna, pouco, 1ª  |          139 |              6 |            0 |       5,1 |  11,3 |   28,0 |            15 |                      0,0009 |
| Luna, pouco, 2ª  |        122,5 |             10 |           16 |       5,2 |  10,4 |   24,1 |             9 |                      0,0008 |
| Luna, médio, 1ª  |          135 |              0 |           25 |      11,3 |  27,7 |   50,6 |            85 |                      0,0015 |
| Luna, médio, 2ª  |          156 |              5 |            0 |      11,3 |  27,4 |   71,7 |            95 |                      0,0016 |
| Luna, alto       |        165,5 |              2 |            0 |      19,3 |  45,3 |   88,3 |           137 |                      0,0023 |
| Terra 6.1, pouco |        170,5 |              0 |            0 |       4,9 |  11,4 |   41,6 |            19 |                      0,0050 |
| Sol 6.2, pouco   | inconclusivo |              0 |          142 |       4,7 |   8,1 |   14,1 |             1 |                      0,0421 |

Sol concluiu 7 conversas, 59 perguntas: 46 pontos. Nas mesmas 59, Terra fez 56 e Luna 45,5. Dezesseis conversas caíram por limite de uso do provedor e uma pela trava de gasto. O custo do Sol inclui só 33% de entrada em cache, contra 90% do Terra, e não serve para projetar uso normal.

Sonnet 5.5: autorizado, ainda não medido.

## Preço por milhão de tokens, em US$

| Modelo               | Entrada | Entrada em cache | Saída | Fonte                                     |
| -------------------- | ------: | ---------------: | ----: | ----------------------------------------- |
| Luna 6 e Haiku 5.5   |    0,10 |             0,01 |  0,50 | tabela do Lazuli                          |
| Terra 6.1            |       1 |             0,05 |     5 | tabela do Lazuli                          |
| Sol 6.2 e Sonnet 5.5 |       2 |             0,10 |    10 | tabela do Lazuli                          |
| Opus 5.5             |       4 |             0,20 |    20 | tabela do Lazuli                          |
| Astra 6.3            |       8 |             0,40 |    40 | sites de terceiros, a confirmar na OpenAI |

Claude cobra também a escrita de cache, 1,25 vez a entrada.

## O que aprendemos

- Com o mesmo código, trocar o modelo rendeu mais que várias rodadas de ajuste de texto.
- Pensar mais melhora a nota do Luna, mas quadruplica a demora.
- Quase todo o tempo de resposta é do modelo. Banco e cálculo pesam pouco.
- A mesma versão variou 20,5 pontos entre duas rodadas de Luna com pouco raciocínio.
- Das 39 perdas do Terra, 21 vêm de quatro causas nossas: comprovantes fora das listas (8), definição de aluno ativo (6), papel da pessoa citada (4) e aula agendada tratada como experiência (3).
- Uma proteção nossa derrubava respostas com código interno. Causa provada em duas conversas e corrigida depois.

## Onde estão os detalhes

`luna-medio-e-alto.md`, `comparacao-versoes.md`, `comparacao-versoes-final.md`, `terra-e-sol-preparo.md` e `ataques-ao-vivo.md`, no ramo `josiasrfreitas/chat-bancada-colunas`. Placar completo em `bancada/PLACAR.md`.
