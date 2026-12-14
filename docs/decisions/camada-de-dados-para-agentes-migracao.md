# Mapa de migração da camada de dados

Plano de trabalho da [ADR 0033](0033-camada-de-dados-para-agentes.md). Origens em `packages/api/src/`, destinos relativos a `agent-data/`. Em cada etapa, atualizar a reexportação e os consumidores juntos. Levar testes de contrato para `packages/api/test/agent-data/` pela porta pública. Nenhum arquivo muda de lugar nesta entrega.

## 1. Catálogo independente dos PRs de chat

| Origem                        | Destino                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| catalog/definition.ts         | semantic/types.ts para tipos comuns e fixed/definition.ts para itens e períodos                                      |
| catalog/input.ts              | fixed/input.ts                                                                                                       |
| catalog/items/*.ts            | fixed/items/ com os mesmos 36 nomes, um para um                                                                      |
| catalog/registry.ts           | fixed/registry.ts                                                                                                    |
| catalog/reads.ts              | fixed/reads.ts                                                                                                       |
| catalog/read-context.ts       | exposure/read-context.ts para a marca privada, após separar o reconhecimento pelo tRPC para evitar ciclo pelo índice |
| catalog/result.ts             | fixed/result.ts                                                                                                      |
| catalog/shape.ts              | exposure/model-view.ts e exposure/local-view.ts para o contrato das colunas locais                                   |
| catalog/run.ts                | exposure/access.ts para permissões, query/run-fixed.ts para execução e adapters/catalog.ts para coordenar            |
| catalog/table-capabilities.ts | exposure/table-capabilities.ts                                                                                       |
| catalog/export.ts             | exposure/export-access.ts                                                                                            |
| catalog/spec.ts               | adapters/export-request.ts                                                                                           |
| catalog/generate.ts           | adapters/export.ts, preservando a entrada do pacote usada pelo worker                                                |

## 2. Depois de integrar #394 e os trabalhos de fatos e expressões

Reconciliar primeiro os registros já criados em `semantic/facts/` e `query/expressions/`. Referenciar as definições existentes. Manter o compilador de recebíveis em finance. Antes de mover o executor, remover a dependência reversa de finance em `datasetRequestFor` transferindo o vínculo de uso único com a transação para a API financeira, preservando os testes de isolamento.

| Origem                          | Destino                                                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| catalog/datasets/receivables.ts | semantic/facts/parcela.ts para declarações e query/request.ts para esquema e limites                                         |
| catalog/dataset.ts              | query/request.ts para validação, exposure/access.ts para autorização e exposure/local-view.ts e model-view.ts para projeções |
| chat/tool-read.ts               | query/read-only.ts                                                                                                           |
| run-dataset.ts                  | query/run.ts para execução e adapters/dataset.ts para coordenar validação, acesso e projeção                                 |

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
