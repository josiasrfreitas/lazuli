# Camada de dados para agentes

Status: Proposed
Decision date: 2026-12-14
Supersedes: None
Superseded by: None
Implementation evidence: [entrada](../../packages/api/src/agent-data/index.ts), [fronteiras](../../tooling/eslint/base.json), [teste](../../tooling/eslint/test/guardrails.unit.test.js)

## Contexto

Hoje o chat combina descoberta, execução e apresentação de leituras. Repetir essas decisões na exportação ou na CLI permitiria divergências de cálculo e permissão. Mantemos as garantias propostas em [0030](0030-read-catalog-as-the-only-surface-for-non-app-clients.md), [0031](0031-stream-chat-from-the-web-process.md) e [0032](0032-expose-parameterized-read-only-datasets.md).

## Decisão

Dentro da API, consumidores importam apenas de `agent-data/index.ts`. As entradas existentes do pacote delegarão a essa porta sem abrir subcaminhos. Internamente os imports seguem a tabela, sem voltar pelo índice.

| Pasta     | Responsabilidade                                                                                                                                                          | Pode importar da camada                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| semantic  | Fatos tipados por grão, dimensões comuns e definições em português com status. Cada medida tem uma única definição.                                                       | Nada                                        |
| fixed     | Chaves estáveis, entradas e leituras nomeadas com proveniência e paridade.                                                                                                | semantic                                    |
| query     | Validar pedido fixo ou composto, conferir unidades, agregar por fato antes de combinar, executar em transação somente leitura com prazo e teto de grupos.                 | fixed, semantic                             |
| exposure  | Intersectar perfil e escopo do cliente por campo antes da execução. Separar linhas locais de agregados para o modelo e auditar classe, estrutura e contagens sem valores. | fixed, semantic                             |
| discovery | Gerar índice compacto e esquema fechado de consultar a partir de declarações permitidas, com limite de tokens.                                                            | exposure, fixed, semantic                   |
| adapters  | Vincular identidade e cliente no servidor por pedido. Coordenar autorização, execução e projeção.                                                                         | discovery, exposure, query, fixed, semantic |

Preservamos o SQL específico no módulo dono. Um compilador central que reproduzisse o ledger poderia divergir do saldo financeiro. O plano usa identificadores registrados e valores parametrizados pela API pública do domínio. O executor recebe o pedido autorizado e devolve o resultado para projeção, sem depender do chat.

O adaptador de chat entrega apenas a visão do modelo ao provedor. Para datasets, exige cinco pessoas distintas por grupo antes do limite, exclui identificadores e texto livre e encerra a interação antes de leituras privadas. A exportação exige ação da pessoa no app e repete autorização e consulta no worker. Uma CLI ou cliente externo ganha um adaptador autenticado com escopo explícito e usa a mesma descoberta e execução, sem acesso direto aos routers.

A API valida blocos. A web desenha gráficos por forma e usa tabela como alternativa em `apps/web/src/features/agent-answer/`. Provedor, orçamento, histórico e streaming ficam em `chat/`.

## Como estender

1. Para um fato, declarar grão, população, data de referência e leitura pública de origem. Reutilizar dimensões e registrar definição e status.
2. Para uma medida, declarar unidade, agregação, capacidade e privacidade das fontes. Para uma função, registrar operandos, unidades de entrada e saída, fórmula legível e propagação das restrições em `query/expressions/`. Aceitar apenas operações registradas.
3. Atualizar esquema e descoberta. Testar paridade, unidades inválidas, acesso por cliente e perfil, grupos pequenos antes de ordenar e limitar e reexecução de exportação quando aplicável.

Hoje a porta reexporta implementações existentes. O lint restringe imports externos e impede dependências de semantic em chat, adapters e web. As demais direções orientam a [migração](camada-de-dados-para-agentes-migracao.md).
