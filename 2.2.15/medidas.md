# 2.2.15 · medidas e segurança

## Segurança (abrir grava algo?)
Nenhum overlay da fatia dispara mutation ao montar. Mutations só no submit/click de ação:
- teacher-dialog / use-teacher-documents: sessão de upload só em ensureSession (QR "celular" e envio de arquivo). Aberto; QR, foto e arquivo NÃO clicados.
- departure-dialog: previewDeparture é query (hash sha256, só leitura). Aberto.
- assignment, capacity, close, create, plan-form, risk-limit, postpone, reset (resetPreview é query), find-student, movement, placement-form: só query ao abrir. Abertos.
- Itens de menu que executam direto (NÃO clicados): "Atualizar turmas de origem" (Opções da formação), "Preparar aulas" (Ações da turma), "Exportar ... Excel".
- Capacidade: digitei "5" só para medir a cor do aviso, restaurei "16", fechei com Esc. Nada enviado. Sem captura desse estado.

## Paridade (antes = main via estilo inline na mesma página; depois = branch)
| Overlay | Viewport | Caixa diálogo | Corpo rolável sH/cH | Internos | Igual? |
|---|---|---|---|---|---|
| Acompanhamento dos alunos (ocorrências) | 1440 | 336,32,768,836 | 840/671 | itens 718x291/291/223; h3 684x26; footer 684x40 | sim |
| idem | 390 | 16,32,358,780 | 1221/553 | itens 308x460/393/331; h3 51/26/51 (2,1,2 linhas nos dois) | sim |
| Prévia de saúde do aluno (hover) | 1440 | painel 297,292,320,237 | — | filhos 286x48/99/15 | sim |
| idem + cartões healthFocus | 390 | diálogo 16,32,358,780; painel 41,235,320,237 | 731/589 | cartões 308x45 x3 | sim |
| O que forma o score | 1440 | 272,133,896,635 | sem rolagem | blocos 411x109 x4 | sim |
| idem | 390 | 16,32,358,780 | 837/661 | blocos 308x109 x4 | sim |
| Reiniciar formação | 1440 | 528,305,384,291 | sem rolagem | resumo 334x152; filhos 24/72/40; botões iguais | sim |
| idem | 390 | 16,251,358,343 | sem rolagem | resumo 308x152; botões iguais | sim |
| Capacidade (aviso) | 1440 | — | — | aviso 334x18 em 553,522 nos dois | sim |

## Contrastes
- Aviso de capacidade: main = herdava foreground (#14182b, classe text-warning-foreground inexistente); agora --warning #a85200 sobre #fff 5.42:1; escuro #ff8a24 sobre popover #1b2450 6.30:1.
- muted sobre bloco do "score": claro 5.26 (accent) -> 6.15 (#fff); escuro 5.80 -> 6.53.
- --border sobre popover: claro 1.30:1, escuro 1.12:1 (fio decorativo do sistema; o fundo --card antigo no escuro dava 1.14:1 de degrau).
- Cartões de turma (intake-schedule) no diálogo: contorno 2.0–2.6:1, faixa esquerda 3px do grupo 5.4–8.8:1 (claro) e 6.3:1 (escuro); texto 10.6:1 no escuro. Não alterados.
