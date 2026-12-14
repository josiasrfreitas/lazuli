# Expose parameterized read-only datasets alongside the fixed catalog

Status: Proposed
Decision date: 2026-12-14
Supersedes: None. Extends [0030](0030-read-catalog-as-the-only-surface-for-non-app-clients.md).
Superseded by: None
Implementation evidence: [declaration](../../packages/api/src/catalog/datasets/receivables.ts), [compiler](../../packages/api/src/finance/internal/receivables-dataset.ts), [PostgreSQL proof](../../packages/api/test/catalog/dataset.integration.test.ts)

Direction decided by the owner on 14/12/2026; details below await his reading.

## Context

An item like `parcelas_vencidas` takes 34 lines plus an import and registration in a second file, before parity tests or adding a read. Of 40 keys, 26 await individual validation and stay outside the model listing. Even releasing them all would leave the model unable to group overdue balances and distinct payers by due month.

## Decision

Keep the catalog as the only non-app surface. Prefer the exact named answer for a screen, Analytics card or export. Otherwise let the application, chat or CLI compose one dataset request. The server validates the declared grain, dimensions, measures, time axis, operators, capability and privacy class of each field. It compiles only typed selections with bound values. Only the server chooses joins and identity. The caller may compose registered functions over selected measures using a bounded typed tree. SQL and arbitrary formulas are excluded.

Use saved requests behind stable keys after parity for `saldo_vencido`, `meios_pagamento`, both attendance series, pedagogical indicators and coverage, both lead series, contract closings and payment progress, class vacancies, expense categories and largest expenses. Keep the other 27 on their reads, including mixed cash and due dates, retention cohorts, snapshot buckets, health components and beneficiary detail. Preserve each key's gates and export policy.

### Alternatives considered

| Guarantee       | A · Add or release keys                          | B · Fixed plus datasets                                                                            | C · Model SQL on curated views                                                                 |
| --------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Read only       | Query procedures and read-only transaction       | Same wrapper, one compiled select                                                                  | Separate SELECT role, safe functions and read-only transaction                                 |
| Authority       | Session and client scope per item                | Same checks on every projection, predicate, grouping and sort, identical unknown/forbidden refusal | Per-profile grants, restricted views and isolated connection, no router access                 |
| Provider        | Classified projections, audit observation counts | Classified aggregates, local private rows                                                          | Requires expression lineage and non-additive summary checks                                    |
| Oracle and cost | Bounded tools, review each filter                | Static discovery, one read, fixed private response path, timeout and group cap                     | LIMIT cannot bound scans or adaptive probes. Needs plan gates, timeouts and isolated rendering |
| Definitions     | Screen parity, repeated adapters                 | One measure per meaning with parity                                                                | Arbitrary predicates and arithmetic drift unless restricted to reviewed expressions            |
| Export          | Authorized rerun                                 | Same path with validated request                                                                   | Revalidate SQL, role and view version on every rerun                                           |

Keep the server's existing client boundary, including the exclusion of staff records. Reuse `CatalogResult`, shape, model view, blocks, export authorization and parity tests. Render permitted rows locally. The owner decided on 2026-12-14 (“pode deixar o modelo ver”) to remove the five-person minimum. Project scalar totals, non-entity groups and their expression values even for one person. Use the configuration labels allowed by ADR 0031. Never forward personal names, identifiers or free text. Suppress non-additive totals. For private groupings, filters and periods, plan blocks before execution and end provider interaction before reading. No row-dependent retry, error, count or history on later turns. The proof passes empty rows to shape for suppressed results. Its zero is a placeholder, never a claim about the database. Export must reauthorize and rerun server-side, including saved views.

Define matrícula through Enrollment and entry rules in dashboard/operational-analytics, distinct from registration and stage placement. Name the active population and cutoff explicitly (student status versus membership at a date). Reuse the relevant dashboard read. Use finance's ledgerQuery for vencido and collectible balance, analytics payment movements for recebido (cancellation at payment, refund at reversal). Compare integer cents, counts, dates and empty periods against the owning reads on temporary PostgreSQL. Cash needs its own grain.

### Limits and reconciliation

[runDataset](../../packages/api/src/run-dataset.ts) is the sole package entry for dataset reads. It checks the session and request, opens withChatToolRead and sets a local two-second statement timeout before binding one read to that transaction. Payer groups include an identifying `pagador_id` only in local rows and columns so namesakes remain distinct.

In the Dev lab, `consultar` accepts `recebiveis` alongside the fixed keys. The chat request and usage log use source-qualified measures (`parcela.saldo`) and shared dimensions (`mes`). The chat keeps these names through execution. A dataset call ends generation. Only the interface draws the result. Group by up to six distinct dimensions shared by the requested facts. Class uses the union of active beneficiaries and the contract student, with enrollment entry inclusive and exit exclusive at the due date. Count each installment once, bucketing zero or multiple distinct classes separately. Class groups use the internal class code. Monthly ticket requires due month and divides the group’s forecast by distinct payers, rounded to cents. Show the ticket per group without summing or averaging those values.

