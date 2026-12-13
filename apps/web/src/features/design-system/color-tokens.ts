import copyPt from "../../i18n/pt";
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
    title: copyPt.areas,
    note: copyPt.toneStepsBottomSurfaceHighShadowOnlyWhatFloats,
    roles: [
      { token: "background", use: copyPt.pageBackground },
      { token: "card", use: copyPt.surfaceCardTable },
      { token: "surface-sunken", use: copyPt.wellInsideTheCard },
      { token: "popover", use: copyPt.highPopoverDialogueMenu },
      { token: "popover-hover", use: copyPt.hoverOnHighSurface },
      { token: "field", use: copyPt.field },
      { token: "muted", use: copyPt.discreetNeutral },
      { token: "secondary", use: copyPt.secondaryButton },
      { token: "row-hover", use: copyPt.rowOnHover },
      { token: "row-selected", use: copyPt.selectedLine },
    ],
  },
  {
    id: "texto",
    title: copyPt.textAndYarn,
    note: copyPt.aWireInATableAndAField,
    roles: [
      { token: "foreground", use: copyPt.mainText },
      { token: MUTED_FOREGROUND, use: copyPt.supportText },
      { token: "border", use: copyPt.tableYarn },
      { token: "border-subtle", use: copyPt.linePartition },
      { token: "border-strong", use: copyPt.hardWire },
      { token: "input", use: copyPt.fieldOutline },
    ],
  },
  {
    id: "destaque",
    title: copyPt.highlight,
    note: copyPt.overseasLoadsActionAndSelectionOneActionBlue,
    roles: [
      { token: "primary", use: copyPt.mainAction },
      { token: "primary-hover", use: copyPt.primaryActionOnHover },
      { token: "primary-active", use: copyPt.mainActionPressed },
      { token: "primary-foreground", use: copyPt.textOnAction },
      { token: "accent", use: copyPt.smoothSelection },
      { token: "accent-foreground", use: copyPt.textOnSelection },
      { token: "interactive", use: copyPt.linkAndControlChecked },
      { token: "ring", use: copyPt.focusRing },
    ],
  },
  {
    id: "status",
    title: "Status",
    note: copyPt.amberTextOrSealWarningNeverGoldenOneAttention,
    roles: [
      { token: "success", use: copyPt.success },
      { token: "success-muted", use: copyPt.successFund },
      { token: "warning", use: copyPt.warning },
      { token: "warning-muted", use: copyPt.warningBackground },
      { token: "destructive", use: copyPt.destructiveErrorAndAction },
      { token: "destructive-muted", use: copyPt.errorBackground },
      { token: "info", use: copyPt.information },
      { token: "info-muted", use: copyPt.informationFund },
      { token: "over-capacity", use: copyPt.aboveCapacity },
      { token: "over-capacity-muted", use: copyPt.backgroundAboveCapacity },
    ],
  },
  {
    id: "atencao",
    title: copyPt.goldenAttention,
    note: copyPt.justCriticalDoOrWatchMarkButtonNeverDecoration,
    roles: [
      { token: "attention", use: copyPt.attentionMark },
      { token: "attention-foreground", use: copyPt.goldenTextReserved },
      { token: "attention-muted", use: copyPt.backgroundReserved },
      { token: "navigation-attention", use: copyPt.goldenDotOnTheRail },
    ],
  },
  {
    id: "navegacao",
    title: copyPt.navigation,
    note: copyPt.overseasTrailOnBothThemes,
    roles: [
      { token: "navigation", use: copyPt.track },
      { token: "navigation-hover", use: copyPt.itemOnHover },
      { token: "navigation-active", use: copyPt.activeItem },
      { token: "navigation-foreground", use: copyPt.activeItemText },
      { token: "navigation-muted", use: copyPt.itemText },
      { token: "navigation-group", use: copyPt.groupLabel },
      { token: "navigation-border", use: copyPt.groupSeparator },
      { token: "navigation-focus", use: copyPt.focusOnTheRail },
    ],
  },
  {
    id: "graficos",
    title: copyPt.charts,
    note: copyPt.seriesAwayGoldStatusColorsAlwaysDirectLabel,
    roles: [
      { token: "chart-1", use: copyPt.series1Overseas },
      { token: "chart-2", use: copyPt.series2BlueGreen },
      { token: "chart-3", use: copyPt.value3SeriesOrchid },
      { token: "chart-gold", use: copyPt.blueGreenSeriesHistoricalName },
      { token: "chart-grid", use: copyPt.grid },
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
    label: copyPt.backgroundText,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "foreground",
    background: "card",
    label: copyPt.textOnTheSurface,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: MUTED_FOREGROUND,
    background: "card",
    label: copyPt.surfaceSupport,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: MUTED_FOREGROUND,
    background: "popover",
    label: copyPt.supportInHigh,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "primary-foreground",
    background: "primary",
    label: copyPt.mainButton,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "accent-foreground",
    background: "accent",
    label: copyPt.selection,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "destructive-foreground",
    background: "destructive",
    label: copyPt.destructiveButton,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "success",
    background: "success-muted",
    label: copyPt.successfulStamp,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "warning",
    background: "warning-muted",
    label: copyPt.warningSeal,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "destructive",
    background: "destructive-muted",
    label: copyPt.errorStamp,
    minimum: TEXT_MINIMUM,
  },
  {
    foreground: "navigation-muted",
    background: "navigation",
    label: copyPt.trackItem,
    minimum: TEXT_MINIMUM,
  },
  { foreground: "input", background: "field", label: copyPt.fieldBorder, minimum: MARK_MINIMUM },
  { foreground: "ring", background: "card", label: copyPt.focusRing, minimum: MARK_MINIMUM },
  {
    foreground: "attention",
    background: "card",
    label: copyPt.attentionMark,
    minimum: MARK_MINIMUM,
  },
];
