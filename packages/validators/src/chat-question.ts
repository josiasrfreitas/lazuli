import { z } from "zod";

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

export const MAX_QUESTION_LENGTH = 1000;

// Native maxLength counts raw UTF-16 units before NFC and invisible-character removal.
export const chatQuestionSchema = z
  .string()
  .transform(normalizeChatQuestion)
  .pipe(z.string().min(1).max(MAX_QUESTION_LENGTH));
