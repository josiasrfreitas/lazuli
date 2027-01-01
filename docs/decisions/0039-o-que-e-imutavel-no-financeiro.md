# O que é imutável no financeiro e o que pode ser reescrito

Status: Proposed
Decision date: Unknown
Supersedes: None
Superseded by: None
Implementation evidence: [pagamento](../../packages/api/src/finance/internal/payment-store.ts), [estorno](../../packages/api/src/finance/internal/payment-reversals.ts), [remanejamento](../../packages/api/src/finance/internal/contract-restructure.ts), [ficha do aluno](../../packages/api/src/finance/internal/student-ledger-save.ts), [rescisão](../../packages/api/src/finance/internal/contract-termination.ts)

## Contexto

A [ADR 0007](0007-model-receivables-as-a-payer-scoped-derived-ledger.md) diz que situação e saldo são calculados a partir dos registros, e não gravados. Ela não diz quais registros podem mudar depois. A [ADR 0011](0011-use-a-common-domain-record-lifecycle.md) diz que o sistema marca como removido em vez de apagar.

Hoje a data e o valor de uma parcela podem ser mudados pelo remanejamento, pela ficha do aluno, pela negociação, pela edição de uma cobrança avulsa e pela taxa de matrícula. Cada operação foi escrita com as próprias regras. A maioria segue o mesmo padrão. Este registro escreve esse padrão para que as exceções apareçam como erro.

## Regra

1. **Dinheiro que entrou ou saiu nunca é reescrito nem apagado.** Um erro se corrige com um estorno e um registro novo.
2. **O que foi combinado pode mudar, se o valor antigo ficar guardado.** Junto dele ficam quem mudou, quando e por quê.
3. **Cobrança quitada não muda por arrasto.** Ela só muda quando alguém escolhe aquela cobrança, vê a prévia e confirma. Os recebimentos são recalculados na mesma gravação.
4. **Nada some do banco.** Retirar é marcar como retirado.
5. **Desfazer volta só o que aquela operação fez.** Se algo mudou depois, recusa e diz o que mudou.

## O que é imutável

| Registro                                 | O que não muda depois de gravado                             |
| ---------------------------------------- | ------------------------------------------------------------ |
| Pagamento de aluno                       | pagador, data, valor, forma, taxa do cartão                  |
| Distribuição do pagamento                | pagamento, parcela e valor                                   |
| Estorno                                  | pagamento de origem, distribuição, tipo, data, valor, motivo |
| Pagamento a fornecedor e o estorno dele  | todos os campos                                              |
| Ajuste (juros, multa, desconto)          | parcela, tipo e valor. Para mudar, sai um e entra outro      |
| Negociação, renegociação e remanejamento | o que foi encontrado e o que foi combinado                   |
| Contrato que já tem pedido               | pagador e aluno                                              |
| Histórico da ficha                       | o antes e o depois de cada mudança                           |

Um registro imutável ainda pode receber a marca de retirado ou desfeito, com quem, quando e por quê. Essa marca não altera os campos da tabela. Pagamento e distribuição não recebem nem essa marca: só o estorno fala por eles.

Ligar um registro ao outro e anotar o número da operação na mesma gravação faz parte de criar, não de mudar.

## O que cada operação pode reescrever

| Operação                | Pode reescrever                                                             | Condição                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Remanejamento           | data, valor, número e condições da parcela; término e condições do contrato | contrato em vigor; parcela sem negociação para mudar a data; sem pagamento nem dispensa para mudar o valor                             |
| Ficha, uma cobrança     | data, valor, descrição e condições                                          | prévia igual ao resultado; recebimentos recalculados. Mudar a data de uma negociada desfaz a negociação, e a prévia precisa dizer isso |
| Ficha, várias cobranças | os mesmos campos                                                            | as quitadas ficam como estão                                                                                                           |
| Taxa e cobrança avulsa  | data e valor                                                                | a mesma regra da ficha para uma cobrança                                                                                               |
| Negociação              | data da parcela                                                             | a data anterior fica na negociação                                                                                                     |
| Renegociação            | nada                                                                        | só acrescenta ajustes                                                                                                                  |
| Rescisão                | dispensa as parcelas em aberto; encerra o contrato                          | as parcelas mantêm data e valor                                                                                                        |
| Cancelamento            | marca a cobrança como cancelada                                             | sem dinheiro recebido nela                                                                                                             |
| Despesa recorrente      | valor das parcelas futuras e data final                                     | só parcelas que nunca tiveram pagamento                                                                                                |

Totais do pedido e da venda de livro acompanham as parcelas. Eles são um resumo, não um combinado à parte.

## O que precisa continuar recuperável

Para toda reescrita, alguém consegue responder, sem refazer contas:

