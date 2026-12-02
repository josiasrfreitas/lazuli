# Despesas · tarefa 6 · lançar uma compra já paga

Branch `feat/catalogo-estagios`. Referência `a76798df`, aceite da tarefa 5. A tarefa 6 aguarda confirmação do usuário. O escopo e o critério de aceite estão no [item 6 do checklist](../../.design/despesas/TASKS.md).

**Primeira ação após a confirmação.** Execute `git pull --ff-only origin feat/catalogo-estagios`, confira o que mudou desde a referência e leia `AGENTS.md`, o item 6 e os guias de frontend e testes. Acompanhe uma submissão de **Nova despesa** até a transação de criação. Localize também a transação e a proteção contra repetição de **Registrar pagamento** antes de decidir como integrá-las.

## Objetivo e aceite

Em **Despesas → Nova despesa**, permitir registrar a compra e o pagamento em dinheiro na mesma confirmação, reaproveitando o resumo de pagamento. Depois de recarregar, conferir uma compra em **Despesas**, a parcela paga com saldo zero em **Ver parcelas** e a autoria de cada registro. Exercitar falha e nova tentativa. Uma confirmação bem-sucedida precisa produzir exatamente uma compra e uma saída. Uma falha na gravação precisa preservar a consistência dos dois registros.

## Ponto de partida

- Formulários e resumo em `apps/web/src/features/expenses/new-expense-dialog.tsx` e `apps/web/src/features/expenses/supplier-payment-dialog.tsx`. Listas e histórico em `apps/web/src/features/expenses/pages.tsx` e `apps/web/src/features/expenses/supplier-payment-history.tsx`.
- Gravações em `packages/api/src/finance/internal/expenses.ts` e `packages/api/src/finance/internal/supplier-payments.ts`. Siga a [decisão sobre a API pública de Finanças](../decisions/0018-expose-finance-through-one-module-api.md).
- Evidências existentes em `packages/api/test/finance/supplier-payments.integration.test.ts`, `packages/api/test/finance/expenses.transport.test.ts` e nos contratos de formulário em `apps/web/test/features/`. Use o [guia de testes](../testing/README.md) e o [guia de frontend](../frontend/README.md).

## Verificações realizadas e pendências

A [tarefa 5](despesas-tarefa-5.md) comprovou o pagamento posterior ao cadastro, com autoria, rateio, idempotência, filtros e histórico. O fluxo da tarefa 6 ainda precisa de implementação e de evidências próprias para a confirmação conjunta, a falha e a repetição.

Na nuvem, `pnpm workspace:setup full` aplicou as migrações ao banco existente. O Orca conseguiu acessar a aplicação do worktree na porta 3000. Para o aceite da tarefa 5, o servidor usou um PostgreSQL descartável com dados de exemplo. Para a tarefa 6, preserve o banco de desenvolvimento, use PostgreSQL temporário para os testes e registre no checklist os resultados da interface, das falhas simuladas e da persistência. Reserve a bateria completa para a entrega ou CI.

## Continuidade

Ao concluir cada tarefa ou fase, escreva e publique no repositório um handoff para a próxima, mesmo que você próprio vá continuá-la. Se parar com uma tarefa em aberto, atualize o handoff dela com o ponto exato de retomada. Inclua a branch, o commit de referência, o próximo objetivo e seu critério de aceite, os arquivos relevantes, as verificações realizadas, as pendências e a primeira ação concreta. Use caminhos relativos ao repositório e repita esta instrução de continuidade em cada novo handoff.

Ao fechar o item 6, publique `docs/handoffs/despesas-tarefa-7.md` na mesma branch e confira o hash da origin.
