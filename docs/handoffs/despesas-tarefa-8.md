# Despesas · tarefa 8 · desfazer um pagamento pelo histórico

Branch `feat/catalogo-estagios`. Referência `e7106531`, implementação e aceite da tarefa 7. A tarefa 8 está em aberto. O [item 8 do checklist](../../.design/despesas/TASKS.md) define seu escopo.

**Primeira ação ao retomar.** Execute `git pull --ff-only origin feat/catalogo-estagios`, confira as mudanças desde a referência e leia `AGENTS.md` e o item 8. Acompanhe a reversão de Recebíveis do diálogo até o cálculo de saldo. Confira como a consulta de fornecedores usa as alocações para calcular o saldo e também para localizar a saída original no histórico.

## Objetivo e aceite

Permitir desfazer uma saída pelo histórico de qualquer parcela atendida. Antes de confirmar, mostrar todas as parcelas afetadas e os valores que serão reabertos. Solicitar o motivo e registrar o autor da sessão e a data da reversão.

1. Registre R$ 400,00 em dinheiro para uma parcela de R$ 1.000,00. Quite os R$ 600,00 restantes e outra parcela de R$ 50,00 do mesmo fornecedor com um Pix de R$ 650,00.
2. Abra o Pix pelo histórico e confira a prévia dos dois valores. Confirme a reversão e recarregue. Os saldos esperados são R$ 600,00 e R$ 50,00.
3. Confira o dinheiro anterior no histórico da primeira parcela e o Pix original nas duas. Confira também seu comprovante quando houver arquivo. Repita a solicitação e verifique os saldos e a autoria da reversão.

## Arquivos de partida

- [Histórico do fornecedor](../../apps/web/src/features/expenses/supplier-payment-history.tsx) e [diálogo de reversão de Recebíveis](../../apps/web/src/features/students/profile/payment-reversal-dialog.tsx).
- [Pagamentos e histórico](../../packages/api/src/finance/internal/supplier-payments.ts), [consulta de saldos](../../packages/api/src/finance/internal/payable-balances.ts) e [reversão de Recebíveis](../../packages/api/src/finance/internal/payment-reversals.ts). A consulta de saldos considera as alocações ativas. O histórico atual também filtra por elas.
- [Cenário parcial e agrupado](../../packages/api/test/finance/supplier-payments.integration.test.ts) e [teste do comprovante compartilhado](../../packages/api/test/finance/supplier-payment-proofs.transport.test.ts). O arquivo pertence à saída em `SupplierPaymentProof.paymentId`.

## Verificações e pendências

A tarefa 7 confirmou no Orca o mesmo comprovante após recarregar os dois históricos, o pagamento sem arquivo e a repetição de upload após perda de resposta. O PostgreSQL e o bucket descartáveis confirmaram uma saída Pix, duas alocações e um comprovante. Passaram 11 testes da API, nove de formulário, os dois typechecks e a conferência de drift. O lint dos arquivos alterados ainda acusa erros da branch. A bateria completa fica para a integração ou CI. [Log da tarefa 7](logs/despesas-tarefa-7.txt).

Para a tarefa 8, use PostgreSQL descartável e o Orca para o aceite visual. Registre no checklist o que observou na interface, as falhas simuladas e o que os testes provaram. Preserve os dados de desenvolvimento.

## Continuidade

Ao concluir cada tarefa ou fase, publique no repositório o handoff da próxima, mesmo que você próprio vá continuá-la. Se a tarefa ficar aberta, atualize o handoff dela com a primeira verificação pendente. Inclua a branch, o commit de referência, o objetivo, os critérios de aceite, os caminhos relativos relevantes, as verificações realizadas e as pendências. Repita esta instrução no novo handoff, envie à mesma branch e confira o hash remoto.
