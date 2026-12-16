// No raw labels in a diagnostic, even if the model invented an identifier.
const marker =
  /(?<![\p{L}\d])(?:[A-Z]+(?:\\?_[A-Z]+)*\\?_\d+(?:_[A-F0-9]{6,})?|r\d+)(?![\p{L}\d])/giu;
export function deliver(text: string, lookup: (ref: string) => string | undefined) {
  function invalid(): never {
    throw new Error("Referência não traduzida na resposta.");
  }
  const rendered = text.replace(marker, (word) => {
    const key = word.replaceAll("\\", "").toUpperCase();
    return lookup(key) ?? invalid();
  });
  if (rendered.match(marker)) invalid();
  return rendered;
}
