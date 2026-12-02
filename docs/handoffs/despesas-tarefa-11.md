# Despesas · tarefa 11 · reajustar ou encerrar a recorrência

**Concluída em 02/12/2026 na branch `feat/catalogo-estagios`.** O aceite no Orca, a conferência no PostgreSQL e os disparos reais do Hatchet fecharam o item 11. O checklist registra as 11 tarefas concluídas. [Checklist de Despesas](../../.design/despesas/TASKS.md) · [Evidências da tarefa 11](logs/despesas-tarefa-11.txt).

O detalhe acessado por **Ver parcelas** oferece **Reajustar valor** e **Encerrar recorrência**. A API e o worker serializam as alterações na linha da despesa. O encerramento conserva as parcelas com histórico e retira da previsão as posteriores sem pagamento. [Detalhe da despesa](../../apps/web/src/features/expenses/pages.tsx) · [Alteração da regra](../../packages/api/src/finance/internal/change-expense-recurrence.ts) · [Extensão pelo worker](../../packages/worker-handlers/src/finance/expense-forecast.ts).

A bateria completa fica para integração ou CI. A próxima fase é o QA integrado das 11 tarefas. [Handoff de QA](despesas-qa.md). O handoff inicial e a evidência da tarefa 10 estão no commit de referência. [Handoff em a5ca6618](https://github.com/josiasrfreitas/lazuli/blob/a5ca661898a6915ba5b6e88e3483aac682243a02/docs/handoffs/despesas-tarefa-11.md) · [Log da tarefa 10](logs/despesas-tarefa-10.txt).
