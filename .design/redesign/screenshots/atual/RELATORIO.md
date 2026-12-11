# Inventário visual do admin (estado anterior ao redesign)

Capturado em 2026-12-10/11 na worktree `redesign-pedra`, dev server em `http://redesign-pedra.lazuli.localhost`,
usuário admin `dev@lazuli.local` (Clara Ribeiro), tema claro 1440x900 salvo indicação (`-escuro`, `-390`).
PNGs em pastas por módulo; cada tela tem `NN-nome.png` (viewport) e `NN-nome-full.png` (página inteira, só telas);
modais/popovers só têm o viewport. Galeria: `index.html`. Scripts: `_captura/` (`cap.py`, `sub.py`, `B*.py`, `capture.jsonl`
com rota/h1/estado de cada captura).

**Não coberto: área do professor (pedido por último) e `/login`/`/cadastrar-senha`** (motivos na seção 2.7 e 2.6).
Pendências finais: `ficha-docente/03-alunos` sem `-full` (a captura da página inteira derrubou a ponte do browser; a aba carrega 32 skeletons por mais de 30 s) e diálogo "Registrar pagamento" de parcelas a pagar. Nenhum formulário foi enviado; nenhuma ação gravou dados (exceção autorizada: login por link mágico do admin).

## 1. Telas por padrão

Módulos conforme `apps/web/src/components/app-shell/nav-items.ts`: Início, Pedagógico, Comercial e Pessoas,
Financeiro, Sistema (= "Administração" neste relatório). Rotas fora do menu (acompanhamento, atendimentos, materiais,
workshop, planejamento, próximo semestre) foram alocadas em Pedagógico, porque nascem de telas pedagógicas.

