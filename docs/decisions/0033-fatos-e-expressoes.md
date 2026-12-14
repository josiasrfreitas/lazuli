# Fatos e expressões verificáveis no catálogo

Status: Proposed
Decision date: 2026-12-14
Supersedes: [0032](0032-expose-parameterized-read-only-datasets.md) apenas quanto à proibição de expressões tipadas e à visão vazia obrigatória diante de período ou filtro.
Superseded by: None

## Decisão e fronteira

O dono quer “agregar diferentes dados, sem muito custo de computação, dados ou memória”. A prioridade é que duas áreas usem as mesmas definições e que um cruzamento preserve os valores originais. Em 14/12 autorizou números agregados de grupos com pelo menos cinco pessoas mesmo com filtros e período. Continua valendo a autorização por cliente, perfil e campo da ADR 0030, inclusive para filtros, ordenação e operandos intermediários. Manter uma leitura transacional, limites, auditoria e reserva da ADR 0031. A migração cria duas tabelas vazias. Toda execução desta proposta vive em testes, sem registro no catálogo, provedor ou worker.

O [registro](../../packages/api/test/support/facts/registry.ts) reúne dimensões tipadas, medidas com unidade, descrição e teste, requisitos das análises e as propostas para os 17 termos em `terms`, todos a decidir pelo dono. Não promover uma proposta a definição decidida sem aprovação e reconciliação. O compilador deriva os nomes válidos do registro. Ao integrar, versionar esse contrato, derivar dele o esquema permitido e as descrições sob demanda, e fazer telas e exportações usarem as mesmas definições após paridade. As consultas das telas continuam independentes como referência nesta prova.

## Casamento dimensional

Uma linha por ID de Installment no vencimento, outra por Attendance na data da aula. Usar datas civis America/Sao_Paulo, mês no primeiro dia. Aplicar exclusões lógicas conforme a leitura de origem. A [reconstrução](../../packages/api/test/support/facts/rebuild.ts) resolve as chaves, nunca nomes.

| Dimensão | Parcela                                                                                                              | Chamada                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Aluno    | Contrato, senão beneficiário ativo único por restrição do banco. Aluno excluído fica nulo                            | Matrícula da marcação, aluno não excluído                                                                                         |
| Turma    | Uma matrícula não corrigida na data, entrada inclusiva, saída exclusiva. Zero ou várias deixam turma e estágio nulos | Turma explícita da sessão confirmada não cancelada, exigindo correspondência com matrícula                                        |
| Estágio  | Único PedagogicalProgress da matrícula em [início, fim), nulo se ausente ou múltiplo                                 | Mesmo resolvedor                                                                                                                  |
| Pagador  | Contrato precede pedido, exigir pagador ativo                                                                        | Único contrato ativo do aluno com ambos os limites inclusivos e antes da rescisão local, pagador ativo. Lacuna ou empate dão nulo |
| Tipo     | Order.kind como aproximação do tipo contratual, que não tem enum próprio                                             | TUITION com o contrato acima, senão nulo                                                                                          |
| Mês      | Vencimento                                                                                                           | Aula                                                                                                                              |

A origem explícita vence a inferência. A mesma turma não implica a mesma população. Chaves nulas ficam no total geral e fora dos agrupamentos por aquela chave. Exibir localmente cobertura e valor sem atribuição antes de publicar. A faixa de idade segue a referência pedagógica no início do semestre, indisponível para parcela. Frequência por turma considera todas as marcações confirmadas do ano até o corte. A série semestral também exige matrícula válida na data, semestre e ausência de correção. Guardar presença, ausência e existência de cobertura de reposição atendida separadas. Nenhuma das duas séries compensa reposição.

Guardar previsto em centavos com ajustes, ajuste, dispensada e alocações líquidas de reversões. Excluir dispensas das somas. Vencida exige saldo positivo e vencimento anterior ao corte recebido do servidor. Pago por vencimento não mede caixa. Falta o fato de movimentos para recebido por data, com reversão na sua data. Excluir pedidos cancelados, pedidos e pagadores excluídos. Com uma parcela de R$ 100 e só pedido ou pagador excluído, saldo_vencido acompanha a exclusão. parcelas_vencidas e posicao_recebiveis ainda incluem R$ 100. Manter o teste da divergência até decisão.

