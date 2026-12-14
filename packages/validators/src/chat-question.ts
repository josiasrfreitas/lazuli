/** Normalize both the browser's stored turn and the authoritative server input. */
export function normalizeChatQuestion(raw: string): string {
  return raw
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .replaceAll(/ +/gu, " ")
    .trim()
    .normalize("NFC");
}
