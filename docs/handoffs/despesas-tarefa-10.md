# Despesas · tarefa 10 · manter a previsão de doze meses

Branch `feat/catalogo-estagios`. O commit `b3a0a7d0` entrega o cadastro, a janela inicial e o pagamento de uma ocorrência da recorrência mensal. O item 10 está aberto. [Checklist de Despesas](../../.design/despesas/TASKS.md) · [Kickoff](../../.design/despesas/KICKOFF.md) · [Log da tarefa 9](logs/despesas-tarefa-9.txt).

## Primeira verificação

Execute `git pull --ff-only origin feat/catalogo-estagios`, confira as mudanças desde `b3a0a7d0` e leia `AGENTS.md` e o item 10. Acompanhe um agendamento existente de `PERIODIC_WORKFLOWS` até a chamada do handler pelo worker. Localize a chave única das ocorrências no PostgreSQL. [Contratos de jobs](../../packages/job-contracts/src/index.ts) · [Registro de tarefas periódicas](../../apps/worker/src/periodic-tasks.ts) · [Modelo de dados](../../packages/db/prisma/schema.prisma).

## Comportamento a entregar

Prolongue pelo worker a previsão das recorrências **Até cancelar**, considerando o mês civil em `America/Sao_Paulo`. Os novos vencimentos devem aparecer na consulta atual de **Parcelas a pagar**. Preserve os meses já devidos, os valores registrados, os pagamentos e seus históricos.

1. Parta de uma regra com competência inicial em dezembro de 2026. A janela do cadastro termina em novembro de 2027. Na virada para janeiro de 2027, confira a inclusão de dezembro de 2027 e a permanência de uma única linha em **Despesas**.
2. Simule dois meses sem processamento. Na retomada, confira cada competência faltante e o novo fim da janela. Inclua uma pendência antiga e uma ocorrência paga no cenário e confira os saldos após recarregar.
3. Repita a execução e dispare duas simultâneas para a mesma regra. Confira no PostgreSQL uma ocorrência por despesa e competência. Verifique também que a recorrência **Até uma data** termina no mês previsto. Reajustes e encerramento pelo usuário pertencem ao item 11.

## Dados disponíveis

A regra mensal é a própria `Expense`. Ela guarda o valor mensal em centavos, a data de início, a data final opcional e o primeiro vencimento. Cada `PayableInstallment` recorrente guarda a competência como o primeiro dia do mês. O índice único cobre `expenseId` e `occurrenceCompetence`. O primeiro vencimento pode cair em mês diferente da competência. Calcule o vencimento a partir da data original para recuperar o dia 31 depois de um mês curto. [Cálculo do calendário](../../packages/domain/src/expense-installments.ts) · [Gravação da regra](../../packages/api/src/finance/internal/expenses.ts) · [Consulta dos saldos](../../packages/api/src/finance/internal/payable-balances.ts) · [Teste de integração](../../packages/api/test/finance/recurring-expense.integration.test.ts).

## Ambiente e evidências

A tarefa 9 foi verificada no navegador integrado do Orca em desktop e telefone. Os 17 testes do recorte, os typechecks de API e web e a comparação do schema com o banco passaram. O lint do recorte já tinha 21 erros e sete avisos na referência. A bateria completa fica para integração ou CI.

Prepare PostgreSQL descartável e bucket de teste isolado. Antes de migrações, seeds, servidor ou testes com gravação, confira a conexão efetiva, o nome do banco, o endpoint e a existência do bucket. Interrompa o comando se a configuração estiver ausente. Para o worker, confira também o namespace de teste do Hatchet, compartilhado na máquina.

Registre no checklist o que observou no Orca, como simulou a passagem do tempo e quais garantias vieram dos testes. Grave a evidência em `docs/handoffs/logs/despesas-tarefa-10.txt`, sem credenciais nem URLs assinadas.

## Continuidade

Ao concluir cada tarefa ou fase, publique o handoff da próxima, mesmo que você próprio vá continuá-la. Se a tarefa 10 ficar aberta, atualize este handoff com a primeira verificação pendente. Inclua branch, commit de referência, objetivo, critérios de aceite, caminhos relevantes, verificações feitas e pendências. Repita esta instrução no próximo handoff, envie à mesma branch e confira o hash remoto com `git ls-remote`.
