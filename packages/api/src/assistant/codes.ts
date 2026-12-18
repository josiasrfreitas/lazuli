/*
 * Why the assistant turned something down, in fixed words that a log may keep. The message that goes
 * to the model names columns, people and values, so it never reaches a log: only its code does.
 */
export const readCodes = [
  "read_refused",
  "read_unknown_list",
  "read_no_access",
  "read_too_many_rows",
  "read_invalid_period",
  "read_unknown_filter",
  "read_unknown_value",
  "read_invalid_reference",
  "read_wrong_role",
  "read_invalid_name_search",
  "read_ambiguous_person",
  "read_person_not_found",
  "read_ambiguous_stage",
  "read_result_unavailable",
] as const;
export const calculationCodes = [
  "calc_refused",
  "calc_engine",
  "calc_unused_field",
  "calc_unknown_result",
  "calc_cut_result",
  "calc_unused_result",
  "calc_too_large",
  "calc_busy",
  "calc_unavailable",
  "calc_out_of_scope",
  "calc_partial_input",
  "calc_ambiguous_column",
  "calc_join_repeats_rows",
  "calc_join_lost_rows",
  "calc_join_unproven",
  "calc_mixed_units",
  "calc_repeated_name",
  "calc_group",
  "calc_date",
  "calc_steps_invalid",
  "calc_steps_unknown_operation",
  "calc_sql_invalid",
  "calc_sql_unknown_column",
  "calc_sql_unknown_table",
  "calc_sql_unknown_function",
  "calc_sql_denied",
  "calc_sql_columns",
  "calc_sql_limit",
  "calc_sql_timeout",
  "calc_sql_load",
  "calc_sql_partial",
] as const;
export const pieceCodes = [
  "piece_format",
  "piece_unknown_result",
  "piece_title",
  "piece_columns",
  "piece_unknown_column",
  "chart_empty",
  "chart_extra",
  "chart_not_numeric",
  "chart_mixed_units",
  "chart_no_value",
  "chart_needs_time",
  "chart_repeated_time",
  "chart_slices",
  "chart_series",
  "chart_many_series",
  "chart_combo",
  "chart_heatmap",
  "chart_shares",
  "piece_partial_result",
  "piece_not_additive",
  "piece_style",
  "piece_numbers",
  "piece_mixed_units",
] as const;
export type ReadCode = (typeof readCodes)[number];
export type CalculationCode = (typeof calculationCodes)[number];
export type PieceCode = (typeof pieceCodes)[number];
export type ToolCode = ReadCode | CalculationCode;

/** An error of a calculation, with the code that tells it apart. */
export class CalculationError extends Error {
  constructor(
    readonly code: CalculationCode,
    message: string,
  ) {
    super(message);
  }
}
