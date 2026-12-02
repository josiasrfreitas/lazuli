# Despesas · tarefa 6 concluída

Branch `feat/catalogo-estagios`. Aceite em 02/12/2026, commit `135cce93`. Desde a referência da tarefa 5 (`a76798df`), o único commit anterior a esta implementação foi o handoff `8ee88413`.

Em **Despesas → Nova despesa**, a opção **Compra já paga em dinheiro** registra a compra, as parcelas e a saída na mesma transação. O resumo é compartilhado com **Registrar pagamento**. No Orca, a compra de R$ 73,90 apareceu uma vez após recarregar. A parcela ficou paga, com saldo zero, e tanto o cadastro quanto o histórico identificaram Ana do Caixa.

O [item 6 do checklist](../../.design/despesas/TASKS.md) descreve o aceite visual e as falhas simuladas. O [log de validação](logs/despesas-tarefa-6.txt) registra as contagens antes e depois das tentativas, as autorias e os resultados dos testes em PostgreSQL descartável.

A próxima tarefa e a instrução de continuidade estão no [handoff da tarefa 7](despesas-tarefa-7.md).
