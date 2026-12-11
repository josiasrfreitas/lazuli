/** Color roles shown on the design-system page. Values come from the CSS tokens at runtime. */

/** WCAG 2.x minimums: 4.5:1 for text, 3:1 for marks and outlines. */
export const TEXT_MINIMUM = 4.5;
export const MARK_MINIMUM = 3;
const MUTED_FOREGROUND = "muted-foreground";

export type ColorRole = { token: string; use: string };
export type ColorGroup = { id: string; title: string; note: string; roles: readonly ColorRole[] };

export const COLOR_GROUPS: readonly ColorGroup[] = [
  {
    id: "superficies",
    title: "Superfícies",
    note: "Degraus de tom: fundo, superfície, elevado. Sombra só no que flutua.",
    roles: [
      { token: "background", use: "Fundo da página" },
      { token: "card", use: "Superfície (cartão, tabela)" },
      { token: "surface-sunken", use: "Poço dentro do cartão" },
      { token: "popover", use: "Elevado (popover, diálogo, menu)" },
      { token: "popover-hover", use: "Hover em superfície elevada" },
      { token: "field", use: "Campo" },
      { token: "muted", use: "Neutro discreto" },
      { token: "secondary", use: "Botão secundário" },
      { token: "row-hover", use: "Linha em hover" },
      { token: "row-selected", use: "Linha selecionada" },
    ],
  },
  {
    id: "texto",
    title: "Texto e fios",
    note: "Fio só em tabela e campo.",
    roles: [
      { token: "foreground", use: "Texto principal" },
      { token: MUTED_FOREGROUND, use: "Texto de apoio" },
      { token: "border", use: "Fio de tabela" },
      { token: "border-subtle", use: "Divisória de linha" },
      { token: "border-strong", use: "Fio forte" },
      { token: "input", use: "Contorno de campo" },
    ],
  },
  {
    id: "destaque",
    title: "Destaque",
    note: "Ultramar carrega ação e seleção: um só azul de ação.",
    roles: [
      { token: "primary", use: "Ação principal" },
      { token: "primary-hover", use: "Ação principal em hover" },
      { token: "primary-active", use: "Ação principal pressionada" },
      { token: "primary-foreground", use: "Texto sobre a ação" },
      { token: "accent", use: "Seleção suave" },
      { token: "accent-foreground", use: "Texto sobre a seleção" },
      { token: "interactive", use: "Link e controle marcado" },
      { token: "ring", use: "Anel de foco" },
    ],
  },
  {
    id: "status",
    title: "Status",
    note: "Âmbar é aviso em texto ou selo; nunca o dourado de atenção.",
    roles: [
      { token: "success", use: "Sucesso" },
      { token: "success-muted", use: "Fundo de sucesso" },
      { token: "warning", use: "Aviso" },
      { token: "warning-muted", use: "Fundo de aviso" },
      { token: "destructive", use: "Erro e ação destrutiva" },
      { token: "destructive-muted", use: "Fundo de erro" },
      { token: "info", use: "Informação" },
      { token: "info-muted", use: "Fundo de informação" },
      { token: "over-capacity", use: "Acima da capacidade" },
      { token: "over-capacity-muted", use: "Fundo acima da capacidade" },
    ],
  },
  {
    id: "atencao",
    title: "Dourado de atenção",
    note: "Só marca de pendência crítica ou de atenção. Nunca botão, nunca decoração.",
    roles: [
      { token: "attention", use: "Marca de atenção" },
      { token: "attention-foreground", use: "Texto dourado (reservado)" },
      { token: "attention-muted", use: "Fundo de atenção (reservado)" },
      { token: "navigation-attention", use: "Ponto dourado no trilho" },
    ],
  },
  {
    id: "navegacao",
    title: "Navegação",
    note: "Trilho ultramar nos dois temas.",
    roles: [
      { token: "navigation", use: "Trilho" },
      { token: "navigation-hover", use: "Item em hover" },
      { token: "navigation-active", use: "Item ativo" },
      { token: "navigation-foreground", use: "Texto do item ativo" },
      { token: "navigation-muted", use: "Texto do item" },
      { token: "navigation-group", use: "Rótulo de grupo" },
      { token: "navigation-border", use: "Separador de grupo" },
      { token: "navigation-focus", use: "Foco no trilho" },
    ],
  },
  {
    id: "graficos",
    title: "Gráficos",
    note: "Séries longe do dourado e das cores de status; sempre com rótulo direto.",
    roles: [
      { token: "chart-1", use: "Série 1 · ultramar" },
      { token: "chart-2", use: "Série 2 · verde-azulado" },
      { token: "chart-3", use: "Série 3 · orquídea" },
      { token: "chart-gold", use: "Série verde-azulada (nome histórico)" },
      { token: "chart-grid", use: "Grade" },
    ],
  },
];

export type ContrastPair = {
  foreground: string;
  background: string;
  label: string;
  minimum: typeof TEXT_MINIMUM | typeof MARK_MINIMUM;
};

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    foreground: "foreground",
    background: "background",
    label: "Texto no fundo",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "foreground",
    background: "card",
    label: "Texto na superfície",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: MUTED_FOREGROUND,
    background: "card",
    label: "Apoio na superfície",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: MUTED_FOREGROUND,
    background: "popover",
    label: "Apoio no elevado",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "primary-foreground",
    background: "primary",
    label: "Botão principal",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "accent-foreground",
    background: "accent",
    label: "Seleção",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "destructive-foreground",
    background: "destructive",
    label: "Botão destrutivo",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "success",
    background: "success-muted",
    label: "Selo de sucesso",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "warning",
    background: "warning-muted",
    label: "Selo de aviso",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "destructive",
    background: "destructive-muted",
    label: "Selo de erro",
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "navigation-muted",
    background: "navigation",
    label: "Item do trilho",
    minimum: TEXT_MINIMUM,
  },
  { foreground: "input", background: "field", label: "Contorno do campo", minimum: MARK_MINIMUM },
  { foreground: "ring", background: "card", label: "Anel de foco", minimum: MARK_MINIMUM },
  { foreground: "attention", background: "card", label: "Marca de atenção", minimum: MARK_MINIMUM },
];