| Padrão                  | Tela                                                                | Rota                                                                               | Pasta                                                                           |
| ----------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Dashboard               | Home com pendências                                                 | `/`                                                                                | `inicio/home`                                                                   |
| Dashboard               | Analytics pedagógicos                                               | `/pedagogico/analytics`                                                            | `pedagogico/analytics`                                                          |
| Dashboard               | Analytics comercial                                                 | `/comercial/analytics`                                                             | `comercial/analytics`                                                           |
| Dashboard               | Analytics financeiro                                                | `/financeiro`                                                                      | `financeiro/analytics`                                                          |
| Tabela                  | Alunos                                                              | `/alunos`                                                                          | `pedagogico/alunos`                                                             |
| Tabela                  | Docentes                                                            | `/professores`                                                                     | `pedagogico/docentes`                                                           |
| Tabela                  | Turmas                                                              | `/turmas`                                                                          | `pedagogico/turmas`                                                             |
| Tabela                  | Colaboradores                                                       | `/colaboradores`                                                                   | `comercial/colaboradores`                                                       |
| Tabela                  | Leads                                                               | `/interessados`                                                                    | `comercial/leads`                                                               |
| Tabela                  | Contratos                                                           | `/contratos`                                                                       | `financeiro/contratos`                                                          |
| Tabela                  | Recebíveis                                                          | `/recebiveis`                                                                      | `financeiro/recebiveis`                                                         |
| Tabela                  | Despesas                                                            | `/despesas`                                                                        | `financeiro/despesas`                                                           |
| Tabela                  | Parcelas a pagar                                                    | `/parcelas-a-pagar`                                                                | `financeiro/parcelas-a-pagar`                                                   |
| Tabela / linha do tempo | Log de atividades                                                   | `/atividades`                                                                      | `administracao/log-atividades`                                                  |
| Ficha (abas)            | Aluno (Visão geral, Cadastro, Pedagógico, Planejamento, Financeiro) | `/alunos/[id]?secao=`                                                              | `pedagogico/ficha-aluno`                                                        |
| Ficha (abas)            | Docente (visão geral, turmas, alunos, cadastro)                     | `/professores/[id]?secao=`                                                         | `pedagogico/ficha-docente`                                                      |
| Ficha (abas)            | Turma (visão geral, alunos, desempenho, aulas, planejamento)        | `/turmas/[id]?secao=`                                                              | `pedagogico/ficha-turma`                                                        |
| Ficha                   | Lead                                                                | `/interessados/[id]`                                                               | `comercial/lead-detalhe`                                                        |
| Ficha                   | Estágio (programação, provas)                                       | `/estagios/[id]`                                                                   | `pedagogico/estagio-detalhe`                                                    |
| Ficha                   | Aula                                                                | `/aulas/[id]`                                                                      | `pedagogico/aula-detalhe`                                                       |
| Ficha                   | Atendimento                                                         | `/atendimentos/[id]`                                                               | `pedagogico/atendimento-detalhe`                                                |
| Ficha                   | Ocorrência / intervenção (abrem a ficha do aluno com `registro=`)   | `/acompanhamento/ocorrencias/[id]`, `/acompanhamento/intervencoes/[id]`            | `pedagogico/acompanhamento-ocorrencia`, `pedagogico/acompanhamento-intervencao` |
| Agenda                  | Agenda dia/semana                                                   | `/aulas`, `/aulas?visao=semana`                                                    | `pedagogico/agenda-aulas`                                                       |
| Agenda                  | Calendário acadêmico                                                | `/aulas?visao=academico`                                                           | `pedagogico/calendario-academico`                                               |
| Agenda                  | Calendário workshop                                                 | `/aulas/calendario-workshop`                                                       | `pedagogico/calendario-workshop`                                                |
| Agenda / grade          | Formação de turmas (grade semanal) e revisão de vínculos            | `/turmas/formacao`                                                                 | `pedagogico/formacao-turmas`                                                    |
| Lista hierárquica       | Estágios por track                                                  | `/estagios`                                                                        | `pedagogico/estagios`                                                           |
| Formulário              | Avaliações (turmas) e lançar notas                                  | `/avaliacoes`, `/avaliacoes/lancar`                                                | `pedagogico/avaliacoes`                                                         |
| Formulário              | Ajustes (localização)                                               | `/ajustes`                                                                         | `administracao/ajustes`                                                         |
| Outro                   | Workshop de acompanhamento (tela vazia "Escolher aluno")            | `/workshop/acompanhamento`                                                         | `pedagogico/workshops`                                                          |
| Outro                   | Presença pública (QR)                                               | `/presenca`, `/presenca/previa`, `/presenca/previa/projecao`, `/presenca/projecao` | `publico/presenca`                                                              |
| Outro                   | Documentos públicos (aluno / professor)                             | `/documentos`, `/documentos/professor`                                             | `publico/documentos`                                                            |
| Outro                   | 403                                                                 | `/403` (também `/professor` como admin)                                            | `publico/403`, `publico/403-professor-como-admin`                               |
| Outro                   | 404 padrão do Next                                                  | rota inexistente                                                                   | `estados/06-rota-inexistente-404`                                               |

Rotas que só redirecionam (sem captura própria): `/atendimentos` e `/planejamento` -> `/aulas`; `/materiais`,
`/workshop/materiais` -> `/estagios`; `/acompanhamento` -> `/alunos` (ou ficha do aluno com `?aluno=`);
`/proximo-semestre`, `/organizacao` -> `/turmas/formacao`; `/configuracoes/presenca` -> `/ajustes`
(`administracao/ajustes-presenca`); `/perfil` sem `?perfil=` -> `/403` (é rota de troca de perfil, não tela).

## 2. Subcasos por módulo

Legenda: arquivo = capturado (pasta/arquivo sem `.png`); NC = não capturado (motivo + componente em `apps/web/src`).

### 2.1 Início

- Telas: `inicio/home/01-home`; escuro `02-home-escuro`; 390 px `03-aviso-celular-390` (modal "Administração no celular") e `04-home-390`.
- Paleta de comandos (Ctrl/Cmd+K): `inicio/estados/01-paleta-comandos`. Menu da conta: `02-menu-conta`.
- Pendência expandida (accordion, 11 grupos): `03-pendencia-parcelas-atraso`, `04-pendencia-alunos-sem-turma`.
- NC carregamento (skeletons): `features/admin-home/home-loading.tsx`, `home-summary-loading.tsx` (só aparecem por milissegundos).
- NC erro por bloco ("Tentar novamente"): `features/admin-home/home-parts.tsx`, `home-pending.tsx`, `home-pending-group.tsx` (exige forçar falha de API).
- NC vazios ("Nenhuma pendência neste período", "Nenhum aluno ativo"): `home-pending.tsx`, `home-audience.tsx`, `group-detail.tsx`; os dados da fixture sempre têm pendências.
- NC detalhe de cada um dos outros 9 grupos de pendência e página "ver todas" (`group-detail.tsx`): mesmo padrão de accordion, só 2 fotografados.