## Correção e operação

Agrupar cada fato pela chave selecionada antes do FULL JOIN, preservando ausências como nulo. Não permitir junção de linhas entre fatos. Somar centavos inteiros antes da conversão, arredondar só na apresentação final em reais, duas casas e meio para longe de zero. O protótipo devolve centavos e razões numéricas, usa float8 após agregar e pressupõe somas dentro da precisão inteira segura. Ordenar pela chave, desempatar por ID em futuros rankings. Períodos são inclusivos e esparsos. Sem mês imediatamente anterior ou base zero, variação nula. Média móvel usa meses observados na janela civil de três meses. A interface anual deverá completar o calendário antes de limitar. Mesmo corte, dados e pedido produzem o mesmo JSON ordenado nos testes, exceto aliases aleatórios entre conversas.

Proposta operacional, sem eventos nesta entrega:

1. Após commit, registrar mudança de pedido, contrato, beneficiário, pagador, parcela, ajuste, baixa, reversão, aluno, turma, semestre, matrícula, progresso, aula, marcação ou reposição. Enfileirar só identificadores e versão. Resolver IDs antigos e novos afetados no worker, inclusive em exclusões. Serializar por chave, apagar e reinserir em transação idempotente.
2. Publicar versão e posição da fila junto com as linhas. Se atrasadas, versão incompatível ou worker sem sinal de vida, recusar o cruzamento e oferecer a leitura fixa autorizada. Alertar por idade da fila, versão e última conclusão. Falha parcial reverte a transação, repetição usa a origem atual.
3. Toda noite reconstruir em tabelas auxiliares no mesmo instantâneo, comparar chaves, contagens, centavos e marcações por mês, turma e origem antes da troca atômica. Reaplicar eventos posteriores ao corte. Em divergência inesperada, bloquear publicação, alertar com métricas sem dados pessoais e reprocessar. Versionar mudanças de definição e repetir a [suíte de reconciliação](../../packages/api/test/catalog/facts.integration.test.ts) em CI. A prova mede reconstrução integral e testa também uma parcela isolada.

## Liberdade com limites explícitos

O [esquema JSON](../../packages/api/test/support/facts/compiler.ts) é gerado por z.toJSONSchema(request). Objetos fechados, uma dimensão, uma a quatro expressões, período opcional, filtros de atraso e limite de frequência por aluno. Folhas escolhem uma medida qualificada, nós internos recebem operandos tipados. O servidor escolhe fonte, coluna, funções e fórmula legível com unidade para mostrar junto do resultado. Datas, quantis e limites entram como parâmetros. Nenhum SQL do cliente. Recusar soma de razões, soma de dinheiro e pessoas, log de unidade física e janelas aninhadas. Dinheiro dividido por pessoas produz centavos por pessoa. Divisão por zero e log fora do domínio dão nulo.

A [avaliação](../../packages/api/test/support/facts/questions.ts) fixa seis pedidos. Q1 previsto por turma, Q2 previsto por pagador distinto, Q3 previsto e frequência por turma, Q4 saldo vencido e frequência inferior a 75% por aluno local, Q5 frequência ponderada por marcações por faixa, Q6 variação mensal do previsto. Receita, ticket e corte são hipóteses. A matriz gera perguntas por tipo e fato, com plano de requisitos e pedido executável para oito combinações. Apenas parcela e chamada têm adaptadores. Demais planos não são ferramentas disponíveis.

