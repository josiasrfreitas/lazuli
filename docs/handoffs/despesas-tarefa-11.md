# Despesas · tarefa 11 · reajustar ou encerrar a recorrência

Branch `feat/catalogo-estagios`. O commit `1c401dca` concluiu a tarefa 10. As tarefas 1 a 10 estão marcadas como concluídas. Resta a 11. [Checklist de Despesas](../../.design/despesas/TASKS.md) · [Kickoff](../../.design/despesas/KICKOFF.md) · [Log do aceite da tarefa 10](logs/despesas-tarefa-10.txt).

## Primeira verificação

Comece com `git pull --ff-only origin feat/catalogo-estagios` e confira o diff desde `1c401dca`. Leia `AGENTS.md`, o item 11 e o guia de frontend. Siga **Ver parcelas** até o detalhe da despesa e identifique os componentes de seleção de escopo e confirmação. Confira como o cadastro e o worker escolhem o valor de cada competência. Hoje o worker usa o valor mensal de `Expense` e insere apenas o trecho que falta. [Detalhe e consultas](../../apps/web/src/features/expenses/pages.tsx) · [Guia de frontend](../frontend/README.md) · [Cadastro da regra](../../packages/api/src/finance/internal/expenses.ts) · [Extensão da previsão](../../packages/worker-handlers/src/finance/expense-forecast.ts).

## Critérios de aceite do item 11

1. Reajustar apenas setembro. Após recarregar, conferir o novo valor em setembro e o valor anterior em outubro.
2. Reajustar de setembro em diante. Conferir as parcelas existentes e avançar o relógio do worker até que ele acrescente outra competência. Conferir também o valor dessa nova parcela.
3. Encerrar em agosto. Conferir julho e agosto em aberto quando devidos e retirar da previsão os vencimentos posteriores sem pagamento. Incluir uma parcela paga e outra parcialmente paga, conferir saldo, alocações e histórico, e executar o worker novamente para verificar o encerramento.

A consulta de saldos considera pagamentos e reversões. Ao definir como gravar o reajuste e o encerramento, confira o comportamento se o trabalho periódico estiver em execução durante a confirmação. A chave única existente cobre despesa e competência. [Cálculo do calendário](../../packages/domain/src/expense-installments.ts) · [Modelo de dados](../../packages/db/prisma/schema.prisma) · [Saldos](../../packages/api/src/finance/internal/payable-balances.ts) · [Teste do worker](../../packages/worker-handlers/test/finance/expense-forecast.integration.test.ts).

## Ambiente e evidências

Na tarefa 10, o cron foi registrado no Hatchet e os disparos reais foram acionados com o relógio do worker controlado. O Orca confirmou a virada, a retomada após dois meses, a pendência e o Pix. O PostgreSQL confirmou uma ocorrência por competência mesmo com duas inserções concorrentes. Seis testes e os typechecks de worker e worker-handlers passaram. O gate de qualidade teve dois avisos contextuais no teste de registro dos crons. A bateria completa fica para integração ou CI.

Prepare PostgreSQL descartável, bucket isolado e namespace de teste do Hatchet. Antes de migração, seed, inicialização ou teste com gravação, verifique conexão e nome do banco, endpoint e existência do bucket e destino e namespace do Hatchet. Faça o lançador encerrar se faltar configuração. Para o aceite da tarefa 11, use o worker e o navegador do Orca, registre o que foi observado no checklist e grave as evidências em `docs/handoffs/logs/despesas-tarefa-11.txt`, sem credenciais ou URLs assinadas.

## Continuidade

Ao concluir a tarefa 11, registre o encerramento das 11 tarefas e publique o handoff da próxima fase acordada com a equipe. Se a tarefa 11 ficar aberta, atualize este handoff com a primeira verificação pendente. Ao concluir cada tarefa ou fase, registre branch, commit de referência, objetivo, critérios de aceite, caminhos relevantes, verificações e pendências. Repita a instrução de continuidade no próximo handoff, envie à mesma branch e confira o hash remoto com `git ls-remote`.
