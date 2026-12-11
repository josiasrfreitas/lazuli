# Fatia 1.4 · Página do design system e Storybook (progresso)

Quem retomar começa por aqui. Branch `redesign/fundacao`, sem commit. Próximo passo: adversário.
Só acrescenta: uma rota fora da navegação e ajustes no Storybook. Nenhum componente de
`packages/ui` nem tela existente mudou; a área do professor não muda.

## Página `/design-system`

- **Rota:** `apps/web/src/app/(app)/design-system/page.tsx`, dentro do grupo autenticado,
  `requireRole(["ADMIN", "SYSTEM_ADMIN"])` (professor cai em `/403`; quem tem os dois papéis ativa
  o admin, como nas outras rotas). Metadata `title: "Design system"` (aba "Design system | Lazuli").
  Fora de `nav-items.ts`, do catálogo do ⌘K e do breadcrumb (`navBreadcrumbFor` devolve `null`).
- **Código:** `apps/web/src/features/design-system/` (maior arquivo 271 linhas). `PageFrame` com
  um h1; seis seções h2 com índice de âncoras; grupos h3 em superfície `bg-card`.
- **Valores lidos, não copiados:** `computed-style.ts` aponta uma propriedade privada (`--ds-*`)
  para o token e lê o valor computado; relê quando o tema muda (MutationObserver em `<html>`).
  Claro e escuro lado a lado por escopo `.light`/`.dark` só na amostra. Contraste WCAG calculado
  no navegador (`color-math.ts`).
- **Seções:** Cores (superfícies, texto e fios, destaque, status, dourado de atenção, navegação,
  gráficos + 14 pares de contraste com mínimo 4,5 ou 3); Tipografia, forma e foco (h1…micro com
  família e tamanho/entrelinha/peso computados, raios, sombras pelo token, espaçamento, alturas de
  controle, anel de foco sobre fundo, cartão e elevado); Botões (11 variantes × normal/foco/
  desabilitado, tamanhos, ícone, inline, carregando), selos e avatar; Campos (input, textarea,
  select, checkbox, switch, segmentado, busca com seleção × normal/foco/inválido/desabilitado);
  Tabelas (filtros com Situação ativa e chip "Filtros ativos", tabela com hover, seleção e
  paginação, vazio, esqueleto, paginação avulsa); Abas (sublinhada e segmentada, com aba
  desabilitada), DetailHeader (plain e card), diálogo (só "Fechar"), popover, dica aberta por
  botão e três toasts locais.
- **Estados forçados:** foco e hover vêm de `design-system.module.css`, que repete a regra do
  componente (borda `--ring` + `--lz-shadow-focus`; `--lz-row-hover`). Está escrito na página; o
  foco real continua por Tab.
- **Inventário:** link para o PR #341 (`github.com/josiasrfreitas/lazuli/pull/341`), cuja galeria
  de capturas anteriores ao redesign está nos comentários; nota curta diz isso.

## Correções após o adversário (sem commit)

1. Texto: "os exemplos desta página usam dados fictícios e não gravam nada" (a casca compartilhada
   ainda chama `get-session` e `assessmentFiles.recent`).
2. Link do inventário: da visão `blob` do `index.html` (mostrava código) para o PR #341.
3. "Mostrar dica": sem `aria-pressed`; fica só a troca de rótulo.

## Storybook

- **Fontes:** `.storybook/globals.css` declara `@font-face` de Hanken Grotesk e Newsreader com os
  mesmos woff2 de `apps/web/src/app/fonts/` (sem CDN) e define `--font-hanken-grotesk` e
  `--font-newsreader` em `:root`, que `tokens/typography.css` lê.
- **Tema:** o `preview.tsx` já importava `globals.css` (que importa `@lazuli/ui/styles.css`) e já
  tinha alternador claro/escuro na barra (classe em `<html>` e no invólucro). Sem mudança.
- **Histórias:** botão, badge, segmentado, tabela, filtros, abas, diálogo e popover conferidas;
  faltava toast: `src/components/toast.stories.tsx` novo (sucesso, em andamento, aviso, erro).

## Browser (1440×900, Orca)

Claro e escuro: página inteira em partes; diálogo e popover abertos por Enter, foco vai para o X
do diálogo e para "Fechar" do popover, Esc fecha e devolve o foco ao gatilho; dica abre pelo
botão; toast aparece. Console sem erro nem aviso. Capturas no scratchpad `f14/`.

## Achados (não corrigidos: `packages/ui` fora do escopo)

- `DetailHeader` sempre renderiza `h1`, sem prop de nível. Na página o exemplo fica `inert` e
  `aria-hidden` para manter um só h1 na árvore de acessibilidade (no DOM há 3).
- `Switch` não tem estado inválido: `aria-invalid` não muda o desenho.
- `--focus-gap` só muda em `.bg-card` e `.bg-popover`; um controle sobre `bg-background` dentro de
  um cartão herda o vão do cartão. Na página o anel "Fundo" fica fora do cartão por isso.
- Botão secundário desabilitado no escuro quase some (opacidade 45% sobre `--secondary` no cartão).

## Checagens

Typecheck `@lazuli/web` e `@lazuli/storybook`, `pnpm test:component-lines`,
`node scripts/test-styles.mjs`, `storybook build` (27 s, os quatro woff2 saem em `static/media`;
saída no scratchpad). Storybook dev em 127.0.0.1:6106 conferido e parado. Oxlint só nos arquivos novos: 0 erro (avisos restantes são o falso
positivo `text-caption`/`text-micro` "não é cor" e `Label sr-only`, que o app já usa).
