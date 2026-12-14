/** Normalize both the browser's stored turn and the authoritative server input. */
export function normalizeChatQuestion(raw: string): string {
  return raw
    .replaceAll(/\r\n?/gu, "\n")
    .replaceAll("\t", " ")
    .replaceAll(/(?!\n)[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .replaceAll(/ +/gu, " ")
    .replaceAll(/ ?\n ?/gu, "\n")
    .replaceAll(/\n{3,}/gu, "\n\n")
    .trim()
    .normalize("NFC");
}