- qual era a data, o valor ou a condição antes;
- quem mudou, quando e por quê;
- qual operação mudou.

O valor antigo fica em campos, e não só numa frase da atividade. A frase serve para ler, não para desfazer.

Dispensa, cancelamento, liberação por rescisão e devolução após o fim do contrato são motivos diferentes. Precisam ser distinguíveis sem ler o texto do motivo.

## Como desfazer trata o que veio depois

- O pedido diz exatamente qual registro será desfeito. Se outro tomou o lugar dele, recusa.
- Se a mesma cobrança ou condição mudou depois, recusa e diz o que fazer primeiro.
- Recebimento posterior nunca é retirado por um desfazer. Ou ele continua cabendo na cobrança, ou o desfazer recusa. Vale também quando a parcela foi quitada depois: ela mantém as condições com que foi quitada.
- O registro desfeito continua legível, inclusive o do contrato que tinha sido encerrado.

Desfazer a ficha segue uma exceção já existente: se só as condições do contrato mudaram depois, a cobrança volta já calculada com as condições novas.

## Consequências

Este registro não muda comportamento. O código segue a regra na maior parte, e a regra não foi ajustada para caber nos pontos abaixo. Eles viram trabalho a fazer, depois do aceite. Foram encontrados lendo o código; cada um precisa de um teste que o reproduza antes da correção.

**Mudam o que o aluno deve:**

- Retirar um recebimento de contrato encerrado dá resultados diferentes. Na tela de pagamentos, a mensalidade com vencimento depois do fim não volta a ser cobrada. Na ficha, volta.
- Desfazer a rescisão reabre uma mensalidade cancelada depois dela, se antes disso o recebimento dessa mensalidade tinha sido retirado.
- O desconto criado por um estorno após o fim do contrato tem o valor reescrito no lugar. Se alguém muda o desconto na ficha, o estorno seguinte escreve numa linha já retirada e a cobrança fica maior do que deveria.

**Mostram ou travam errado:**

- Mudar o desconto na ficha pode retirar o desconto de uma renegociação, que continua listada como válida.
- O servidor aceita remanejar contrato encerrado. Depois disso, nem o remanejamento nem a rescisão podem ser desfeitos.
- Taxa, cobrança avulsa e ficha têm regras diferentes para mudar valor depois de um recebimento.
- Ajuste ou negociação já desfeitos ainda impedem editar cobrança avulsa; negociação desfeita ainda impede editar a taxa.

**Perdem rastro:**

- Mudar a quantidade de parcelas de uma cobrança avulsa apaga as parcelas antigas. Tirar um livro planejado também apaga.
- Desfazer a rescisão limpa do contrato os dados dela. Sobra só a frase na atividade.
- Uma devolução pode ser retirada sem autor nem motivo na própria linha, e pode passar a apontar para outro pagamento.
- O histórico da ficha é reescrito quando multa e juros voltam divididos de outro jeito.
- Mudar o valor de uma despesa recorrente não guarda o valor antigo nem quem mudou.
- Os juros lançados por uma renegociação não apontam para ela.

O banco hoje só garante que pagador e aluno não mudam em contrato com pedido. Proteger pagamento e distribuição do mesmo jeito é uma melhoria possível, e não parte desta proposta.

## Perguntas para o dono

1. **Mês fechado deve travar mudanças com data antiga?** Sim ou não. Recomendo **não, por ora**. Custo: o relatório de um mês passado continua podendo mudar. Com sim, é preciso criar o fechamento e checá-lo em toda operação.
2. **Renegociação deve ter "Desfazer"?** Sim ou não. Recomendo **sim**. Custo: uma entrega pequena e uma coluna nova no banco. Com não, um erro é acertado parcela por parcela.
3. **Remanejar contrato encerrado deve ser recusado?** Sim ou não. Recomendo **sim**. Custo: para mudar o contrato, primeiro se desfaz o encerramento. Uma cobrança isolada continua mudando pela ficha.
4. **O valor de uma cobrança que já recebeu dinheiro muda com prévia, ou só depois de retirar o recebimento?** Recomendo **com prévia**, uma cobrança por vez. Custo: taxa e cobrança avulsa passam a seguir o caminho da ficha. Com a outra opção, cada correção vira três passos.
5. **Quem pode desfazer rescisão e mudar cobrança paga: coordenação e administração, como hoje, ou só administração?** Recomendo **como hoje**. Custo: o erro é corrigido, não impedido. Com a outra opção, a coordenação passa a depender da administração.

A regra acima já supõe as respostas recomendadas em 3 e 4. Se a resposta for outra, mudam só as linhas de remanejamento, ficha, taxa e cobrança avulsa na tabela de operações.
