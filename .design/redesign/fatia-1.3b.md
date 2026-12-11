# Fatia 1.3b · DataTable e barra de filtros — progresso

Quem retomar começa por aqui. Branch `redesign/fundacao`, sem commit. Próximo passo: adversário.
Só cor, fio e tom; nenhuma classe de tamanho, padding, largura ou posição mudou.

## Feito

- **Moldura** (`surface.css`): a regra de cartão deixou de excluir `TableContainer` e caixa com tabela
  direta. O fio da moldura fica transparente (mesma largura); continua dentro de diálogo/popover e no
  professor. O fio vive na tabela: regra do cabeçalho e separadores de linha.
- **Cabeçalho:** a borda inferior da linha do `thead` (colapsada + sticky) era pintada pela metade no
  Chromium (sumia sob algumas colunas). No admin ela fica transparente (mesma largura) e a regra é uma
  sombra interna de 1px no `thead` em `--table-heading-border`. Sombra na `th` gerava costuras verticais.
- **Linhas** (`table.tsx` + `surface.css`): hover `--row-hover`, seleção `--row-selected` com marcador
  ultramar de 3px (faixa de `background-image` na 1ª célula; sombra interna vazava pela borda colapsada)
  no lugar do contorno de 1px. As classes leem `--lz-row-*`; consumidor ainda sobrescreve
  (`hover:bg-transparent` do cabeçalho de alunos). Professor: `--muted`, `muted/60`, `--accent`,
  contorno `--interactive` — os mesmos valores das classes da `main`.
- **Filtros** (`control-variants.css`, `table-filters.tsx`, `table-filter-controls.tsx`): gatilho com
  filtro ativo, "Mais filtros" com ativos e chip "Filtros ativos" em `--accent`/`--accent-foreground`
  (9,12 claro / 8,67 escuro; hover 8,49 / 7,84). Limpar: `--accent`, tinta muted (5,26 / 5,80; hover
  4,90 / 5,25), hover destrutivo mantido (5,21 / 4,99), divisória por sombra interna fora do foco.
  Marcados por `data-filter-active` / `data-filter-clear`. Professor: secundário de antes.
- **Esqueleto:** separador `border-subtle` (igual às linhas); professor `border`.
- **Estado vazio:** círculo do ícone sem fio (`border-transparent`), tom `muted` (= `surface-sunken`
  no admin); professor mantém `brand-rule`.
- Paginação e seletor por página: já coerentes (fio superior da tabela, fantasmas, campo); sem mudança.
- Medições antes/depois em `/alunos`, `/recebiveis?status=vencidas`, `/interessados`, `/despesas`
  (1440×900 e 1366×768): todas idênticas (altura de linha/cabeçalho, linhas visíveis, scroll do
  viewport, colunas, controles, paginação). Script: scratchpad `f13b/measure.js`.
- Professor por `dataset.area="teacher"` sem salvar: moldura `#c9d1cb`, `thead` sem sombra, borda do
  `tr` `#c9d1cb`, hover `--muted`, ação `muted 60%`, seleção `--accent` + contorno `--interactive`,
  filtro ativo secundário com fio `border-strong`, limpar sem sombra, ícone vazio com `brand-rule`.
- Checagens: typecheck `@lazuli/ui` e `@lazuli/web`, `test-styles`, `test-component-contracts`,
  `test:component-lines`, `@lazuli/ui test` 44/44, `git diff --check`.

## Fica para módulos

- `/recebiveis` agrupado: cartões por pagador com faixa cinza (`PayerGroupsBody`, `installments-table.tsx`).
- Cabeçalho da `DataTablePage` segue `bg-toolbar` (branco no claro, transparente no escuro): decidir por tela.
- Estado vazio próprio de alunos ("Nenhum aluno encontrado", sem "Limpar busca" do protótipo).
- Veio dourado de pendência na linha (protótipo): módulos, com a regra de `pending-urgency.ts`.
- Linha selecionada não tem consumidor hoje no app (só `TableRow selected` no Storybook/testes).

## Decisões

- Contagem do filtro ativo fica no texto ("· 2"): a pílula do protótipo mudaria a largura do gatilho.
- Campo-alternância promovido (`InlineField` toggle, caixa com fio) não tem uso no app; não mudou.
- `ActiveChip` dentro do popover mantém fio (superfície elevada, mesma regra da 1.3a).
- Costuras verticais tênues no cabeçalho com sombra por `th` foram evitadas pondo a sombra no `thead`.
