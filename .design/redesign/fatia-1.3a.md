# Fatia 1.3a · Primitivos básicos — progresso

Quem retomar começa por aqui. Branch `redesign/fundacao`, sem commit. Próximo passo: adversário.

## Feito

- **Folga do foco:** `--focus-gap` em `effects.css` (`:root` = `--background`). `.bg-card`, `.bg-surface-sunken`,
  `.bg-popover` (diálogo, popover, sheet, select, tooltip) e `.lz-command-menu` redefinem a folga e redeclaram as
  duas sombras de foco (custom property resolve onde é declarada). Professor: regra extra em
  `area-teacher-baseline.css` mantém o anel único de 3px. `scripts/test-styles.mjs` atualizado.
- **Botão:** primária e destrutiva sem sombra; secundária em `bg-secondary` com fio transparente (mesma caixa),
  hover `secondary-hover`; fantasma com hover `secondary`; pressionar reduz para 0,98. Os valores que diferem do
  professor vêm de propriedades em `styles/components/control-variants.css`, declaradas no próprio
  `[data-slot=button]`; o professor recebe os valores antigos (sombra sm, fio `border-strong`, hovers `accent`,
  escala 1). Override do consumidor (`border-l-0`, `hover:text-destructive`, `shadow-none`) continua vencendo nos
  dois (tailwind-merge 3.6 reconhece `bg-(--x)`; conferido).
- **Badge:** sem fio (cor da borda por `--lz-badge-border`, transparente no admin), neutro em `secondary`.
  Professor: borda `currentcolor` 20% (= `border-*/20` antigo) e neutro `border`/`muted`.
- **Cartão:** `styles/components/surface.css` deixa transparente o fio de `.bg-card.border-border[class*=rounded-]`,
  exceto: `hover:border*`, `TableContainer`, tabela como filho direto, dentro de diálogo/popover, e professor.
- **Segmentado:** pressionado marcado por `border-interactive` (1px), sem `inset-ring`/box-shadow. Professor:
  variante `teacher:` (`border-0` + `inset-ring`), sem conflito com consumidores.
- **Avatar:** `font-body` (Hanken); professor `teacher:font-display`. Eventos da agenda não usam `font-display`.
- **Campos:** já tinham `border-input`, foco `shadow-focus` e erro `destructive`; só ganharam a folga certa.
- `tailwind-bridge.css` sem mudança. Variante Tailwind `teacher:` em `styles/globals.css` (só onde o consumidor não sobrescreve a mesma propriedade).
- Checagens: typecheck `@lazuli/ui` e `@lazuli/web`, `node scripts/test-styles.mjs`, `pnpm test:component-lines`,
  `pnpm -F @lazuli/ui test` (44/44), `git diff --check`.
- Browser (Orca): Início claro/escuro, diálogo "Novo aluno" pelo teclado com foco no campo (folga branca),
  ficha aba Cadastro, `/ajustes` claro/escuro, `/financeiro`. Professor por `dataset.area="teacher"` sem salvar:
  foco 3px `#2f7a60`, secundária com fio 1px `border-strong`, primária com sombra sm, badge com borda tingida,
  segmentado com `inset-ring` e borda 0. Ler `boxShadow` exige `transition: none` (aba em 2º plano não anima).

## Fica para módulos

- 39 CSS modules em `apps/web/src` pintam cartão com `var(--card)` + `1px solid var(--border)` (Início
  `home-summary`/`home-pending`, ficha `documents`, `/ajustes` `settings`, `/financeiro` `operations`, etc.).
  Cada módulo tira o fio e, com controle focável dentro, declara `--focus-gap: var(--card)` **e** repete as duas
  `--lz-shadow-focus*` (ou usa a classe `bg-card`). Sem isso a folga do foco fica no tom do fundo (visível em
  `/ajustes` escuro).
- Caixas `rounded-* border border-border` sem `bg-card` (opções de pagamento, listas em diálogo) mantêm fio.
- Nível de pendência (Crítico/Atenção com ícone) não existe como badge hoje; nenhuma API criada.

## Decisões

- Botão `sm` manteve `rounded-sm` (6px) e badge manteve 21px sem `gap`: mudar exigiria `teacher:` em propriedade
  que consumidores sobrescrevem (`rounded-r-none`, `gap-2`), o que quebraria o professor.
- Hover de campo (fio `foreground`) não entrou: conflita na ordem de variantes com `aria-invalid`.

## Correções após o adversário (sobre 25e90f3d, sem commit)

1. **Gatilho com `render={<Button/>}`:** `PopoverTrigger`/`TooltipTrigger`/`DialogTrigger` trocam o `data-slot`.
   `Button` agora carrega a classe estável `lz-button` (e `Badge`, `lz-badge`); `control-variants.css` usa as
   classes, inclusive no escopo do professor. `/recebiveis`: gatilho secundário "Situação" (`popover-trigger`) com
   fio transparente no admin e `#9aa59e` (`border-strong`) no professor; fantasma "Registrar pagamento: parcela 3"
   (`tooltip-trigger`) com `--lz-button-ghost-hover` resolvido (`#e8eaf0` admin, `#dcebe3` professor).
2. **Superfície elevada:** em `:is(.bg-popover, .lz-command-menu) .lz-button` (fora do professor) a secundária
   ganha fio `--input` (3,76:1 claro / 3,98:1 escuro) e o hover do fantasma sobe para `secondary-hover`; badge
   neutro sobe para `secondary-hover` (texto 4,66 claro / 5,81 escuro). Medido: "Cancelar" em "Nova despesa"
   escuro com fio `#7782b3` 1px; popover "Situação do aluno" escuro: "Todos" (pressionado) com fio `#7782b3`,
   demais sem fio e hover `#222c5e`.
3. **Cartão × controle:** `surface.css` não tira o fio de caixa cujo filho direto é controle
   (`button`, `a[href]`, `input`, `select`, `textarea`, `[role=button]`): é grupo de controle, não cartão.
   Seletor de ano de `/financeiro` voltou a ter fio. Escolhido por não depender de atributo por tela.
4. **Segmentado:** foco agora `focus-visible:shadow-focus` (anel duplo; no professor, anel de 3px; antes o
   professor não tinha foco visível por causa do `outline-none`). Medido em "Nova despesa" escuro: "Compra" com
   folga `#1b2450` 2px + anel `#8fa4ff` 4px.
5. `success` usa `shadow-(--lz-button-shadow)`; transição do botão voltou a `transition-colors`; segmentado
   transiciona `background-color, border-color, color, box-shadow` (inclui o `inset-ring` do professor).

Checagens: `test-styles`, typecheck `@lazuli/ui`, `test:component-lines`, `@lazuli/ui test` 44/44, `git diff --check`.
Fica: folga do foco em cartão de CSS module (módulos); o anel do segmentado usa a folga da superfície, não a trilha.