### 2.2 Pedagógico

- **Analytics** (`/pedagogico/analytics`): `pedagogico/analytics/01-analytics`, `02-demonstracao` (modo demo), `03-assunto` (seletor). NC vazios "Nenhum período acadêmico iniciado" etc.: `features/pedagogical-analytics/page.tsx`, `indicators.tsx`, `retention-panels.tsx`.
- **Alunos**: lista `01-lista`; filtros `02-filtro-situacao`, `03-filtro-pendencia`, `04-filtro-turma`, `05-mais-filtros`; wizard (1o passo) `06-novo-aluno`; vazio de busca `07-busca-sem-resultado`; escuro `08-lista-escuro`; 390 `09-lista-390`. NC passos seguintes do wizard (turma de entrada, pedagogia, financeiro, "Continuar cadastro"): exigem preencher dados; `features/students/new-student/*` (`intake-dialog-chrome.tsx`, `student-allocation-dialog.tsx`, `finance-step.tsx`, `pedagogy-step-fields.tsx`). NC vazio "Nenhum aluno cadastrado": `students-table.tsx` (precisa banco vazio). NC linha selecionada em lote (não há ação em lote visível). NC exportar Excel (gera download).
- **Ficha do aluno** (`pedagogico/ficha-aluno`): abas `01-visao-geral`, `02-cadastro`, `03-pedagogico`, `04-planejamento`, `05-financeiro`; escuro `28-visao-geral-escuro`; 390 `29-visao-geral-390`. Overlays: `06-foto`, `07-agenda`, `09-popover-frequencia`, `10-aulas-e-presencas` (histórico de frequência), `11-avaliacoes-e-notas`, `12-registrar-intervencao`, `13-registrar-ocorrencia`, `13-popover-health-score`, `14-adicionar-anotacao`, `15-editar-dados-aluno`, `16-editar-situacao-academica`, `17-editar-responsavel`, `18-adicionar-anexo`, `19-excluir-anexo-confirmacao`, `20-receber-parcela` (Registrar pagamento), `21-negociar-parcela`, `22-outras-acoes-financeiro`, `23-filtro-situacao-parcelas`, `24-comprovante-parcela` (em estado "Carregando pagamentos…" = carregamento do modal), `25-como-comparacao-funciona`, `26-ajustar-aulas`, `27-explorar-programacao`. Ficha de ocorrência/intervenção aberta: `pedagogico/acompanhamento-ocorrencia/01-ocorrencia`, `acompanhamento-intervencao/01-intervencao`.
  - NC: editar endereço, enviar nova versão de anexo / QR "Enviar pelo celular" (`features/student-documents/qr-dialog.tsx`, `upload-picker.tsx`), renegociação, rematrícula, estorno de pagamento, histórico financeiro, contrato e detalhes (`features/students/profile/contract-renegotiation-dialog.tsx`, `student-contract-renewal.tsx`, `payment-reversal-dialog.tsx`, `finance-history-dialog.tsx`, `finance-details-dialog.tsx`, `student-formation-dialog.tsx`); "Adicionar atividade" do planejamento (não achado como botão visível); atualizar health score (grava). Vazios: `student-contact.tsx`, `student-finance.tsx` ("O financeiro começa com o contrato"), `student-treatments.tsx`; o aluno fotografado sempre tem dados. Carregamento da ficha: capturado numa leva e perdido na recaptura (skeleton em `student-page.tsx`/`profile-shared.tsx`).
