# Retomada na nuvem · Despesas, tarefa 5

Retome a branch `feat/catalogo-estagios` na ponta da `origin`. A implementação está no commit `639c8481`. O commit `a6dde5bd` reúne trabalho paralelo de login, painel administrativo, seeds e documentação de migração. O aceite e as evidências estão no [item 5 do checklist](../../.design/despesas/TASKS.md). A tarefa 6 depende de nova confirmação do usuário.

## O que já foi conferido

No Orca, a parcela de R$ 1.000 recebeu R$ 400 em dinheiro e continuou em aberto com R$ 600 após uma nova tentativa. A perda da resposta foi simulada na aba depois de o servidor confirmar a gravação. A prévia em tela de 375 px mostrou o Pix de R$ 650 dividido em R$ 600 e R$ 50, com saldo final zero em ambas. A confirmação desse Pix na interface ficou sem comprovação.

Oito testes de integração e transporte passaram em PostgreSQL temporário. Depois disso, o teste de pagamento passou a usar dois usuários distintos para verificar a autoria. Os dois testes de formulário e os typechecks da API e da web passaram na versão final.

## Trabalho restante

1. Leia `AGENTS.md`, `docs/testing/README.md` e `docs/frontend/README.md`. Use PostgreSQL descartável para os testes. Com `DATABASE_URL` apontando para esse banco, aplique as migrações com `pnpm -F @lazuli/db prisma:deploy` e rode da raiz:

   ```sh
   pnpm -F @lazuli/api exec node --import tsx --test --test-concurrency=1 test/finance/supplier-payments.integration.test.ts test/finance/expense-lists.integration.test.ts test/finance/expenses.transport.test.ts
   ```

2. Para a conferência visual, use o navegador Orca e o servidor autorizado do worktree. Na última retomada local, o Colima estava desligado e o servidor estava indisponível. Um agente na nuvem precisa verificar se tem acesso a essa sessão. Se faltar acesso, conclua a verificação automatizada e registre a pendência visual. O usuário pediu para usar o servidor existente e reservar lint para a entrega.
3. No ambiente original, consulte **Oficina das Salas** em **Todas** e abra o histórico antes de confirmar qualquer nova saída. As despesas são **Reparo de projetor** e **Frete do projetor**. Se o Pix já existir, confira suas duas alocações. Se os saldos forem R$ 600 e R$ 50, selecione as duas parcelas, escolha Pix e confirme uma vez. Em um ambiente de desenvolvimento independente, crie dados de exemplo e reproduza primeiro o pagamento parcial. Preserve o banco de desenvolvimento.
4. Recarregue. Verifique que as duas parcelas saíram de **Em aberto**, aparecem em **Quitadas** com saldo zero e continuam acessíveis por **Despesas → Ver parcelas** em suas respectivas compras. No histórico do reparo devem constar o parcial de R$ 400 e o Pix de R$ 650. No do frete deve constar o mesmo Pix, com R$ 50 atribuídos ao frete. Confira autor, data e método. Exercite a versão final do seletor por teclado, em desktop e a 375 px, nos temas claro e escuro.
5. Registre no item 5 quais resultados vieram da interface, da simulação de rede e dos testes. Marque o aceite após verificar os itens pendentes, rode `git diff --check` e faça commit das evidências.
