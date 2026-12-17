const MAX_NOTE_LENGTH = 20_000;

export function noteBodyError(body: string): string | null {
  if (!body.trim()) return "Escreva o texto da nota.";
  if (body.length > MAX_NOTE_LENGTH) return "A nota pode ter até 20.000 caracteres.";
  if (body.includes("\0")) return "Remova o caractere nulo da nota.";
  return null;
}

export function validNoteBody(body: string): boolean {
  return noteBodyError(body) === null;
}
