# Despesas e parcelas a pagar

## Navegação

As duas tabelas ficam no grupo **Financeiro**, com entradas próprias no menu do Lazuli. Rotas propostas:

- **Despesas** (`/despesas`) reúne os compromissos assumidos pela escola. Uma compra em três parcelas ocupa uma linha. Um aluguel mensal também ocupa uma linha.
- **Parcelas a pagar** (`/parcelas-a-pagar`) reúne os vencimentos. A mesma compra ocupa três linhas e o aluguel tem uma linha por mês previsto.

A ação **Ver parcelas** em uma despesa abre a segunda tabela filtrada pelo identificador do lançamento. Voltar recupera os filtros, a ordenação e a página de origem. Em telas estreitas, os mesmos destinos ficam disponíveis pelo menu do aplicativo.

## Despesas

A ação principal **Nova despesa** abre o formulário em diálogo sobre a tabela. A listagem abre pela **Data de cadastro**, dos lançamentos mais recentes para os mais antigos. Uma conta cadastrada hoje referente a outubro aparece entre as mais recentes. Seu campo **Competência** continua indicando outubro.

Na tabela, dar prioridade a fornecedor, motivo e valor. Para uma compra parcelada, mostrar o valor da compra. Para uma recorrência, identificar o valor mensal e a vigência. O detalhe reúne autoria, data de cadastro, condições e acesso às parcelas.

Filtros sugeridos: fornecedor e motivo. O controle de ordenação funciona sobre o resultado filtrado. Além da ordem inicial confirmada, as opções propostas são inverter a data de cadastro, ordenar por fornecedor e ordenar por competência. Para recorrências, a proposta é usar o mês inicial da vigência nessa ordenação e exibir o período na linha.

## Parcelas a pagar

A tabela abre com as parcelas que têm saldo em aberto, em ordem crescente de vencimento. Isso coloca as vencidas mais antigas antes dos próximos vencimentos e inclui parcelas parcialmente pagas. O filtro de situação permite consultar também as quitadas.

Dar prioridade a vencimento, fornecedor, motivo, valor da parcela e saldo em aberto. Oferecer filtros simples por período de vencimento, fornecedor, motivo e situação. Ao selecionar parcelas, mostrar o total selecionado e a ação **Registrar pagamento**. A ação abre o formulário em diálogo sobre a seleção atual. O detalhe dá acesso à despesa de origem e ao histórico de pagamentos.

## Fluxos de trabalho

| Objetivo                              | Caminho                                                                                                                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registrar uma compra                  | Em **Despesas**, abrir **Nova despesa**, selecionar ou cadastrar fornecedor e motivo, informar valor, competência e vencimento. Para uma compra já paga, registrar os dados do pagamento no mesmo fluxo. |
| Conferir um parcelamento              | Abrir **Ver parcelas** na linha da compra. Conferir as datas, os valores e quanto ainda falta pagar em cada vencimento.                                                                                  |
| Pagar um fornecedor                   | Em **Parcelas a pagar**, selecionar uma ou mais parcelas do fornecedor. Conferir quanto será pago em cada uma e o saldo restante. Informar data, método e comprovante opcional.                          |
| Conferir ou desfazer um pagamento     | Abrir o histórico pela parcela. O pagamento identifica autor, data e parcelas atingidas. Antes de confirmar a reversão, mostrar os valores que voltarão a ficar em aberto e pedir o motivo.              |
| Reajustar ou encerrar uma recorrência | Abrir o compromisso em **Despesas**. Para um reajuste, escolher o mês e o alcance da mudança. Para encerramento, escolher o último mês devido.                                                           |

## Vocabulário das telas

| Rótulo            | Significado                                    |
| ----------------- | ---------------------------------------------- |
| Competência       | Mês ao qual a despesa se refere.               |
| Data de cadastro  | Quando a equipe registrou a despesa no Lazuli. |
| Vencimento        | Data limite para pagar uma parcela.            |
| Data do pagamento | Dia em que a escola fez o pagamento.           |
| Saldo em aberto   | Quanto ainda falta pagar naquela parcela.      |

## Componentes e crescimento das listas

Reutilizar a navegação do aplicativo, a tabela operacional com paginação e os controles de filtro e ordenação. A seleção de parcelas e o resumo de pagamento seguem a interação de Recebíveis. A proposta é guardar filtros, ordenação e página na URL e usar o vínculo com a despesa para abrir suas parcelas mesmo quando já estiverem quitadas. O detalhamento dos componentes está no [briefing](DESIGN_BRIEF.md).