- **Docentes**: `pedagogico/docentes/01-lista`, `02-filtro-atuacao`, `03-filtro-acesso`, `04-pendencias-docente`, `05-busca-sem-resultado`. **Ficha**: `pedagogico/ficha-docente/01-visao-geral`, `02-turmas`, `03-alunos`, `04-cadastro`, `05-editar-cadastro`, `06-mais-acoes`, `07-popover-saude`, `08-detalhes-aprendizagem`, `09-detalhes-frequencia`. NC: atribuição, desligamento, reunião, ocorrências do docente (`features/teachers/assignment-dialog.tsx`, `departure-dialog.tsx`, `meeting-dialog.tsx`, `teacher-occurrences-dialog.tsx`) saem do menu "Mais ações"; só o menu foi fotografado.
- **Turmas**: `pedagogico/turmas/01-lista`, `02-nova-turma`, `03-filtro-modalidade`, `04-busca-sem-resultado`, `05-mais-filtros`. **Ficha**: abas `pedagogico/ficha-turma/01..05`, escuro `06-visao-geral-escuro`, 390 `07-visao-geral-390`, `10-acoes-da-turma`, `10-notas-do-aluno`, `11-acoes-do-aluno`. NC: editar capacidade, histórico da turma, encerrar turma, corrigir data efetiva, matrícula, aulas da turma (`features/classes/capacity-dialog.tsx`, `action-history.tsx`, `close-dialog.tsx`, `correction-dialog.tsx`, `membership-dialog.tsx`, `class-lessons-dialog.tsx`, `roster-actions.tsx`): os botões não foram achados pelo script (ficam num painel lateral) ou exigem ação do menu.
- **Formação de turmas**: `pedagogico/formacao-turmas/01-formacao` (grade semanal), `02-opcoes-formacao`, `03-revisar-vinculos` (tela cheia de revisão), `04-aba-desfeitas`, `05-aba-ppt`, `06-detalhe-turma`. NC aba "Em risco" (clique não achou o alvo), diálogos de ação de vínculo (`features/class-organization/action-dialogs.tsx`, `reset-formation-dialog.tsx`, `movement-dialog.tsx`, `find-student-dialog.tsx`, `placement-date-dialog.tsx`), vazios ("Nenhuma turma neste recorte" em `agenda.tsx`, "Nenhum vínculo neste período" em `review.tsx`).
- **Agenda**: `pedagogico/agenda-aulas/01-dia`, `02-semana`, `03-agendar-atendimento`, `04-aula-aberta` (Detalhes da aula), `05-filtro-experimental`. **Calendário acadêmico**: `01-calendario`, `02-configurar`, `03-novo-evento`, `04-dia-aberto`. **Calendário workshop**: `01-calendario-workshop`. NC: atendimento fora do período (`features/appointments/academic-exception-dialog.tsx`), vazio "Nenhum compromisso neste período" (`class-records/calendar-view.tsx`), carregamento `features/academic-calendar/loading.tsx`, `class-records/lesson-loading.tsx`.
- **Aula detalhe** `pedagogico/aula-detalhe/01-aula`; **atendimento** `pedagogico/atendimento-detalhe/01-atendimento`.
- **Estágios**: `pedagogico/estagios/01-lista`, `02-nova-track`, `03-reordenar`, `04-adicionar-estagio`, `05-acoes-track`, `06-acoes-estagio`. **Estágio**: `pedagogico/estagio-detalhe/01-estagio`, `02-aba-ppt`, `03-provas`, `04-nova-hora-aula`. NC: editor de hora-aula (`features/stage-catalog/hour-dialog.tsx`, `book-editor.tsx`), vazios de `program-map.tsx` ("Nenhuma unidade", "Nenhuma prova"); carregamento `features/stage-catalog/loading.tsx`.
- **Avaliações** `pedagogico/avaliacoes/01-avaliacoes`, `02-lancar`, `03-turma-aberta` (rota é do menu de docente; abre para admin). NC: concluir avaliação do estágio (`features/assessments/confirmation-dialog.tsx`), entrada de nota (`assessment-entry-dialog.tsx`).
- **Workshop** `pedagogico/workshops/01-acompanhamento`.
- Estados de erro "não encontrado" (ficha de aluno, turma, estágio, lead, aula com UUID inexistente): `estados/01..05`. Mostram "X não encontrado." + "Tentar novamente" (aluno ainda com toast).

### 2.3 Comercial e Pessoas

