# Mapa de migração da camada de dados

Plano de trabalho da [ADR 0033](0033-camada-de-dados-para-agentes.md). Origens em `packages/api/src/`, destinos relativos a `agent-data/`. Em cada etapa, atualizar a reexportação e os consumidores juntos. Levar testes de contrato para `packages/api/test/agent-data/` pela porta pública. Nenhum arquivo muda de lugar nesta entrega.

## 0. Integrar antes de mover o catálogo

Usar #397 como base. Integrar cada frente sobre o resultado anterior e atualizar o PR correspondente antes do merge. Os dois conflitos de criação de `index.ts` exigem unir os exports, preservando os anteriores em cada passo.

1. #394 (`c9b471947`) acrescenta `executeChatDataset` e `compactListing`. Estender os arquivos já criados em `adapters/chat-tool.ts`, `discovery/model-index.ts` e `exposure/audit.ts`.
2. Fatos (`e43af736b`) acrescenta todos os exports do seu índice, inclusive os tipos. Reutilizar `query/request.ts`, `exposure/access.ts` e `exposure/local-view.ts`. O executor legado passa a importar o índice que o reexporta. Evitar inicialização no topo desse ciclo transitório e eliminá-lo na etapa 2 com imports internos diretos.
3. #396 (`3624bca2a`) deve acrescentar ao índice `export { compileExpressions, type ExpressionFact, type Node } from "./query/expressions/index.js";`. Em `packages/api/test/agent-data/query/expressions.unit.test.ts` e `expressions.integration.test.ts`, importar de `../../../src/agent-data/index.js`. Fazer ambas as trocas na mesma integração, mantendo os testes sujeitos à fronteira. O compilador continua exclusivo do servidor.
4. Conferir lint e typecheck de `@lazuli/api` no conjunto e executar o teste de fronteira. Antes de migrar a auditoria, testar o evento persistido de sucesso e recusa para chaves fixas e datasets conforme a ADR 0033, inclusive a ausência do ID do provedor.

## 1. Catálogo independente dos PRs de chat

| Origem                        | Destino                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| catalog/definition.ts         | semantic/types.ts para tipos comuns e fixed/definition.ts para itens e períodos                                      |
| catalog/input.ts              | fixed/input.ts                                                                                                       |
| catalog/items/*.ts            | fixed/items/ com os mesmos 36 nomes, um para um                                                                      |
| catalog/registry.ts           | fixed/registry.ts                                                                                                    |
| catalog/reads.ts              | fixed/reads.ts recebe do coordenador o contexto já marcado, sem importar exposure                                    |
| catalog/read-context.ts       | exposure/read-context.ts para a marca privada, após separar o reconhecimento pelo tRPC para evitar ciclo pelo índice |
| catalog/result.ts             | fixed/result.ts                                                                                                      |
| catalog/shape.ts              | exposure/model-view.ts e exposure/local-view.ts para o contrato das colunas locais                                   |
| catalog/run.ts                | exposure/access.ts para permissões, query/run-fixed.ts para execução e adapters/coordinator.ts para coordenar        |
| catalog/table-capabilities.ts | exposure/table-capabilities.ts                                                                                       |
| catalog/export.ts             | exposure/export-access.ts                                                                                            |
| catalog/spec.ts               | adapters/export-request.ts                                                                                           |
| catalog/generate.ts           | adapters/export.ts, preservando a entrada do pacote usada pelo worker                                                |

## 2. Depois de integrar #394 e os trabalhos de fatos e expressões

Reutilizar os registros de fatos e expressões. Antes de mover o executor, eliminar as três dependências reversas em `finance/internal/receivables-dataset.ts`. Manter SQL e contrato tipado de entrada e saída em finance. Adaptar a saída para `Row` em query, passar o teto validado como parâmetro em vez de importar `MAX_GROUPS` e retirar a chamada a `datasetRequestFor`. Finance não importa o catálogo nem o índice de agent-data.

Autorizar antes da leitura. O executor abre a transação somente leitura, aplica timeout local de 2 s e vincula o pedido exclusivamente a essa transação. Consumir o vínculo uma vez antes de chamar finance e limpar em `finally`, inclusive em falha. Manter o vínculo privado. Testar rejeição de outra transação, reutilização e falha, sem expor uma função pública para associar transações arbitrárias.

| Origem                          | Destino                                                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| catalog/datasets/receivables.ts | semantic/facts/parcela.ts para declarações e query/request.ts para esquema e limites                                         |
| catalog/dataset.ts              | query/request.ts para validação, exposure/access.ts para autorização e exposure/local-view.ts e model-view.ts para projeções |
| chat/tool-read.ts               | query/read-only.ts                                                                                                           |
| run-dataset.ts                  | query/run.ts para execução e adapters/coordinator.ts para a mesma sequência das chaves fixas                                 |

## 3. Depois de integrar #393 e #394 e reconciliar a ferramenta e o teste de permissão

| Origem                                 | Destino                                                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| catalog/listing.ts                     | discovery/listing.ts                                                                                             |
| catalog/client.ts                      | adapters/catalog.ts                                                                                              |
| catalog/router.ts                      | adapters/app.ts                                                                                                  |
| catalog/model/query.ts                 | discovery/model-index.ts para índice e esquema e adapters/chat-tool.ts para execução                             |
| catalog/model/instructions.ts          | discovery/instructions.ts para regras de consulta                                                                |
| catalog/model/blocks.ts                | exposure/blocks.ts                                                                                               |
| catalog/model/answer.ts                | adapters/answer.ts                                                                                               |
| chat/dataset.ts (introduzido por #394) | adapters/dataset.ts                                                                                              |
| chat/tools.ts                          | adapters/chat-tool.ts para consultar e exposure/audit.ts para construir o evento. Escrita no stream fica no chat |
| chat/run.ts                            | adapters/chat-tool.ts para ligação ao catálogo e validação da resposta. Loop do provedor fica no chat            |
| chat/store.ts                          | exposure/audit.ts para o contrato de auditoria. Persistência da sessão fica no chat                              |
| chat/access.ts                         | adapters/chat-access.ts para vincular a identidade simulada ao cliente. Seletor do laboratório fica no chat      |

Só então trocar os imports restantes em chat e nas entradas do pacote. Conferir paridade, acesso, projeção privada, exportação e transporte antes de remover os caminhos antigos.
