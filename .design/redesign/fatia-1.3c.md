# Fatia 1.3c · Cabeçalho de ficha, abas, diálogo, popover e toast (progresso)

Quem retomar começa por aqui. Branch `redesign/fundacao`, sem commit. Próximo passo: adversário.
Só cor, fio, sombra e tom; nenhuma classe de tamanho, padding, posição, duração ou z-index mudou.
Toda mudança tem escape para o professor (`teacher:` ou `html:not([data-area="teacher"])`).

## Feito

- **DetailHeader:** título já vinha em Newsreader (`font-display`) e meta em Hanken pelos tokens da
  1.1; conferido no browser. A variante `card` (sem uso no app hoje) passou a `bg-card` com fio
  transparente e divisória transparente; o professor mantém `bg-accent` com fio.
- **Abas (`tabs.tsx`, `styles/components/tabs.css`):** a aba ganha `data-variant`. No admin, a aba
  sublinhada desenha o foco como anel interno de 2px (`inset 0 0 0 2px var(--ring)`), porque o
  `RecordTabsList` rola na horizontal e cortava o anel externo em cima e embaixo (pendência da 1.1).
  O indicador sublinhado já era preenchimento de 2px (sem sombra). O indicador segmentado trocou
  `shadow-sm` por fio de 1px `border-interactive` dentro da caixa; professor `border-0 shadow-sm`.
- **Diálogo, sheet, popover, tooltip:** fio da borda e da seta transparentes (mesma largura);
  continuam `bg-popover` + `shadow-lg` + raio 12px. Overlay já era o da Pedra. Professor mantém
  `border-border-strong` (diálogo, sheet) e `border-border` (popover, tooltip, setas).
- **Hover em superfície elevada (pendência da 1.3a):** token novo `--popover-hover` (claro =
  `--secondary-hover` #dde0ea, 1,32:1 sobre o popover; escuro #2a3570, 1,30:1, antes 1,12:1). Vale
  para hover e pressionado do fantasma e da secundária dentro de `.bg-popover`/⌘K, e para o hover do
  X do diálogo/sheet (antes `accent`, 1,13:1 no escuro).
- **Toast:** fio transparente em todos os tipos (antes cinza, e vermelho/âmbar a 40%); superfície
  elevada já existia. Aviso passou a triângulo (`TriangleAlert`), erro segue círculo: o tipo se lê
  pela forma, não só pela cor (âmbar × vermelho dão 1,01:1 no escuro). Sem dourado. Professor:
  círculo e fios tingidos como antes.
- **⌘K (`command-menu.css`):** fio transparente e `--lz-shadow-lg` no admin; resultado destacado em
  `--accent-active` (1,34 / 1,36 sobre o menu; antes 1,17 / 1,13). Professor: fio `border-strong`,
  sem sombra, destaque `accent`.

## Medições (scratchpad `f13c/`, `before-*.txt` × `after-*.txt`)

Ficha (Visão geral e Cadastro), diálogo "Novo aluno", popover "Situação" em `/recebiveis` e ⌘K, em
1440×900 e 1366×768: retângulos, rolagem interna, z-index, durações, foco inicial e retorno do foco
idênticos. Só mudaram a cor do fio (transparente) e a sombra do ⌘K.

## Professor (`dataset.area = "teacher"`, sem salvar)

Diálogo fio #9aa59e, popover #c9d1cb, ⌘K fio #9aa59e sem sombra e destaque `#dcebe3` (accent), foco
da aba 3px `#2f7a60` externo, X do diálogo com hover accent, toast com fio e tingimento de status.

## Correções após o adversário (sobre 0f74a3b1, sem commit)

1. **Hover de linha e opção em superfície elevada** (`surface.css`): dentro de `.bg-popover` e
   `.lz-command-menu`, fora do professor, `hover:bg-accent:hover` e
   `data-highlighted:bg-accent[data-highlighted]` resolvem para `--popover-hover`. Só a utilidade de
   hover é remapeada; `--accent` não foi redefinido, porque estados selecionados dentro de diálogo
   (passo atual do stepper, segmentado pressionado, avatar, turma escolhida) leem `bg-accent` e
   ficariam iguais ao hover. Controle marcado/selecionado/pressionado fica de fora. O destaque do
   ⌘K (`--accent-active` em `.lz-command-item`) e o chip ativo (`bg-background`) não mudam.
   Medido no popover "Situação" de `/recebiveis?status=vencidas` (hover real pelo Orca): linha em
   hover `#dde0ea` claro / `#2a3570` escuro (1,32 / 1,30; antes `accent` 1,17 / 1,13); "Vencida"
   marcada ao lado mantém o checkbox `#2740a8` / `#8fa4ff` (em hover `#1f3590` / `#a9b8ff`).
   Professor: linha em hover `#dcebe3` (accent), como antes.
   Ajuste após a conferência (791108e8): o `:not(...)` ganhou `[aria-invalid="true"]` e
   `[data-invalid]` (checkbox inválido em hover volta a `--destructive-muted`: medido `#fbe9e7` /
   `#3a1a1e` no popover "Situação" com `aria-invalid` posto no DOM); a regra de hover fica em
   `@media (hover: hover)`; `focus-visible:bg-accent` (ações de `student-finance.tsx`, linhas de
   `payment-method-field.tsx`) também resolve para `--popover-hover` (medido `#2a3570` no escuro).
   Nenhum outro elemento com `hover:bg-accent` tem hover de status próprio; `data-[selected]` já
   estava excluído.
2. **Pressionado em superfície elevada:** token `--popover-active` (claro `#cdd1de`, 1,52 sobre o
   popover e 1,16 sobre o hover; escuro `#364384`, 1,62 e 1,25). Secundária e fantasma em
   `.bg-popover`/⌘K: hover `--popover-hover`, pressionado `--popover-active`. Professor segue
   `accent`/`accent-active` (`#1e3a30`/`#264a3e` no escuro).
3. **Anel da aba sublinhada:** fica como está (anel interno de 2px, ~2px do rótulo). Já está colado
   à borda; afastar exigiria anel mais fino (abaixo de 2px) ou anel fora da caixa, e um
   pseudo-elemento que passe da aba aumenta a largura rolável do `RecordTabsList` (a última aba
   termina na borda do rolador), criando rolagem horizontal ao focar.

## Fica para módulos / fora

- Palavra de status visível no toast: não entrou, porque mudaria largura e altura do aviso.
- Pendências da 1.2 (gatilho da Agenda com filho ativo, Tooltip no gatilho recolhido, papel
  duplicado no menu da conta): não estavam no briefing desta fatia.
- Cartões de CSS module dentro da ficha ainda com fio (já listado na 1.3a).
- **Defeito anterior à redesign (não corrigido):** o gatilho "Buscar no sistema" não abre o ⌘K por
  Enter nem Espaço (medido) e, pelo código, nem por clique; só `Ctrl/⌘+K`. `PaletteTrigger`
  (`command-palette.tsx`) não repassa as props do `render` do `Dialog.Trigger`. Código idêntico à
  `main`.

## Decisões

- Anel interno só na aba sublinhada do admin: a segmentada tem trilha com folga e não é cortada.
- Ícone de aviso trocado por JSX com `teacher:hidden`/`hidden teacher:block` para não mexer no
  professor.
