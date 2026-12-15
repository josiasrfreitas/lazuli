# Camada de dados para agentes

Status: Proposed
Decision date: 2026-12-15
Supersedes: None
Superseded by: None
Implementation evidence: [entrada](../../packages/api/src/agent-data/index.ts), [fronteiras](../../tooling/eslint/base.json), [teste](../../tooling/eslint/test/guardrails.unit.test.js)

## Contexto

Hoje o chat combina descoberta, execução e apresentação de leituras. Repetir essas decisões na exportação ou na CLI permitiria divergências de cálculo e permissão. Mantemos as garantias propostas em [0030](0030-read-catalog-as-the-only-surface-for-non-app-clients.md), [0031](0031-stream-chat-from-the-web-process.md) e [0032](0032-expose-parameterized-read-only-datasets.md).

## Decisão

Dentro da API, consumidores importam apenas de `agent-data/index.ts`. As entradas existentes do pacote delegarão a essa porta sem abrir subcaminhos. Internamente os imports seguem a tabela, sem voltar pelo índice.

| Pasta     | Responsabilidade                                                                                                                                                                | Pode importar da camada                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| semantic  | Fatos tipados por grão, dimensões comuns e definições em português com status. Cada medida tem uma única definição.                                                             | Nada                                        |
| fixed     | Chaves estáveis, entradas e leituras nomeadas com proveniência e paridade.                                                                                                      | semantic                                    |
| query     | Validar pedido fixo ou composto, conferir unidades, agregar por fato antes de combinar, executar em transação somente leitura com prazo e teto de grupos.                       | fixed, semantic                             |
| exposure  | Intersectar perfil e escopo do cliente por campo antes da execução. Separar linhas locais de agregados para o modelo e formar o evento de auditoria conforme o tipo de leitura. | fixed, semantic                             |
| discovery | Gerar por funções puras o índice compacto e esquema fechado de consultar a partir de declarações permitidas, com limite de tokens.                                              | exposure, fixed, semantic                   |
| adapters  | Vincular identidade e cliente no servidor por pedido. Um único coordenador ordena autorização, execução, projeção e auditoria para todos os clientes.                           | discovery, exposure, query, fixed, semantic |

Preservamos o SQL específico no módulo dono. Um compilador central que reproduzisse o ledger poderia divergir do saldo financeiro. O plano usa identificadores registrados e valores parametrizados pela API pública do domínio. O executor recebe o pedido autorizado e devolve o resultado para projeção, sem depender do chat.

O adaptador de chat entrega apenas a visão do modelo ao provedor. A ADR 0032 continua em vigor até substituição explícita. Em 14/12/2026, o responsável decidiu “pode deixar o modelo ver”. Totais escalares, grupos por eixos sem entidades e suas expressões entram na visão do modelo sem mínimo de pessoas. A ADR 0031 delimita os rótulos de configuração permitidos. Suprimir totais não aditivos e excluir identificadores e texto livre. Filtros pessoais encerram a interação antes da resolução local.

### Alteração de 15/12/2026

Por decisão do responsável, o modelo analisa os agregados antes de publicar. O limite da ADR 0031 passa a três leituras de fatos ou de consultas prontas e cinco pedidos ao provedor para permitir comparar recortes, reformular uma vez e responder. Incluir períodos, filtros não pessoais, eixos, rótulos, unidades e grupos na ordem exibida. Dimensionar a projeção integral antes de autorizar o envio ao provedor. Se não couber, pedir um agrupamento menor ou um limite explícito, sem enviar amostras. Em eixos pessoais enviar apenas esses totais e a contagem de linhas omitidas. Nomes, identificadores, texto livre e linhas por pessoa, mesmo com pseudônimo, ficam na escola. A mesma projeção alimenta a memória após nova validação de acesso. A memória fica na mensagem privada da conversa. A auditoria de chamadas conserva a estrutura da consulta sem valores recuperados. A listagem administrativa oculta as respostas.

A mesma análise e a mesma memória autorizada valem para as consultas prontas. Usar a consulta pronta quando os fatos não expressarem o pedido. Não combinar resultados de leituras distintas em uma nova tabela.

Na auditoria de chaves fixas, preservar a ADR 0031. Registrar chave quando conhecida, classificação e desfecho, mais entradas validadas e contagem de linhas no sucesso. Para datasets, registrar a estrutura validada, classe, desfecho e contagem no sucesso, sem valores dos filtros, datas ou linhas. Nunca persistir o identificador de chamada do provedor.