For the same business date and active, non-waived installments on uncancelled, undeleted orders with undeleted payers, the PostgreSQL fixtures demonstrate:

- With `situacao=OVERDUE` across all years, `saldo` and distinct `pagadores` match `saldo_vencido`. The amount and installment count match the sum and row count of `parcelas_vencidas`. The amount matches only the `vencido` measure of `posicao_recebiveis`.
- By due month, `previsto` and `saldo` match `receita_mensal.previsto` and `em_aberto` for months present. Results are sparse. With only February populated the dataset returns one row and the annual view returns twelve. A saved-view adapter must fill the calendar before sorting and limiting, preserving cash-only months from the payment read.

Two known exceptions precede this proof. Soft-delete **only the order** or **only the payer** of one active unpaid overdue R$100 installment. In either case ledgerQuery excludes it, so the dataset and `saldo_vencido` return zero. The ledger-read path still lists R$100 in `parcelas_vencidas` and includes R$100 in `posicao_recebiveis.vencido`. Keep these assertions until the owner settles the rule. Do not switch those sources.

Exact totals can reveal individual values, especially in small groups. Consider five payers totaling R$500 and later six totaling R$600. Anyone who knows that only one payer was added can infer R$100. The owner accepts this inference risk. Offensive validation remains pending, including injection, authorization bypass and timing checks.

### Database indexing

At 60,000 installments, a partial active order index replaced the schedule scan but left the main scan and regressed a narrow overdue range from 281 to 990 ms in one run. Add no index yet. Push native due-date bounds into the ledger before testing a date index. Bound explicit periods to 36 months, groupings to distinct declared dimensions, filters to two, groups to 500 and statements to two seconds. Refuse overflow even for top one.

### Discovery indexing

Change consultar to accept either a key and input or a dataset request. Use compact key/title lines plus permitted dataset fields. Measured o200k_base description tokens per request for 14 visible keys at most and ten proposed datasets follow. On-demand adds the selected description to subsequent requests.

| Profile              | Current | Full | Compact + lookup | Compact + fields |
| -------------------- | ------: | ---: | ---------------: | ---------------: |
| SYSTEM_ADMIN / ADMIN |    1328 | 1732 |   329 + up to 52 |              586 |
| COORDINATOR          |     802 | 1113 |   229 + up to 53 |              412 |
| SECRETARY            |     720 |  977 |   205 + up to 34 |              344 |
| TEACHER              |       0 |    0 |                0 |                0 |

Inline fields usually take two provider requests with a read. Lookup uses all three and requires a metadata tool. Keep the three-step reservation and one data read. Index CLI list/describe by the same permitted keys, titles and fields. Example: `lazuli consultar --dataset recebiveis --group-by mes --measures saldo,pagadores --filter situacao=OVERDUE`.

## Consequences

Estimate four follow-up PRs for the first production slice: shared declarations and query procedure, parity and saved views, tool discovery and private rendering, export replay and transport tests. Each further grain needs its own adapter and evidence. No existing item is released by this proof.

## Open questions and recommendations

1. What should replace manual number approval? Require parity by measure and review each new definition.
2. Which grain goes live first? Receivables, followed by cash separately.
3. May coordination see school totals? Keep revenue-totals mandatory and allow only payer detail otherwise.
4. Should filtered answers receive model commentary? Keep them local until non-interference tests pass.
5. Should pending keys become visible together? Preserve gates until their owning reads pass review.
6. Should installments of a soft-deleted order or payer contribute? Exclude both consistently after owner confirmation and review existing records before changing either fixed read.

## Emenda de 14/12/2026 · fatos consultados na origem

Para “agregar diferentes dados, sem muito custo de computação, dados ou memória”, usar três subconsultas Kysely em [agent-data](../../packages/api/src/agent-data/index.ts). O banco lê as fontes na mesma transação, sem tabela derivada, migração ou worker. Cada fato agrega pelas mesmas chaves antes da junção. Preservar grupos sem contraparte com medida nula. Tanto o pedido financeiro quanto o de fatos aceitam até seis dimensões distintas e dois filtros. Limitar períodos explícitos a 36 meses. Recusar mais de 500 grupos após agregar e ordenar, antes do limite solicitado. Isso limita a saída, mas o banco ainda pode processar muitos eventos e grupos. Manter o limite de dois segundos por instrução e medir em escala antes de ampliar o uso.

