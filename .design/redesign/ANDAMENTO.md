# Andamento do redesign do admin (#339)

Quem retomar começa por aqui. Atualizado a cada fatia.

## Pilha

| Camada                                   | PR         | Estado                  |
| ---------------------------------------- | ---------- | ----------------------- |
| Fase 0 · Preparação                      | #341       | mesclado                |
| Fase 1 · Fundação                        | #346, #350 | mesclado                |
| Fase 2 · Módulos                         | #351–#357  | mesclados em 2026-12-12 |
| Correção: Buscar e relacionar ocorrência | #359       | mesclado, em produção   |
| Correção: anexo de documento do cadastro | #360       | mesclado, em produção   |
| Fase 3 · Fechamento                      | #361       | pronto para revisão     |

O #358 (Fase 2 em um PR só) foi fechado sem mesclar: a `main` ficou idêntica a ele.

## Agora

- **Fase:** 3, branch `redesign/fechamento`, PR #361.
- **Feito na Fase 3:** remoção de código, classes e tokens sem uso; títulos de página e de seção;
  anel de foco do shell; Storybook e `docs/frontend/README.md`. Evidências nos comentários do PR.
- **Decisão do dono em 2026-12-12:** sem adversário no app inteiro; o adversário da fatia de
  remoção foi encerrado antes do tempo, só com a parte estática.
- **Fica para depois, se o dono quiser:** normalizar o recuo das regras de foco dos CSS modules,
  a história `Label · Standalone` do Storybook (quebra ao renderizar), as telas de login, e as
  perguntas abertas no #339.

## Feito

- Ambiente conferido em 2026-12-10 (EC2, 2 vCPU): deps instaladas, Postgres/Mailpit/Hatchet de pé,
  fixtures carregadas (`lazuli_redesign_pedra`), `gh` autenticado, `gh stack` instalado.
