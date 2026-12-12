# 2.3.2 Comercial: overlays, medidas

## Segurança (abrir grava?)
| Overlay | Arquivo | Abrir grava? | Aberto? |
|---|---|---|---|
| Novo lead / Editar lead | admissions/lead-capture-dialog.tsx | não (capture/details só no submit) | sim |
| Filtros Status/Interesse/Filtros ativos | packages/ui table-filters | não | sim |
| Mais ações do lead | candidate-page.tsx:205 | não; Arquivar/Reabrir gravam no clique (não clicados) | sim (ativo e arquivado) |
| Agendar/Remarcar experimental | visit-dialog.tsx, trial-visit-dialog-view.tsx | não (schedule só no submit; efeito = relógio) | sim |
| Agendar nivelamento | placement-schedule*.tsx | não (efeito = relógio e onDraftChange local) | sim |
| Menu "..." da visita | candidate-visits.tsx:370 | não | sim |
| Cancelar aula / Registrar comparecimento | visit-outcome.tsx | não (outcome só no submit) | sim |
| Diálogo do nivelamento | placement-visit-details.tsx / placement-assessment.tsx | não ao montar (upload só ao escolher arquivo); select "Responsável" grava no change (l. 383) | NÃO: nenhum lead com visita de nivelamento nos dados |
| Alocação pendente | pending-allocation.tsx | não; "Retirar da fila" grava no clique (não clicado) | sim (nova e editar) |
| student-link | student-link.tsx | n/a | não renderiza: só usado por candidate-dialog (código morto) |
| Analytics: Período / Responsável | finance-analytics/analytics-filters.tsx | não | sim |
| Tooltip gráficos / details | enrollment-production.tsx, contract-closings*.tsx | não | sim |
| Mais filtros / Novo colaborador / ficha | teachers/employees-page.tsx, teacher-dialog.tsx | não ao montar (sessão de upload só no QR, não aberto) | sim |

## Paridade (antes = main via estilo inline; depois = código)
Período 1440: popover 1114.8,264.6 212.8x80.7; label 188.1x56; select 188.1x33.6; scroll 83/83 -> idêntico.
Responsável 1440: popover 1106,762 224x85; label 198x59; select 198x35.4; 83/83 -> idêntico.
Período 390: popover 124.8,313.6 212.8x80.7; select 188.1x33.6 -> idêntico.
Responsável 390: popover 33,761 224x85; select 198x35.4 -> idêntico.
Tooltip 1440: 1005,673 118x75 antes = depois; 390: 141,638 118x75 antes = depois.

## Contrastes (cor computada)
Borda do select no popover, claro: antes --border #dfe2ea vs popover #fff 1.30:1; depois --input #7d839a 3.76:1.
Escuro: antes rgb(35,44,90) vs popover rgb(27,36,80) 1.12:1; depois rgb(119,130,179) 3.98:1 (4.84:1 vs campo).
Foco (--ring) vs popover: claro 8.80:1, escuro 6.31:1. Texto do select: 17.57:1 claro, 15.32:1 escuro.
Texto do details "Como os valores...": rgb(90,97,120) sobre #fff ~6.2:1.