| Tipo             | Requisito e finalidade                                                                                                                                                                      | Aplicação e exemplos                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Comparação       | sum para aditivos, count para eventos, count_distinct para pessoas, avg para médias, div para taxas, mul para escala, add e sub para compor e contrastar, log natural para razões positivas | Qualquer fato com grupo. Q1 a Q5, Q3 combina indicadores, Q4 filtra |
| Tendência        | pct_change e moving_avg exigem tempo para variação e suavização                                                                                                                             | Todos com mês, Q6                                                   |
| Composição       | share divide soma pelo total aditivo selecionado                                                                                                                                            | Parcela, chamada, caixa, despesa, matrícula e lead por categoria    |
| Distribuição     | min e max para extremos, median e percentile para posição, stddev amostral para dispersão, bin futuro para faixas                                                                           | Medidas numéricas dos seis fatos e notas                            |
| Ranking          | rank futuro ordena grupos com empates                                                                                                                                                       | Turmas, caixa por meio, despesas por motivo                         |
| Relação          | corr futuro exige duas medidas no mesmo grão e variância positiva                                                                                                                           | Previsto e pago por parcela. Q3 não pede correlação                 |
| Coorte           | first futuro fixa primeira data por entidade antes do filtro                                                                                                                                | Matrícula, lead, parcela, chamada e caixa                           |
| Funil            | funnel futuro exige etapas ordenadas da mesma oportunidade                                                                                                                                  | AdmissionCandidate, EntryVisit realizada, Enrollment vinculada      |
| Tempo até evento | days futuro mede intervalo, survival estima permanência com censura à direita                                                                                                               | Matrícula até saída ou lead até matrícula                           |
| Anomalia         | zscore futuro compara ao histórico anterior da própria série com dispersão positiva                                                                                                         | Todos com histórico                                                 |
| Projeção simples | project futuro prolonga a média móvel com horizonte declarado                                                                                                                               | Matrículas, leads, caixa, despesas, parcelas e presenças            |

São 17 operações implementadas e nove candidatas. O registro futuro deve exigir grão, unidade, versão e teste também para cada novo fato. Separar aula de marcação para contar aulas sem chamada, nota por avaliação, visita por oportunidade, contrato por vigência, colocação por evento e saúde por corte. Não inferir satisfação de presença ou causalidade de correlação.

## Provedor e orçamento

Contar distintos antes de limitar, em cada fato contribuinte. Na parcela exigir cinco pagadores e cinco alunos, na chamada cinco alunos. Remover grupos menores, bloquear toda janela que possa incorporá-los e manter aluno e pagador locais. Acima de 50 grupos nenhuma linha ao modelo. Substituir turma e estágio por rótulo ordinal local. Não enviar totais auxiliares de grupos omitidos. Ainda se pode subtrair R$ 500 de cinco pessoas de R$ 600 de seis e descobrir R$ 100 por conhecimento externo, inclusive variando datas e filtros. O limiar por resposta não protege diferenças nem valores extremos. Auditar consultas correlatas e considerar recortes fixos e supressão complementar.

O interesse em “pessoa_1, pessoa_2 e todo seu financeiro, todo seu pedagógico, relacionar pessoas” não autoriza enviar linhas. A [projeção experimental](../../packages/api/test/support/facts/private.ts) só aceita aliases aleatórios por conversa, mês, faixa controlada e números exatos. Manter o mapa inverso local, descartá-lo ao fim e excluir texto, identificadores e histórico bruto. Padrões raros ainda permitem reidentificação. Exigir confirmação do dono sobre contrato, retenção e LGPD antes de qualquer uso externo.

O [teste de orçamento](../../packages/api/test/catalog/facts.unit.test.ts) contém o texto proposto integral. Para ADMIN com 14 chaves, js-tiktoken o200k_base mede 1.713 tokens hoje e 312 com índice compacto. O teto de 800 cobre instruções e índice. O esquema adicional custa 742 separadamente, sem histórico, mensagens nem resposta. Não medimos acerto de seleção. Oferecer descrições autorizadas sob demanda sem leitura de dados.

