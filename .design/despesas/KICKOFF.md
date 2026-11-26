# Kickoff de implementação — Despesas e Parcelas a pagar

Retomar o `design-flow` na **fase 6, tarefa 1 de 11**. A equipe escolheu formulários em diálogo sobre as tabelas e dispensou a prototipagem. Na preparação deste arquivo, as 11 tarefas estavam abertas. Ao retomar, conferir o [plano de implementação](TASKS.md) e o estado do Git. Os documentos desta pasta estão no worktree local de Lazuli, com alterações de outros trabalhos na mesma árvore.

## Primeira entrega

A secretaria deve conseguir lançar uma despesa avulsa e localizar seu vencimento depois de recarregar a página.

1. No menu **Financeiro**, abrir **Despesas** e acionar **Nova despesa**. No diálogo, selecionar um fornecedor existente ou cadastrar um apenas pelo nome.
2. Lançar uma conta de **R$ 180,00**, com motivo **Outro** e texto “Energia elétrica”, **Competência** outubro de 2026 e **Vencimento** em 10/11/2026. Gravar o compromisso e sua parcela na mesma transação. Obter a autoria do lançamento da sessão.
3. Recarregar **Despesas**. Conferir uma linha para esse lançamento, com o fornecedor e o valor corretos. A listagem inicial ordena por **Data de cadastro**, do mais recente ao mais antigo.
4. Acionar **Ver parcelas**. Conferir uma única parcela desse lançamento em **Parcelas a pagar**, com vencimento em 10/11/2026 e **R$ 180,00 em aberto**. Pela entrada normal do menu, a tabela abre nos saldos em aberto, por vencimento crescente.

Este é o cenário de aceite da tarefa 1. Ela entrega formulário, persistência, consultas e navegação reais. O catálogo de motivos com busca por similaridade entra na tarefa 2. O diálogo **Registrar pagamento** entra na tarefa 5.

## Decisões que orientam o modelo

- **Despesas** reúne compromissos com fornecedores. Cada compra ou recorrência ocupa uma linha. **Parcelas a pagar** reúne vencimentos. Competência, vencimento e data efetiva do pagamento têm significados distintos.
- Fornecedores têm apenas nome. Motivos são reutilizáveis. **Outro** aceita texto próprio daquele lançamento. No cadastro de motivos, equivalência de caixa, acentos e espaços bloqueia duplicatas. Semelhança permite reutilizar o motivo sugerido ou confirmar um novo.
- Usar persistência própria para obrigações, parcelas e saídas. Um pagamento pode liquidar várias parcelas do mesmo fornecedor e uma parcela pode receber vários pagamentos. A interface apresenta valores e saldos. A alocação N:N fica no modelo. Lançamento e pagamento têm autorias próprias. O comprovante opcional pertence ao pagamento. A reversão preserva o original e reabre os valores correspondentes.
- Compra parcelada mantém uma competência para a compra. Recorrência mensal tem competência por ocorrência. **Até uma data** prevê toda a vigência. **Até cancelar** começa com doze vencimentos e o worker recompõe a janela, inclusive após atrasos, com uma ocorrência por recorrência e mês. Reajustes podem valer só para o mês ou dali em diante. O encerramento identifica o último mês devido e preserva o histórico.
- A primeira versão concentra-se na operação e nos filtros simples. Aprovação e analytics ficaram fora do escopo. A política específica de permissões está adiada. Preservar os controles de autenticação existentes e distinguir propostas de ordenação das decisões já aprovadas.

## Onde começar no repositório

| Assunto                | Referências                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Escopo de cada entrega | [Tarefas e critérios de aceite](TASKS.md), [briefing](DESIGN_BRIEF.md), [navegação e rótulos](INFORMATION_ARCHITECTURE.md), [tokens existentes](DESIGN_TOKENS.md)                                                                                                                                                                                                            |
| Limites de arquitetura | [Guia do repositório](../../AGENTS.md), [vocabulário](../../CONTEXT.md), [ADR da API de Finanças](../../docs/decisions/0018-expose-finance-through-one-module-api.md)                                                                                                                                                                                                        |
| Persistência e API     | [Schema Prisma](../../packages/db/prisma/schema.prisma), [interface pública de Finanças](../../packages/api/src/finance/index.ts), [router tRPC](../../packages/api/src/finance/router.ts). Usar nova migração para as tabelas da entrega.                                                                                                                                   |
| Navegação e interface  | [Menu Financeiro](../../apps/web/src/components/app-shell/nav-items.ts), [Contratos](../../apps/web/src/features/contracts/contracts-page.tsx), [Recebíveis](../../apps/web/src/features/installments/installments-page.tsx), [guia de frontend](../../docs/frontend/README.md), [tabelas](../../docs/frontend/data-tables.md) e [formulários](../../docs/frontend/forms.md) |

## Conclusão da tarefa 1

Exercitar o cadastro e a consulta pela API real e conferir a persistência no PostgreSQL. No navegador do Orca, executar o cenário de aceite em desktop e largura estreita, incluindo teclado, foco do diálogo e retorno à tabela. Usar as verificações pertinentes do [guia de testes](../../docs/testing/README.md), inspecionar o diff da entrega e executar `git diff --check`. Registrar o resultado no plano, informar o que foi verificado e aguardar a confirmação da equipe antes da tarefa 2.
