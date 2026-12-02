# Despesas · tarefa 9 · recorrência mensal

Branch `feat/catalogo-estagios`. Referência `ad9b462e`, implementação e aceite da tarefa 8. A tarefa 9 está em aberto. O [item 9 do checklist](../../.design/despesas/TASKS.md) e o [kickoff](../../.design/despesas/KICKOFF.md) definem o escopo.

**Primeira ação ao retomar.** Execute `git pull --ff-only origin feat/catalogo-estagios`, confira as mudanças desde a referência e leia `AGENTS.md`, o [guia de frontend](../frontend/README.md) e o item 9. Acompanhe o cadastro de uma despesa até a criação das parcelas. Confira como as listas representam a compra e a competência. Uma compra parcelada tem uma competência para a compra inteira. Cada ocorrência mensal da recorrência tem sua própria competência.

## Objetivo e aceite

Estenda o cadastro com vigência, valor mensal e os controles **Até uma data** e **Até cancelar**. Identifique cada ocorrência pela recorrência e pela competência. Use as listas existentes para consultar a regra e seus vencimentos.

1. Cadastre um aluguel mensal com vigência de janeiro a dezembro. Recarregue e confira uma linha de aluguel em **Despesas** e doze vencimentos em **Parcelas a pagar**, com o valor mensal e as datas correspondentes.
2. Cadastre uma recorrência **Até cancelar**. No mesmo dia, consulte os primeiros doze vencimentos e registre um pagamento pelo fluxo existente. O trabalho periódico que prolonga essa previsão pertence à tarefa 10.

## Arquivos de partida

- [Cadastro de despesa](../../apps/web/src/features/expenses/new-expense-dialog.tsx), [condições da compra](../../apps/web/src/features/expenses/expense-terms.tsx) e [listas de despesas e parcelas](../../apps/web/src/features/expenses/pages.tsx).
- [Entrada e filtros](../../packages/validators/src/expense.ts), [operações de Despesas](../../packages/api/src/finance/internal/expenses.ts), [consulta das listas](../../packages/api/src/finance/internal/expense-lists.ts) e [modelo de dados](../../packages/db/prisma/schema.prisma).
- [Cálculo das parcelas de uma compra](../../packages/domain/src/expense-installments.ts) e [testes de listagem](../../packages/api/test/finance/expense-lists.integration.test.ts).

## Verificações anteriores e pendências

Na tarefa 8, o Orca confirmou a prévia de R$ 600,00 e R$ 50,00 pelo histórico do frete. Após perda da resposta e repetição, o PostgreSQL contou uma reversão. Os dois históricos mostraram o Pix e o mesmo comprovante. Passaram 12 testes da API, dez de formulário, os typechecks da API e web e a conferência de drift. O lint do recorte ainda tem diagnósticos anteriores da branch. A bateria completa fica para a integração ou CI. [Log da tarefa 8](logs/despesas-tarefa-8.txt).

Para o aceite da tarefa 9, use Orca, PostgreSQL descartável e armazenamento de teste isolado. Confira o destino efetivo antes de executar o Prisma. O incidente de preparação da tarefa 8 e sua correção estão registrados no log. Registre no checklist as observações da interface, as simulações e as garantias dos testes.

## Continuidade

Ao concluir cada tarefa ou fase, publique o handoff da próxima, mesmo que você próprio vá continuá-la. Se a tarefa ficar aberta, atualize seu handoff com a primeira verificação pendente. Inclua a branch, o commit de referência, o objetivo, os critérios de aceite, os caminhos relevantes, as verificações feitas e as pendências. Repita esta instrução no novo handoff, envie à mesma branch e confira o hash remoto.
