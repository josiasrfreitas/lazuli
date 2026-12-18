export type Span = { start: number; end: number };

export const digitWord =
  "zero|uma?|dois|duas|tr[eê]s|quatro|cinco|seis|meia|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa";

/** Where each match is; a pattern with a group points at what the group holds, not at its clue. */
export function spansOf(text: string, shape: RegExp): Span[] {
  return Array.from(text.matchAll(shape), (match) => {
    const value = match[1] ?? match[0];
    const start = match.index + match[0].lastIndexOf(value);
    return { start, end: start + value.length };
  });
}