Filtros financeiros selecionam chaves da parcela. Sem correspondência, uma consulta agrupada retorna zero linhas. Se um pagador selecionar uma turma, a frequência inclui também os colegas. Recusar pedidos mistos com filtro e sem dimensão, mesmo que haja correspondência. Um total financeiro vazio ainda produziria uma linha e traria a frequência da escola inteira. Preservar o zero financeiro isolado e aceitar totais mistos sem filtro.

O [registro](../../packages/api/src/agent-data/semantic/definitions.ts) propõe 17 termos para revisão. Usar o dia de negócio em São Paulo e distinguir três cortes.

- **Parcela.** O mês civil do vencimento inclui férias. Aplicar ajustes, baixas e estornos atuais mesmo posteriores ao período, com as divergências de exclusão já descritas. A situação considera o atraso hoje. O saldo não reconstrói posição histórica. Caixa segue a data do movimento. A inadimplência proposta divide pelo previsto total, enquanto o complemento da cobrança na tela usa somente vencimentos maturados. Duas mensalidades de R$ 100 para dois alunos do mesmo pagador dão ticket mensal por pagador de R$ 200 e receita por aluno de R$ 100. classTickets divide mensalidades contratuais atribuídas pelos ativos da turma.
- **Chamada.** Frequência bruta é o percentual de presenças nas marcações confirmadas de aulas não canceladas até hoje. Um período fixo pode ganhar marcações com o avanço do relógio. Exigir matrícula vigente, como no indicador pedagógico. As séries semanal e anual por turma podem manter o dia da saída. Reposição é atendimento separado. A frequência compensada credita minutos sem apagar faltas.
- **Matrícula.** Contar alunos distintos por turma ou na escola. Sem período, usar somente hoje mesmo agrupando por mês. Com período, usar o fim do intervalo ou de cada mês ou ano agrupado, limitado a hoje. Nunca somar fotografias. Aplicar o mesmo corte na ocupação. Excluir CORRECTION e descontar pausas e saídas agendadas efetivas, que por si só não alteram a atribuição da parcela. Comparar classTickets na mesma data, pois a tela pode escolher o semestre próximo nas férias, incluir correções e mostrar turmas vazias.

Continuidade vale na escola mesmo com troca de turma. A tolerância proposta de 60 dias para evasão e retenção difere de schoolRetention, que acompanha abandono até o corte e renovação por SemesterPlacement. A retenção pedagógica pode incluir conclusões e transferências do último dia. Preservar a decisão acadêmica registrada e distinguir continuidade sem registro de reprovação. Lead inclui alunos existentes, com origem ausente distinta de Outro e qualificação após contato ainda proposta. Risco e margem seguem sem cálculo nestes fatos.

A [regra comum](../../packages/api/src/agent-data/semantic/dimensions.ts) usa a matrícula explícita ou, na parcela, a do aluno do contrato ou beneficiário ativo. Exigir semestre vigente, entrada inclusiva e saída exclusiva. Sem turma ou com várias no vencimento, manter uma única parcela no respectivo grupo. Estágio e trilha exigem progresso único na data. Idade usa o início do semestre.

O pedido de #394 entra em runDataset com dataset recebiveis, groupBy e measures qualificadas, por exemplo `["parcela.previsto","chamada.frequencia","matricula.ativos"]` por turma. Aceitar origem como alias de tipo_cobranca. Preservar a chamada antiga sem prefixos. O adaptador do laboratório continua restrito ao financeiro. Uma integração futura dos demais fatos deve validar o pedido antes de retirar prefixos. Nesta entrega a projeção dos fatos é local, inclusive pagador e aluno. Permissões continuam no servidor.

Na [prova de integração](../../packages/api/test/agent-data/facts.integration.test.ts), dez parcelas e quinze marcações na mesma turma dão R$ 1.000 previstos, frequência de 80% e cinco ativos. Com FACT_VOLUME=1, 50 alunos, 100 parcelas e 150 marcações em PostgreSQL temporário, as medianas de cinco consultas em ms foram 10,69 por turma, 9,15 para ticket, 14,55 para receita e frequência, 16,18 para saldo vencido e frequência por aluno, 6,42 por faixa e 9,22 para receita mensal. Os tempos medem a leitura de dados para as [seis perguntas](../../packages/api/test/support/facts/questions.ts). O corte de 75% é aplicado no teste e a variação mensal fica para o compilador de expressões.

## Analytical chat

Attendance and enrollment follow the administrative checks of the pedagogical Analytics procedures. Billing requires contracts-receivables and school totals require revenue-totals. Only payer detail for balances and installment counts with billing dimensions and no expressions can omit revenue-totals. Reject the entire request on a missing capability. The lab endpoint remains SYSTEM_ADMIN only.

The model chooses measures and registered functions. The server aggregates each fact independently, joins shared keys, evaluates windows before limiting, and sends formulas and proposed definitions to the local interface. Private axes, filters and periods keep the entire result local, including expression values. The audit records expression structure without aliases, literals or result values. The chat stops at the tool call.
