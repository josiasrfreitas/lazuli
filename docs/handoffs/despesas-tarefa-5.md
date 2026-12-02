# Despesas · tarefa 5 · falta o aceite no Orca

Branch `feat/catalogo-estagios`. A implementação está em `639c8481`. Em 02/12/2026, o pull da origin confirmou `1cce278d`, o próprio commit do handoff anterior. Essa foi a revisão testada. O [item 5 do checklist](../../.design/despesas/TASKS.md) permanece aberto.

**Primeira ação na retomada.** Atualize a branch com `git pull --ff-only origin feat/catalogo-estagios`. No Orca, abra **Parcelas a pagar → Todas** no servidor existente do worktree. Filtre **Oficina das Salas** e consulte o histórico de **Reparo de projetor** e **Frete do projetor** antes de registrar qualquer saída. A tentativa de 26/11 pode já ter gravado o Pix.

## Conferência visual que fecha o aceite

1. No reparo, localize o parcial de R$ 400,00 em dinheiro sobre a parcela de R$ 1.000,00. Se o Pix já constar do histórico, confira suas alocações. Se o Pix estiver ausente dos dois históricos e os saldos forem R$ 600,00 e R$ 50,00, selecione as duas parcelas, confira o rateio e confirme o Pix de R$ 650,00 uma vez. Se o histórico divergir dos saldos, registre a divergência antes de prosseguir.
2. Recarregue a página. As duas parcelas devem sair de **Em aberto** e aparecer em **Quitadas** com saldo zero. Em **Despesas**, abra **Ver parcelas** separadamente no reparo e no frete. Pelo histórico do reparo, confira o parcial e o Pix. Pelo frete, confira o mesmo Pix. Leia data, método, autor e valores atribuídos a cada parcela.
3. Confira a versão final do seletor de método por teclado em desktop e a 375 px, nos temas claro e escuro. Verifique foco inicial, navegação por Tab, seleção por teclado, Escape e retorno de foco. Confira a legibilidade dos valores e a ausência de rolagem horizontal. Se o Pix já estiver gravado, use uma parcela em aberto para exercitar o seletor e feche o diálogo com Escape.
4. Registre o que viu no item 5. Marque-o como concluído quando as conferências acima comprovarem o aceite. Use o servidor existente e o navegador do Orca. Em um ambiente de desenvolvimento independente já disponível, consulte o histórico primeiro e identifique os dados de exemplo usados para reproduzir o parcial e o Pix. Preserve o banco de desenvolvimento e reserve o lint para a entrega.

## Evidências disponíveis

- **Interface em 26/11.** No Orca, o parcial deixou R$ 600,00 em aberto. A seleção bloqueou outro fornecedor e o formulário rejeitou R$ 1.000,01. Houve conferência de foco e teclado no desktop claro. A 375 px no tema escuro, a prévia mostrou o rateio de R$ 600,00 e R$ 50,00 com os dois saldos finais zerados.
- **Simulação em 26/11.** A aba descartou a resposta do parcial depois da gravação. A nova tentativa preservou o saldo de R$ 600,00.
- **Automação em 02/12.** A primeira rodada encontrou um cliente Prisma local desatualizado. Após `pnpm -F @lazuli/db generate`, as migrações e os oito testes abaixo passaram em um novo contêiner PostgreSQL 16 descartável, removido ao final. O teste de pagamento usou duas sessões distintas e verificou o autor do pagamento nos dois históricos, a data, o método, o rateio, o saldo, os filtros e a proteção contra excesso, mistura de fornecedores e duplicação. Os dois testes de contrato de formulário também passaram com o setup da web. Os typechecks da API e da web passaram na rodada anterior.
- **Acesso em 02/12.** O Orca reconheceu o worktree. A rota `/parcelas-a-pagar` retornou `ERR_SOCKS_CONNECTION_FAILED` tanto em `localhost:3000` quanto em `lazuli.lazuli.localhost`. As conexões locais às portas 3000 e 80 foram recusadas. O histórico da Oficina das Salas ficou sem inspeção nesta rodada. Nenhum lançamento foi feito no banco de desenvolvimento.

## Arquivos e reprodução

O diálogo está em `apps/web/src/features/expenses/supplier-payment-dialog.tsx`, as listas em `apps/web/src/features/expenses/pages.tsx`, o histórico em `apps/web/src/features/expenses/supplier-payment-history.tsx` e a gravação em `packages/api/src/finance/internal/supplier-payments.ts`. Consulte o [guia de frontend](../frontend/README.md) e o [guia de testes](../testing/README.md).

Para repetir as verificações, execute da raiz com `DATABASE_URL` apontando para um PostgreSQL descartável vazio.

```sh
pnpm -F @lazuli/db generate
pnpm -F @lazuli/db prisma:deploy
pnpm -F @lazuli/api exec node --import tsx --test --test-concurrency=1 test/finance/supplier-payments.integration.test.ts test/finance/expense-lists.integration.test.ts test/finance/expenses.transport.test.ts
NODE_ENV=test pnpm -F @lazuli/web exec node --import tsx --import ./test/setup.mjs --test --test-concurrency=1 test/features/expense-form-contract.unit.test.ts test/features/supplier-payment-form-contract.unit.test.ts
```

## Continuidade

Ao concluir cada tarefa ou fase, escreva e publique no repositório um handoff para a próxima, mesmo que você próprio vá continuá-la. Se parar com uma tarefa em aberto, atualize o handoff dela com o ponto exato de retomada. Inclua a branch, o commit de referência, o próximo objetivo e seu critério de aceite, os arquivos relevantes, as verificações realizadas, as pendências e a primeira ação concreta. Use caminhos relativos ao repositório e repita esta instrução de continuidade em cada novo handoff.

Ao fechar a tarefa 5, prepare `docs/handoffs/despesas-tarefa-6.md`, publique o checklist e o handoff na mesma branch, confira o hash remoto e aguarde a confirmação do usuário antes de iniciar a tarefa 6.
