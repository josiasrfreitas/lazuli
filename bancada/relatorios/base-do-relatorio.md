# Base para o relatório do chat

Material guardado em 16/12/2026 a pedido do dono, para um relatório futuro. Só dados fictícios. Notas do mesmo juiz, nas mesmas 24 conversas e 201 perguntas.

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
- Uma rodada só engana: a mesma versão já variou 16 pontos.
- Das 39 perdas do Terra, 21 vêm de quatro causas nossas: comprovantes fora das listas (8), definição de aluno ativo (6), papel da pessoa citada (4) e aula agendada tratada como experiência (3).
- Uma proteção nossa derrubava respostas com código interno. Causa provada em duas conversas e corrigida depois.

## Onde estão os detalhes

`luna-medio-e-alto.md`, `comparacao-versoes.md`, `comparacao-versoes-final.md`, `terra-e-sol-preparo.md` e `ataques-ao-vivo.md`, no ramo `josiasrfreitas/chat-bancada-colunas`. Placar completo em `bancada/PLACAR.md`.