- Analytics `comercial/analytics/01-analytics`, `02-aba-fechamentos` (NC filtros de período/responsável).
- Colaboradores `comercial/colaboradores/01-lista`, `02-novo-colaborador`, `03-mais-filtros`, `04-ficha-colaborador` (diálogo "Editar cadastro"), `05-busca-sem-resultado`.
- Leads `comercial/leads/01-lista`, `02-novo-lead`, `03-busca-sem-resultado`. Ficha `comercial/lead-detalhe/01-ficha`, `02-mais-acoes`, `03-agendar-nivelamento`, `04-agendar-experimental`. NC: nivelamento/aplicação e correção de prova (`features/admissions/placement-assessment.tsx`, `placement-visit-details.tsx`), alocação em turma (`candidate-allocation.tsx`, `pending-allocation.tsx`), matrícula do lead (`admission-dialog.tsx`), filtros Interesse/Status (clique não repetido a tempo). Lista de leads abre com filtro "Status: Ativo" ligado por padrão.

### 2.4 Financeiro

- Analytics `financeiro/analytics/01-analytics`, `02-aba-caixa`. NC abas Mensalidades por turma e Cobrança, "Ver valores do gráfico" (`features/finance-analytics/*`; vazios "Sem valores", "Sem contratos no período" em `finance-analytics-page.tsx`, `contract-closings.tsx`); carregamento `app/(app)/financeiro/loading.tsx`.
- Contratos `financeiro/contratos/01-lista`, `02-novo-contrato`. NC rematrícula (`features/contracts/contract-renewal-dialog.tsx`), filtros.
- Recebíveis `financeiro/recebiveis/01-lista`, `02-registrar-pagamento`, `03-negociar-parcela`, `04-lista-escuro`, `05-lista-390`. NC: comprovantes, estorno (`features/installments/installment-proof-dialog.tsx`, `features/students/profile/payment-reversal-dialog.tsx`), filtros Situação/Origem/Vencimento/Mais filtros, vazio "Nenhum recebível cadastrado" (`installments-table.tsx`).
- Despesas `financeiro/despesas/01-lista`, `03-nova-despesa`, `03-lista-carregando` (skeleton da tabela = estado de carregamento). NC pagamento a fornecedor, histórico, estorno, recorrência (`features/expenses/supplier-payment-dialog.tsx`, `supplier-payment-history.tsx`, `supplier-payment-reversal.tsx`, `change-recurrence-dialog.tsx`).
- Parcelas a pagar `financeiro/parcelas-a-pagar/01-lista`. NC diálogo "Registrar pagamento" (`features/expenses/supplier-payment-dialog.tsx`; o botão não foi achado no tempo disponível).

### 2.5 Administração (menu "Sistema")

- Log `administracao/log-atividades/01-log`, `02-mais-filtros` (NC período/área, "Carregar anteriores").
- Ajustes `administracao/ajustes/01-localizacao`, `02-opcoes-avancadas` (mapa). A aba Financeiro só aparece para SYSTEM_ADMIN (`features/settings/settings-home.tsx`); como ADMIN `?secao=financeiro` mostra Localização. NC por exigir `sistema@lazuli.local`. Redirect de presença: `administracao/ajustes-presenca/01-presenca-redirect`.

### 2.6 Públicas e conta

- `publico/403/01-403`, `publico/403-professor-como-admin/01-403-area-professor`, `publico/presenca/01..04`, `publico/documentos/01-aluno`, `02-professor` (páginas simples, ~19 KB, conferidas: texto "Abra esta página pelo QR code do cadastro."), `estados/06-rota-inexistente-404` (404 padrão do Next em inglês, fundo preto, conferido).
- NC `/login` e `/cadastrar-senha`: a captura de tela dessas páginas derruba a ponte do browser do Orca (`desktop_browser_bridge_unavailable`) de forma reproduzível (4 tentativas), então não há PNG. Componentes: `app/login/login-card.tsx`, `login-form.tsx`, `app/cadastrar-senha`, `components/marquee/marquee-layout.tsx`. Texto lido via DOM: login tem "Esqueci minha senha", "Entrar", "Entrar por link no email", "Cadastrar senha"; link por e-mail tem "Receber link de acesso"; `/cadastrar-senha` sem token mostra "Solicite um novo link. Este link é inválido ou expirou."
- NC menu da conta `inicio/estados/02-menu-conta` já cobre "Sair da conta" e "Administração". NC erro global `app/global-error.tsx` (exige forçar erro).