- O servidor já restringe chaves e acesso, valida parâmetros, devolve apenas a projeção permitida, trava a segunda consulta inclusive após erro e limita etapas. Isso não obriga o modelo a consultar.
- Para blocos já verifica JSON, tipos, limites de blocos, texto e séries, ID da resposta, colunas, agregações, filtros, ordenação e compatibilidade gráfica. Normaliza o ID para 1, a interface calcula os valores. Revalidar localmente sem realimentar o modelo. O fluxo também aceita texto livre. Migrar o formato para esquema de saída antes de retirar os exemplos.
- Idioma, domínio escolar, não descrever telas, tratar histórico como dados, não inventar números, nomes e tendências, não narrar dados ocultos, explicar lacunas, recusar estimativas financeiras, não gerar código, HTML ou links, distinguir vencimento de caixa, usar datas para semestre e preferir gráficos são instruções sem garantia semântica. Mover o direcionamento de frequência por faixa à descrição da medida. Data vem do servidor.

## Passo 3, somente desenho para Dev/Admin

Exibir código e resultado, registrar versão, hash do programa, parâmetros e métricas sem linhas. Análise textual de ocorrências exigiria outra autorização e outra entrada. Modelos próprios e inferência causal exigem desenho e validação especializados. Executar código por si só não estabelece causa.