- 0.3 · registro `docs/decisions/0028-adopt-the-pedra-visual-direction-and-self-hosted-webfonts.md` commitado.
- 0.1 · inventário concluído (commit 61233aa9): 158 telas, `RELATORIO.md`, galeria. Publicado no PR #341 (comentário de fatia + 10 de galeria, imagens na branch `screenshots/pr-341`). Problemas de fluxo → issue #344. Fora: área do professor (login de docente negado pelo controle de permissões) e `/login`/`/cadastrar-senha` (derrubam a ponte do Orca).
- 0.2 · protótipo A revisado (commit 4db083e8): construtor → adversário (16 defeitos) → correção → conferência (13 corrigidos, 2 parciais, 1 fora). Pendências viram critério de aceite das fatias 1.2 (casca) e 1.3 (primitivos); lista no comentário da fatia no PR #341.
- PR #341 fechado: bateria rodada (format, lint, typecheck, test, build ok; test:integration e test:transport falham por `Semester_no_overlap_excl`, sem mudança de código no ramo → issue #345). Perguntas no #339 (volume do dourado, score em duas cores, marca no trilho).
- 1.1 · tokens e fontes (commits 282d2374, 2299565f; PR #346): construtor → adversário (14) → correção → conferência (8 corrigidos, 2 parciais, resto adiado). Fontes locais via `next/font/local` em `apps/web/src/app/fonts/`. Área do professor preservada por `area-teacher-baseline.css`. Pendências no comentário da fatia (saídas × permanência no analytics, vizinhanças de cor, painel acadêmico circular, legenda do Início, folga do foco, abas cortadas, avatar em serifa, borda em cartão, copy "Turquesa", Storybook).
- 1.2 · casca (commits a4bf60b3, dad6b48d; PR #346): trilho rotulado ≥1280, recolhido 640–1279, hambúrguer <640; `PageFrame` em `apps/web/src/components/page-frame/`. Adversário 9 → conferência 8 corrigidos + 1 parcial intencional.
- 1.3a · primitivos básicos (commits 25e90f3d, 20b6744f; PR #346): botão, badge, segmentado, avatar, folga do foco, cartão utilitário sem fio. Adversário 7 → conferência 6 corrigidos + 1 adiado. Comentário postado.
- Correção de paridade (f747b808, b6430538, 518f573a, 8e7615ea; comentário no PR #346): navegação da `main` de volta (trilho que abre por cima, avatar no topo, rodapé da conta), `AdminRail` apagado; varredura de paridade da Fase 1 e correções; controle 13,5 px e micro 11 px como na `main`, entrelinhas com px idêntico.
- 1.3b · tabela e filtros (7c821e95; comentário no PR #346): só cor, fio e tom; adversário sem bloqueantes, diff de geometria vazio contra a `main` emulada.
- 1.3c · ficha, abas, flutuantes (0f74a3b1, 791108e8, 24e834c2; comentário no PR #346): sem defeito de paridade; hover/pressionado em superfície elevada; regressão do checkbox inválido corrigida.
- 1.4 · página `/design-system` + Storybook com fontes (5c9e04dc, 0ef4d75b; comentário no PR #346).
- Recalibração do dourado aprovada pelo dono: PR #350 (fora da pilha, base `main`).
- Pilha iniciada com `gh stack init --base main redesign-pedra`; PR #341 aberto como rascunho.

## Ambiente (diferenças em relação ao `RETOMADA.md`, que foi escrito num Mac)

- `pnpm dev` funciona nesta worktree: Caddy registra `http://redesign-pedra.lazuli.localhost`
  (Next na porta 3001). A porta 3000 é de outra worktree; não mexer.
- Login de admin: `/login` → "Entrar por link no email" → `dev@lazuli.local` → link no Mailpit
  (`http://localhost:8025`, compartilhado: filtrar por `redesign-pedra` na busca).
- **RAM:** o `next dev` (Turbopack) cresce a cada rota compilada e chegou a 11,7 GB de 15 GB em
  2026-12-10, derrubando a ponte do browser. Subir o dev server só por
  `.design/redesign/ferramentas/dev-supervisor.sh` (em background, `setsid`): reinicia só se a memória
  disponível cair abaixo de 2,5 GB, com 5 min entre reinícios. A primeira versão do vigia (por RSS)
  entrou em laço e reiniciou o servidor 334 vezes entre 23:55 e 02:21 UTC de 2026-12-11; capturas
  dessa janela com h1 vazio ou PNG pequeno foram mandadas refazer.
- **A EC2 desliga sozinha 4 h depois de cada boot** (desligamento limpo; boots de 2026-12-09 a 11
  duram 4h00m10s). Depois de cada boot: subir o vigia, conferir login na aba do Orca e retomar.
  O disco sobrevive; processos e agentes, não. O desligamento serve só para a máquina não ficar
  ligada à toa: o dono religa enquanto houver trabalho. Não é prazo de entrega; basta ter tudo
  commitado e enviado e o andamento atualizado antes dele.
- **Rota do proxy:** outra worktree, ao registrar ou tirar a rota dela (por exemplo num `pnpm test`), pode
  regravar o Caddy sem a nossa; o endereço da worktree passa a dar 404 com o servidor de pé na porta.
  O vigia repõe a rota a cada 30 s.
- O `next-server` sai do grupo de processos do `pnpm dev`. O vigia antigo o deixava vivo ao reiniciar, o novo falhava com a porta ocupada e o `development.mjs` desregistrava a rota do proxy (404 em tudo, 05:43 e 06:23 de 2026-12-11). Corrigido: o vigia mata o `next-server` desta worktree pelo `cwd`.
- Nunca usar `pkill -f` com padrão que case com a própria linha de comando do shell (mata o shell).
- **Vídeo:** gravação real (`record`) só existe em página hospedada no host SSH; com página
  hospedada no desktop do dono, `exec` é bloqueado. Ver "Pedidos do dono".
- Protótipo servido em `http://localhost:4173` (`python3 -m http.server 4173 --bind 127.0.0.1 --directory .design/redesign/workshop`); o browser do Orca alcança.
- Sem `sips`/PIL: conferir tamanho de PNG com `file <png>`.

## Falta

- **2026-12-11 ~17:10 Maceió (estado para retomar):**
  - **Início (#351, rascunho):** 2.1a e 2.1b feitas, com adversário e comentários de antes/depois postados (capturas em `screenshots/pr-351`, commit db0b9f17). Último commit de código: 91a434bc. **Falta o fechamento:** apagar `ItemDate`/`OpenAction` mortos de `home-parts.tsx`, bateria do AGENTS.md um comando por vez, CI verde, corpo do PR, `gh pr ready 351`, menção ao dono.
  - **Adianto dos outros módulos (sem browser, só `*.module.css`):** guardado em branches empilhadas sobre `redesign/inicio`, **sem PR**: `redesign/pedagogico` (12 arquivos + as notas `.design/redesign/fase2/*.md`), `redesign/comercial` (2 arquivos), `redesign/administracao` (1 arquivo). Só borda de cartão transparente e `--focus-gap`. Conferido por grafo de imports que nenhum dos 15 arquivos chega à área do professor. **Nada foi visto no browser**: cada módulo ainda precisa das fatias de verdade (construtor + adversário), listadas nas notas de `fase2/`.
  - **Área do professor:** as rotas são `apps/web/src/app/(app)/professor/*` e `features/teacher-workspace` (não existe `app/(teacher)`). `class-records`, `stage-planning` (menos `planning-band`), `assessments`, `appointments/student-carousel`, `student-desk`, `occurrence-*` são compartilhados com o professor: não mexer sem escopo `html:not([data-area="teacher"])`.
  - **Código morto provável** (não apagado; lista completa nas notas de `fase2/`): 7 em alunos, 7 em turmas/docentes, 5 em agenda/estágios, 3 em comercial/financeiro.
  - **Dev server:** um supervisor só (`ps -eo pid,args | awk '$2 ~ /bash/ && $3 ~ /dev-supervisor/'`).
  - **Perguntas acumuladas para o dono (também no #339):** (1) ponto dourado no trilho; (2) apagar o código morto dos outros módulos, como no Início?; (3) `action-history` e `class-lessons-dialog` estão no inventário como subcasos da ficha de turma mas ninguém os importa; (4) 404 padrão do Next (inglês, fundo preto) e `global-error` sem estilo: criar telas Pedra?; (5) 403 com título grande e grade em gradiente: compactar?
- **2026-12-11 ~15:30 Maceió: #341 e #346 MESCLADOS.** Fase 2 começou: `redesign/inicio` a partir de `origin/main` (dda4e8b6). Fatias: 2.1a (página/cartões/resumo/gráficos/estados/390) e 2.1b (pendências + dourado). Decisões provisórias no #339: 2.0 não abre a fase (visual primeiro); paridade vence diretriz 2; conteúdo/texto não muda sem perguntar; #350 segue independente. Capturas: `screenshots/pr-<n>` quando o PR do Início existir.

- **2026-12-11 ~15:30 Maceió: Fase 1 FECHADA.** #346 ready, CI verde em 0285d089, corpo atualizado, menção feita. #341 e #350 verdes. Próximo: Fase 2 começa pela 2.0 (empilhada sobre #346), prioridade 1º visual, 2º desacoplamento. Este commit de ANDAMENTO ficou local para não reabrir a CI do #346; enviar junto com o primeiro push da Fase 2.

- **Agora:** construtor da 1.5 corrigindo a conferência dos docs + regressão do professor (entrelinhas h3/body sem fixar na baseline; popups select/search-select/floating-toolbar com fio). Depois: commit, CI verde em #341/#346/#350 (avisar o dono), fechamento do #346 (corpo, ready, menção). Capturas da 1.4 `claro-00/01` no comentário são anteriores à correção de alinhamento: usar capturas novas no fechamento.

- 1.3 dividida: 1.3a (cartão, botão, badge, campo, foco, avatar), 1.3b (DataTable, barra de filtros), 1.3c (DetailHeader, RecordTabs, diálogo, popover, toast, pendências da 1.2).

- Fases 1, 2 e 3.

## Pedidos do dono

- 2026-12-11: **pode perguntar, mas sem parar o trabalho**: seguir outras frentes e acumular as dúvidas. Quando pedir, abrir vários subagentes em paralelo (sem browser compartilhado e sem checagens pesadas ao mesmo tempo, por causa da RAM).

- 2026-12-11: **prioridade da Fase 2: 1º melhoria visual, 2º desacoplamento** (o dono corrigiu a primeira leitura). O desacoplamento (fatia 2.0, primitivos e tokens de papel) continua no plano, mas não pode atrasar nem empobrecer a melhoria visual; na dúvida entre os dois, o visual vence.

- 2026-12-11: **Fase 2 começa pela fatia 2.0 · desacoplamento** (detalhe no #339): primitivo de superfície `Card`/`Surface` em `packages/ui` + lint contra `var(--card)`/`border` soltos em CSS de tela; tokens de papel para gráficos e categorias (sem colidir com status e dourado); legendas por significado, nunca nome de cor. Módulos depois só migram.

- 2026-12-11: **adversário: no máximo 15 minutos por rodada** (passada e conferência). Prazo no briefing = início + 15 min. Construtor segue com o prazo do briefing.

- 2026-12-11: **regressão de comportamento não pode acontecer.** Paridade com a `main` é o primeiro item de todo adversário (ver PLANO, ciclo de fatia). Antes de fechar a Fase 1: varredura de paridade da fase inteira, por adversário sem contexto.

- 2026-12-11: **trilho volta ao comportamento da `main`.** É estreito, só de ícones, e se abre **por cima** do conteúdo ao passar o mouse, receber foco ou abrir um menu, sem estreitar a página. O trilho rotulado fixo de 232 px a partir de 1280 px sai.
- 2026-12-11: **avatar onde estava na `main`.** Fica sempre no canto superior direito da barra, e o rodapé da conta volta ao trilho.
- 2026-12-11: **lint em tudo (Fases 0 e 1).** Sem cota de GitHub Actions: a bateria local é a única barreira.

- 2026-12-10: **fotos e vídeos dentro dos PRs.** Cada comentário de fatia traz as capturas
  embutidas (antes/depois, claro, escuro, 1366×768) e um vídeo curto da interação (abrir modais,
  abas, trocar tema). O browser do Orca por SSH não grava vídeo (`exec`/`record` bloqueados), então
  o vídeo é gravado de verdade quando a página for hospedada no host SSH (ajuste no Orca do dono); sequência de capturas só se for inevitável. Converte-se com `ffmpeg`: GIF embutido no comentário e MP4 com
  link, os dois na branch `screenshots/pr-<n>`. O PR #341 recebe a galeria do inventário assim que
  ele sair.

## Decisões provisórias

- Foco do segmentado passou a aparecer também na área do professor (antes era invisível por `outline-none`): única mudança visível no professor, por ser correção de acessibilidade. Registrar no comentário da 1.3a.

- Volume do dourado: manter `URGENCY_LIMITS` e a regra (pergunta no #339).
- Score em duas cores (nível da pendência × faixa de saúde): manter as duas regras (pergunta no #339).
- Marca no trilho: usar coruja e letreiro atuais como estão (pergunta no #339).

## Pendências que viram aceite nas próximas fatias

Da 1.2 → 1.3: gatilho da Agenda fechado com filho ativo ganha fundo e marcador; `Tooltip` no gatilho recolhido; papel duplicado no menu da conta. → Início: ponto dourado no trilho.

Da 1.1 → 1.3 (primitivos): folga do anel de foco na superfície real; foco das abas sem corte; avatar/eventos em Hanken; cartão sem borda. → módulos: saídas no analytics, vizinhanças de cor, painel acadêmico, legenda do Início, copy de legenda sem nome de cor.

Do protótipo:

1. Grupo aberto do trilho não pode fazer o trilho passar do viewport em 1366×768.
2. Acordeão de pendências: o painel aberto entra na área visível; `aria-controls` válido.
3. Popover: Shift+Tab no primeiro item devolve o foco ao gatilho.
4. Linha de pendência longa sob o nome trunca; tabela sem rolagem horizontal em 1366.
5. Indicador do segmentado sem `box-shadow` (usar fio/borda).
