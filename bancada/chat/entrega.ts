// No raw labels in a diagnostic, even if the model invented an identifier.
const marker =
  /(?<![\p{L}\d])(?:[A-Z]+(?:\\?_[A-Z]+)*\\?_\d+(?:_[A-F0-9]{6,})?|r\d+)(?![\p{L}\d])/giu;
const internal =
  /^(?:R\d+$|(?:BUSCA|GRUPO|PESSOA|REF|TURMA|SEMESTRE|AULA|PARCELA|CONTRATO|LIVRO|USUARIO|ALUNO|RESPONSAVEL|PAGADOR|PROFESSOR|COLABORADOR|INTERESSADO|CONTATO|FORNECEDOR|EMAIL|TELEFONE|DOCUMENTO)_)/;
const normalize = (word: string) => word.replaceAll("\\", "").toUpperCase();

export class MissingReference extends Error {
  shape(ids: ReadonlyMap<string, string>) {
    if (!this.reference) return "private-label";
    const key = normalize(this.reference);
    if (/^R\d+$/.test(key)) return "result-id";
    if (ids.has(key)) return "unlabelled-id";
    return internal.test(key) ? "unknown-reference" : "word-number";
  }

  constructor(readonly reference?: string) {
    super("Referência não traduzida na resposta.");
  }
}

export function deliver(
  text: string,
  lookup: (ref: string) => string | undefined,
  codes?: ReadonlySet<string>,
) {
  const schoolCode = (key: string) => !internal.test(key) && codes?.has(key);
  const rendered = text.replace(marker, (word) => {
    const key = normalize(word);
    const label = lookup(key);
    if (label !== undefined) return label;
    if (schoolCode(key)) return word.replaceAll("\\", "");
    throw new MissingReference(word);
  });
  // A marker inside a private label must never be returned to the model.
  for (const [word] of rendered.matchAll(marker)) {
    if (!schoolCode(normalize(word))) throw new MissingReference();
  }
  return rendered;
}

// A second draft may reuse references already supplied, never guess a new identity.
export function checkRewrite(text: string, context: string) {
  const keys = (s: string) =>
    [...s.matchAll(marker)].map(([word]) => normalize(word).replace(/^BUSCA_(?=[A-Z]+_\d+$)/, ""));
  const available = new Set(keys(context));
  for (const key of keys(text)) {
    if (internal.test(key) && !available.has(key)) throw new MissingReference();
  }
}