| Opção                                | Exposição e retenção                                                                                                                                                                                                                                                                                                                                                              | Custo, esforço e auditoria                                                                                                                                                                                                                                                        |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code Interpreter na Responses API    | [Guia](https://developers.openai.com/api/docs/guides/tools-code-interpreter) confirma Python e arquivos no contêiner do provedor, expiração após 20 minutos de inatividade. [Controles de dados](https://developers.openai.com/api/docs/guides/your-data) distinguem estado temporário e arquivos originais. Não confirmei indisponibilidade geral com ZDR nem condições da conta | [Preço](https://developers.openai.com/api/docs/pricing) separado por memória e tempo, referência de US$ 0,03 por 1 GB e sessão de 20 minutos, com cobrança por minuto em sessões elegíveis. Menos operação, menor controle do ambiente e necessidade de auditar upload e exclusão |
| Sandbox própria no worker, preferida | Processo efêmero isolado, sem rede, banco, credenciais, volumes ou persistência. Só tabela pseudonimizada em memória. Descartar ambiente ao terminar                                                                                                                                                                                                                              | Infraestrutura, correções e isolamento sob responsabilidade local. Limitar CPU, memória, processos, tempo e saída. Fixar imagem e bibliotecas para reprodução. Aceitar só agregados revalidados pelo servidor com linhagem e limiar, nunca stdout arbitrário                      |

## Cobertura prevista

O [banco classificado](evidence/facts-coverage.md) contém cada pergunta e sua justificativa. As contagens representam capacidade proposta, não permissões nem respostas já liberadas. BI, ciência de dados, financeiro, marketing, admissões, coordenação pedagógica, direção e operações têm 20 perguntas cada.

| Papel | COBRE | COBRE COM DEFINIÇÃO | FALTA DADO | FORA DO ESCOPO |
| ----- | ----: | ------------------: | ---------: | -------------: |
| BI    |     7 |                  12 |          0 |              1 |
| CD    |     0 |                   4 |          0 |             16 |
| CF    |     2 |                  10 |          6 |              2 |
| MK    |     1 |                   6 |         11 |              2 |
| AD    |     4 |                   9 |          5 |              2 |
| CP    |     6 |                  11 |          3 |              0 |
| DI    |     0 |                  11 |          5 |              4 |
| OP    |     5 |                   7 |          8 |              0 |
| Total |    25 |                  70 |         38 |             27 |

Dependências por número de perguntas COBRE ou COBRE COM DEFINIÇÃO, com sobreposição e sem os dois fatos da prova. matricula (43), lead (16), aula (14), nota (12), caixa (10), despesa (6), visita (6), contrato (5), colocacao (4), saude (2), ocorrencia (1), atendimento (1).

### Vinte prioridades

Notação de plano futuro `grão | filtro | expressão`. Hoje só os pedidos de questions.ts e a matriz executável compilam. Onde falta definição, a linha explicita a decisão que impede compilar. Toda lista de pessoas permanece local.

| Prioridade    | Plano ou motivo de recusa                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 CD2         | Predição multivariada de evasão requer modelo próprio                                                                                                                   |
| 2 BI4 e CF18  | Fixar denominador e corte Pareto. Agrupar saldo vencido em dias 1–30, 31–60, 61–90, 91+ e ordenar participação por pagador                                              |
| 3 CF1         | `dia / hoje até hoje+89 / sum(parcela.saldo) - sum(despesa.aberta)`. Decidir se fluxo agendado basta                                                                    |
| 4 CP6         | Fixar versão, pesos e faixa de risco. Listar componentes locais, sem prever desistência                                                                                 |
| 5 CD1         | Definir abandono, retorno e censura. `trilha, first(entrada) / até corte / survival(entrada,saida,corte)`                                                               |
| 6 CF12        | Fixar evasão constante. `total / mensalidades / sum(previsto) × 0,08 × (1 − evasão histórica)` como cenário                                                             |
| 7 CD3         | AUC e calibração temporal exigem validação externa à gramática                                                                                                          |
| 8 MK3         | Fixar origem e pontualidade. `origem / convertidos / avg(dias matriculado), avg(quitação em dia)` após resumir por aluno                                                |
| 9 CF8         | Falta decidir rateio por aluno-dia e competência da despesa por turma                                                                                                   |
| 10 BI7 e OP10 | `turma / vigentes hoje / count(matrícula) ÷ capacidade < 0,60`. Para juntar, definir horário compatível e capacidade conjunta                                           |
| 11 AD1        | Fixar precedência de contato, visita realizada, teste e matrícula. Contar oportunidade uma vez na última etapa                                                          |
| 12 AD7 e OP8  | Definir entrada em espera, demanda e capacidade. Contar por estágio e horário, medir dias e arredondar vagas faltantes por capacidade para cima                         |
| 13 CD7        | Intervalo de confiança em três períodos exige modelo próprio                                                                                                            |
| 14 CP3        | `aluno / semana civil atual, aulas confirmadas até hoje / funnel(ausente,ausente,ausente, consecutivo=true)` em ordem de data, hora e ID. Requer hora e operador futuro |
| 15 CD4 e CP20 | Efeito ajustado fora do escopo. Para comparação descritiva, decidir atribuição docente e subtrair a média da etapa em nota e retenção                                   |
| 16 CF5        | Fixar referência bruta e evitar dupla contagem de ajuste de pontualidade e dispensa                                                                                     |
| 17 CD6        | Efeito causal requer contrafactual                                                                                                                                      |
| 18 DI3        | Definir evasão. Contar por motivo registrado e multiplicar por ticket de referência. Não inferir causa de texto                                                         |
| 19 AD18       | Definir se vale falta de anexo assinado ou primeira parcela sem baixa, e prazo de tolerância                                                                            |
| 20 CF10       | Definir custo fixo e variável. Dividir fixo por ticket menos variável unitário, recusar contribuição não positiva e arredondar para cima                                |

## Medição sintética

PostgreSQL 19 temporário, índices copiados, uma turma, três marcações por aluno. Cenário 10× da prova com 50 pessoas, duas parcelas e uma baixa por pessoa. Cenário grande com 5.000 pessoas, doze parcelas e oito baixas por pessoa. Uma reconstrução, pg_total_relation_size em bytes e mediana de cinco execuções locais por pergunta em ms, incluindo compilação e leitura, sem provedor nem serialização de pseudônimos. Reexecutar com FACT_VOLUME=1 no teste de integração em banco temporário migrado. Não extrapolar para latência concorrente, WAL ou uso de memória de produção.

| Parcelas / chamadas | Reconstrução ms | Bytes parcela / chamada |    Q1 |    Q2 |    Q3 |    Q4 |    Q5 |    Q6 |
| ------------------- | --------------: | ----------------------- | ----: | ----: | ----: | ----: | ----: | ----: |
| 100 / 150           |            9,42 | 65.536 / 73.728         |  1,09 |  0,79 |  0,95 |  1,08 |  0,86 |  0,81 |
| 60.000 / 15.000     |          594,32 | 10.543.104 / 2.768.896  | 39,10 | 22,12 | 49,32 | 25,86 | 14,22 | 45,19 |
