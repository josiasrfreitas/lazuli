# Despesas · tarefa 5 concluída

Branch `feat/catalogo-estagios`. Implementação em `639c8481`, testes da API em `1cce278d` e conferência no Orca em `c71d168b`. O [item 5 do checklist](../../.design/despesas/TASKS.md) registra as evidências de interface, de falha de rede simulada e de testes automatizados.

## Aceite em 02/12/2026

- `pnpm workspace:setup full` retomou o workspace e aplicou quatro migrações ao banco existente. A validação no Orca usou o servidor do worktree com um PostgreSQL 16 descartável, duas despesas de exemplo e um usuário de caixa distinto do autor das compras. Em **Todas**, as parcelas apareciam integralmente em aberto. Antes do primeiro pagamento, as duas consultas à API de histórico na sessão autenticada do Orca retornaram listas vazias.
- O pagamento parcial de R$ 400,00 em dinheiro reduziu a parcela de R$ 1.000,00 para R$ 600,00 em **Em aberto**. Um Pix de R$ 650,00 quitou o reparo e o frete de R$ 50,00. Após recarregar, o filtro **Em aberto** retornou zero resultados e **Quitadas** mostrou as duas parcelas pagas com saldo zero.
- **Despesas → Ver parcelas** abriu o vencimento correspondente em cada compra. Ao recarregar cada detalhe, o reparo mostrou o parcial e o Pix, e o frete mostrou o mesmo Pix com a sua alocação. Os históricos exibiram data, método, autor e valores. O seletor final foi exercitado por teclado em desktop e a 375 px, nos temas claro e escuro.
- A falha de rede simulada em 26/11 e os oito testes de integração e transporte, incluindo autoria, concorrência e idempotência, estão descritos no checklist. Os dois testes de formulário também passaram. A bateria completa fica para a entrega ou CI.

## Próxima tarefa

A tarefa 5 está aceita. O próximo objetivo, os arquivos e a primeira ação estão no [handoff da tarefa 6](despesas-tarefa-6.md). Aguarde a confirmação do usuário antes de começar a implementação.

## Continuidade

Ao concluir cada tarefa ou fase, escreva e publique no repositório um handoff para a próxima, mesmo que você próprio vá continuá-la. Se parar com uma tarefa em aberto, atualize o handoff dela com o ponto exato de retomada. Inclua a branch, o commit de referência, o próximo objetivo e seu critério de aceite, os arquivos relevantes, as verificações realizadas, as pendências e a primeira ação concreta. Use caminhos relativos ao repositório e repita esta instrução de continuidade em cada novo handoff.