### 2.7 Professor

- **Não capturado.** Entrar como docente exigiria sair do admin e fazer login por link mágico como outro usuário; o classificador de permissões do ambiente negou essa ação, então parei (o relogin do admin foi permitido). Rotas a capturar: `/professor`, `/professor/agenda`, `/professor/agenda/[id]/chamada`, `/professor/turmas`, `/professor/turmas/[id]`, `/professor/alunos`, `/professor/alunos/[id]`, `/professor/acompanhamento`, `/professor/atendimentos`, `/professor/experimentais`, `/professor/analytics`, `/professor/chamada/previa`, `/avaliacoes`, `/avaliacoes/lancar` (as duas últimas já capturadas como admin).
- Docente das fixtures: **`renata.cavalcanti@lazuli.local`** (id `5165ea80-6652-4202-9a32-55185918bfb3`); `camila.duarte@lazuli.local` do RETOMADA não existe neste banco.

## 3. Conferência visual

Abertos e conferidos (Read): ficha-docente/01; paleta-comandos; pendencia-parcelas-atraso; busca-sem-resultado (alunos); registrar-intervencao; receber-parcela; comprovante-parcela (carregando); agendar-experimental; turma-inexistente; aluno-inexistente; visao-geral-escuro (ficha aluno); aviso-celular-390; revisar-vinculos; recebiveis-390; 404; notas-do-aluno (turma); nova-despesa; despesas carregando; workshops/01; ficha-colaborador; dia-aberto (calendário); documentos/01-aluno. Total: 22.
**Não conferidos visualmente**: todas as demais (cerca de 135 PNGs), validadas só por `capture.jsonl` (rota, h1, sem skeleton, sem erro, tamanho). Em particular as capturas de 23:55 a 02:21 UTC, feitas enquanto o vigia de memória reiniciava o servidor, foram refeitas apenas quando tinham sinal ruim (h1 vazio, BOUNDARY, <20 KB, largura 1026); as sem sinal não foram reabertas.
As do dia 10 antes de 23:55 (ficha-aluno 01-05, ficha-turma, formação, agenda semana, home) vêm de duas sessões e do banco recriado; só amostras foram abertas.

## 4. Problemas de fluxo e bugs vistos (não corrigidos)

1. Ponte do browser do Orca cai ao fotografar `/login` e `/cadastrar-senha` (não é bug do app; provável tamanho/render da marquee ou campo de senha).
2. Rotas redirecionam sem aviso: `/planejamento`, `/atendimentos` -> `/aulas`; `/materiais`, `/workshop/materiais` -> `/estagios`; `/organizacao`, `/proximo-semestre` -> `/turmas/formacao`. O menu não aponta para nenhuma delas.
3. `/avaliacoes` e `/avaliacoes/lancar` estão no menu só do docente, mas abrem para admin (ficha da turma "E1-SEG/QUA-16:00").
4. Copy: "Aluno nao encontrado." sem acento (estado de erro da ficha do aluno), e o erro de ficha inexistente usa "Tentar novamente" que não faz sentido para 404 de registro.
5. 404 padrão do Next (inglês, preto) fora do visual do app; `global-error.tsx` usa `NextError` padrão.
6. `/workshop/acompanhamento`: texto solto "Escolher aluno" sem aparência de botão.
7. `?secao=financeiro` em `/ajustes` cai silenciosamente em Localização para ADMIN.
8. A lista de docentes (`/professores`) inclui os administradores do banco (Bruno, Damares, Iago, Jade, Josias, Najara).
9. Ficha do aluno e ficha do docente (aba alunos) demoram >30 s na primeira carga (32 skeletons ainda visíveis); carregamento de tabela e comprovantes mostram skeletons longos.
10. O RETOMADA original estava errado: docente `camila.duarte` inexistente, `/perfil` não é tela, ids de estágio/lead diferentes neste banco.
11. A lista de leads abre com filtro "Status: Ativo" (1) ativo por padrão.
