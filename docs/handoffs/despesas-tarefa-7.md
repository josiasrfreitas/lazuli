# Despesas · tarefa 7 · anexar e consultar o comprovante

Branch `feat/catalogo-estagios`. Referência `135cce93`, implementação e aceite da tarefa 6. O [item 7 do checklist](../../.design/despesas/TASKS.md) define o próximo fluxo.

**Primeira ação ao retomar.** Execute `git pull --ff-only origin feat/catalogo-estagios`, confira as mudanças desde a referência e leia `AGENTS.md` e o item 7. Acompanhe o anexo de um pagamento de Recebíveis desde o componente até a leitura autorizada do arquivo. A persistência atual de comprovantes referencia `paymentEntryId`. Antes de adaptar esse fluxo, localize o identificador de `SupplierPayment` que as duas parcelas recebem no histórico de fornecedores.

## Objetivo e aceite

Permitir anexar um comprovante opcional a uma saída. Registre um Pix que quite duas parcelas e abra o mesmo comprovante pelo histórico de ambas após recarregar. Exercite também um pagamento sem anexo. Simule uma falha de upload depois de registrar o pagamento e repita o envio. Confira que a saída, as alocações e os saldos continuam corretos. Mantenha o arquivo privado, os metadados em PostgreSQL e a leitura autorizada.

## Arquivos de partida

- O diálogo e a consulta do histórico estão em `apps/web/src/features/expenses/supplier-payment-dialog.tsx`, `apps/web/src/features/expenses/supplier-payment-history.tsx` e `packages/api/src/finance/internal/supplier-payments.ts`.
- Consulte o fluxo de Recebíveis em `apps/web/src/features/installments/payment/payment-proof.tsx`, `packages/api/src/finance/payment-proofs.ts` e `packages/api/src/finance/payment-proof-transport.ts`. Siga o [guia de anexos](../frontend/file-attachments.md), a [API pública de Finanças](../decisions/0018-expose-finance-through-one-module-api.md) e a [decisão de infraestrutura](../decisions/0025-use-aws-for-managed-infrastructure.md).
- Os cenários de pagamento agrupado e de repetição da compra estão em `packages/api/test/finance/supplier-payments.integration.test.ts` e `packages/api/test/finance/paid-expense.integration.test.ts`.

## Verificações anteriores e pendências

A tarefa 5 verificou o histórico de um Pix compartilhado por duas parcelas. A tarefa 6 verificou no Orca as autorias, o saldo zero e a repetição após perda da resposta. Em PostgreSQL 16 descartável, a falha na gravação reverteu a compra e as confirmações concorrentes produziram uma saída. Passaram dez testes de integração e transporte, dois de formulário e os typechecks da API e web. O lint do recorte ainda acusa erros anteriores da branch. A bateria completa fica para integração ou CI. Consulte o [log da tarefa 6](logs/despesas-tarefa-6.txt).

A tarefa 7 está em aberto. Para o aceite, use Orca, PostgreSQL e armazenamento de teste isolados. Registre no checklist as observações da interface, as falhas simuladas e o que os testes comprovaram.

## Continuidade

Ao concluir cada tarefa ou fase, publique no repositório o handoff da próxima, mesmo que você próprio vá continuá-la. Se a tarefa ficar aberta, atualize o handoff dela com a primeira verificação pendente. Inclua a branch, o commit de referência, o objetivo, os critérios de aceite, os caminhos relativos relevantes, as verificações realizadas e as pendências. Repita esta instrução no novo handoff, envie à mesma branch e confira o hash remoto.
