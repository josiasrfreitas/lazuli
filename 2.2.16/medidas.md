# 2.2.16 · overlays da agenda, atendimento, estágios e planejamento

Nenhum arquivo alterado. Sem provas do professor (nada escopado). Sem medições de paridade (nenhum overlay alterado).

## Segurança (leitura do código antes de abrir)
| Overlay | Arquivo | Grava ao abrir? | Aberto |
|---|---|---|---|
| Detalhes da aula (admin) | class-records/class-record-dialog.tsx, lesson-details, record-attendance | Não (só queries; ChamadaEntry só p/ professor; "Ver turma" é link) | Sim |
| Aula experimental | class-records/calendar-experimental-dialog.tsx | Não | Sim |
| Atendimento (agenda) | appointments/student-appointment-dialog.tsx | Não (Reagendar/Cancelar/Registrar só abrem subtelas; não clicados) | Sim |
| Agendar atendimento etapa 1 | appointments/schedule-dialog.tsx | Não (mutation só no envio) | Sim |
| Agendar etapa 2 / exceção acadêmica | class-meeting-step, academic-exception-dialog | Não | Não (tempo; exige escolher aluno) |
| "+N Mais" | packages/ui week-calendar | — | Sim: expande a coluna no lugar, não é popover |
| Nova track / Adicionar estágio / Editar estágio / Marcar como Legacy | stage-catalog/catalog-dialog, editor-form | Não (mutation no envio) | Sim |
| Menus de ações track/estágio | stage-catalog/catalog-list.tsx (Popover + Button ghost) | Não (itens abrem diálogos) | Sim |
| Modo reordenar | stages-page.tsx | Entrar/sair é estado local; setas gravam na hora (não clicadas) | Sim, entrou e saiu |
| Nova hora-aula / hora-aula aberta / Editar atividade | hour-dialog, activity-form | Não (move só no drop; edit no envio) | Sim |
| Iniciar programação | program-dialog | Não | Sim |
| Provas | program-map.tsx | toggle local, não é overlay | — |
| Adicionar lição / Editar lição / Adicionar páginas (inline) | book-editor, catalog-dialog | Não | Sim |
| Planejamento (extra-classes, end-classes, forms) | stage-planning/* | workspace.tsx:34 chama planning.prepare.mutate ao montar se a turma não estiver preparada; end-classes "Prévia" é mutation | Não aberto (segurança + tempo) |

## Contrastes medidos (cor computada)
- hora-aula `.addRow` fio tracejado: claro #b9becd/#fff 1,86:1; escuro #36417a sobre poço #131a3a 1,77:1 (sobre popover 1,55:1). Texto 17,6:1 / 14,4:1. O botão tem texto e ícone; o fio não é o único identificador.
- Detalhes da aula `.participant:hover` (--muted #e8eaf0) sobre popover: 1,20:1, contra --row-hover 1,08:1 → mantido (mais contraste).
- `--warning` texto (ausente) 5,42:1; `--success` 8,95:1 (claro).