A exportação exige ação da pessoa no app e repete autorização e consulta no worker. Uma CLI ou cliente externo ganha um adaptador autenticado com escopo explícito e usa a mesma descoberta e execução, sem acesso direto aos routers.

A API valida blocos. A web desenha gráficos por forma e usa tabela como alternativa em `apps/web/src/features/agent-answer/`. Provedor, orçamento, histórico e streaming ficam em `chat/`.

## Como estender

1. Para um fato, declarar grão, população, data de referência e leitura pública de origem. Reutilizar dimensões e registrar definição e status.
2. Para uma medida, declarar unidade, agregação, capacidade e privacidade das fontes. Para uma função, registrar operandos, unidades de entrada e saída, fórmula legível e propagação das restrições em `query/expressions/`. Somente o servidor compõe operações registradas. A ADR 0032 permite apenas árvores tipadas de funções registradas. As junções são internas.
3. Atualizar esquema e descoberta. Testar paridade, unidades inválidas, acesso por cliente e perfil, grupos pequenos antes de ordenar e limitar e reexecução de exportação quando aplicável.

Hoje a porta reexporta implementações existentes. O lint restringe imports externos e impede dependências de semantic em chat, adapters e web. As demais direções orientam a [migração](camada-de-dados-para-agentes-migracao.md).

## Acesso no laboratório

A chamada e a matrícula seguem o acesso administrativo dos indicadores pedagógicos de Analytics. Parcela exige acesso a contratos e recebíveis e, salvo o detalhe por pagador descrito na ADR 0032, aos totais financeiros. A autorização considera todas as medidas antes da leitura. A auditoria registra as classes na ordem das medidas, a estrutura das funções sem constantes ou apelidos e a quantidade de linhas entregues à interface. A entrada do laboratório continua exclusiva de SYSTEM_ADMIN.

## Descoberta no chat em 15/12/2026

A chave pública `fatos` reúne medidas, eixos e expressões. O adaptador mantém o identificador interno
`recebiveis` para auditoria e compatibilidade. As medidas antigas previsto, saldo, parcelas, pagadores
e ticket correspondem às de mesmo nome em parcela. O catálogo de telas e exportações permanece intacto.

Retiramos da descoberta saldo_vencido (parcela.saldo e parcela.pagadores com situação OVERDUE).
Alunos_por_idade já fica fora do chat por ser pendente. A comparação de valores está em
[facts.integration.test.ts](../../packages/api/test/agent-data/facts.integration.test.ts).
Mantemos como fixos os recortes sem equivalência completa, inclusive o percentual de caixa sobre previsto de receita_mensal,
faixas financeiras de atraso_por_faixa (diferentes da idade das pendências), detalhes nominais
e séries semanais. Para previsto, usar parcela.previsto por vencimento. Entradas no caixa
usam pagamento.recebido por data do movimento, com filtro opcional por método. A taxa de
recebimento usa parcela.taxa_recebimento sobre os vencimentos já ocorridos.

### Composição no chat em 15/12/2026

O modelo decide a montagem e pode chamar `compor` sobre leituras desta resposta ou
evidências reautorizadas do histórico. A ferramenta ocupa uma das três posições de resultado.
Mantêm-se o teto de cinco pedidos ao provedor, a reserva por etapa, o prazo e os limites de
projeção integral da ADR 0031. Nenhuma operação consulta o banco ou executa código fornecido.

A ordem é junção interna de grupos únicos nos mesmos eixos, filtro, um cálculo, ordenação
com posição e limite opcionais e seleção das medidas. Há no máximo 500 linhas e 16 colunas.
Uma nova composição pode usar o resultado anterior. Aritmética decimal e regras de população
também se aplicam às citações. Totais exigem medidas aditivas. Bases nulas em divisões não
geram zero. Recusar e explicar incompatibilidade de população, unidade ou granularidade.

O servidor mantém a origem local das células por leitura, índice do grupo, coluna e operação.
A projeção para revisão e memória não inclui linhas individuais, identificadores ou texto
livre. Detalhes pessoais só existem na resposta corrente. Na retomada, revalidar cada origem
com o perfil atual e descartar o histórico em caso de perda de acesso. Na auditoria de
composição guardar operações, desfecho e contagem, sem valores, apelidos ou argumentos livres.
A evidência de memória fica separada como nas leituras.

A decisão final ordena os blocos e indica forma, título e medidas em destaque. O servidor
restringe títulos aos rótulos do recorte, mantém o rótulo original nos apelidos e envia
uma linha de medidas, períodos e filtros em cada bloco. Citações continuam vinculadas a
células verificadas pelo servidor.
