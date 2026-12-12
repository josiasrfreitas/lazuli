# 2.4.3 · medidas (rodada 2) · início 05:19, fim ~05:35 (relógio da máquina)

## Segurança (abrir grava?)
| overlay | o que monta | abrir grava? | aberto? |
|---|---|---|---|
| Menu "Outras ações" (ficha) | Popover; itens só trocam estado local/URL (`setMaterial`, `setDetails`, `setContractId`, `setReversingPayment`, `setTreatmentIds`) | não | sim, claro/escuro |
| Renegociação | `renegotiationOptions` (query, RepeatableRead), prévia `utils.finance.previewRenegotiation.fetch` (procedure `.query`); `confirmRenegotiation` só na confirmação | não | sim, claro/escuro, 1440/390 |
| Encerramento (aba "Rescindir contrato" do mesmo diálogo) | `previewTermination` (`.query`); `confirmTermination` só no envio | não | sim, claro/escuro, 1440/390 |
| Estorno | `paymentReversalOptions`, `paymentMethods` (queries); `reversePayment` só no botão de confirmar; escolher recebimento é `useState` | não | sim, claro/escuro, 1440/390 |
| Material didático | queries; `addContractMaterial` só no botão | não | sim, claro/escuro |
| Filtro "Situação" (ficha) | popover local | não | sim, claro |
| Rematrícula | `renewalTerms` (query); `createMonthlyContract` só no submit do form | não | **não aberto: sem contrato com rematrícula pendente** (consulta SQL de leitura com a regra de `pendingRenewalWhere`: 0 linhas; `/contratos` sem link "Rematricular") |
| Novo contrato pela ficha | botão "Criar contrato" do estado vazio só faz `setCreatingContract(true)`; `createMonthlyContract` só no submit | não | sim, claro/escuro, 1440 |
| Comprovantes | `installmentPayments` (query); upload só com arquivo escolhido + botão. Link do comprovante não aberto | não | sim, claro |
| Barra de seleção (recebíveis) | `useState` local (`setRows`) | não | sim, claro/escuro; desmarcada no fim |
| Filtros recebíveis (Situação, Origem, Vencimento, Mais filtros, Filtros ativos) | popovers; nada alterado | não | sim, claro |
| Registrar pagamento / Negociar | `confirmPayments`/`createPaymentMethod`/`confirmTreatment` só em botões | não | sim, escuro 1440 e 390 |
| Filtros contratos (Rematrículas e materiais, Situação, Modalidade, Mais filtros) | popovers | não | sim, escuro |
| Novo contrato (/contratos) | idem | não | sim, escuro 390 |
| Parcelas a pagar: Registrar pagamento | `recordSupplierPayment` só no envio | — | **não aberto: lista vazia, botão desabilitado** |
| Fornecedor, Motivo (parcelas a pagar) | popovers | não | sim, escuro |
| Detalhe da despesa, pagamento a fornecedor, histórico, estorno, recorrência | mutations só no envio | — | só código (sem dados) |
| Wizard Novo aluno, etapa contrato | avançar exige `validateDados` (nome etc.) e o fluxo grava (`enrollNew`/`resumeIntake`) | — | **não aberto**: chegar à etapa exige digitar dados pessoais |
| Exportar | grava no clique | — | não clicado |

## Encerramento · cartão "Matrículas a encerrar" (alterado)
`has-[[data-checked]]:border-primary/50 bg-accent/30` → `border-interactive bg-accent`
| viewport | diálogo | cartão | dialog-body scroll/client | 3 campos (Multa, Encargos, Vencimento) | rodapé |
|---|---|---|---|---|---|
| 1440 antes | 160,237,1120,427 | 632,424,623,38 | 297/297 | 632,328,147,32 · 791,328,226,32 · 1029,328,226,32 | 185,607,1070,32 |
| 1440 depois (claro e escuro) | igual | igual | 297/297 | igual | igual |
| 390 antes | 16,32,358,780 | 41,721,308,38 | 717/555 | 41,475,308,32 · 41,541,308,32 · 41,607,308,32 | 41,711,308,76 |
| 390 depois (claro e escuro) | igual | igual | 717/555 | igual | igual |

## Estorno · recebimento escolhido (alterado)
`aria-pressed:bg-accent/40` → `aria-pressed:bg-accent` (borda `primary` mantida)
| viewport | diálogo | item escolhido | item seguinte | select | input valor | botão Registrar | roláveis |
|---|---|---|---|---|---|---|---|
| 1440 antes | 144,214,1152,472 | 173,339,204,80 | 173,427,204,62 | 1083,438,188,32 | 731,417,112,32 | 1109,617,162,40 | body 351/351 · lista 718/326 |
| 1440 depois (claro e escuro) | igual | igual | igual | igual | igual | igual | igual |
| 390 antes | 16,32,358,780 | 45,175,288,62 | 45,245,288,62 | 41,803,308,32 | 237,502,112,32 | 187,982,162,40 | body 880/641 · lista 700/160 |
| 390 depois | igual | igual | igual | igual | igual | igual | igual |

## Contrastes (WCAG, valores dos tokens; fundo do diálogo = --popover)
| | claro antes → depois | escuro antes → depois |
|---|---|---|
| Encerramento: fundo selecionado × popover | 1.05 → 1.17 | 1.03 → 1.13 |
| Encerramento: borda selecionada × popover (marca, alvo 3:1) | 2.65 → 8.80 | 2.71 → 6.31 |
| Encerramento: texto × fundo selecionado | ~15.0 → ~13.4 | ~11.8 → ~10.9 |
| Estorno: fundo escolhido × popover | 1.06 → 1.17 | 1.05 → 1.13 |
| Estorno: borda primary × fundo escolhido | 8.28 → 7.54 | 6.02 → 5.60 |

Recebimentos (student-payments.module.css) hover/aberto `--accent`: × popover 1.17 (claro) contra 1.08 do `--row-hover`; no escuro `--row-hover` (#17204a) fica mais escuro que o popover. Mantido.
