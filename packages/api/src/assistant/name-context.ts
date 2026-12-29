import { components } from "./name-parts.js";
import { aliasPattern, normalize } from "./sources/contract.js";

/** "O irmão dela, o Bruno": the name that follows is a sibling of somebody already in the talk. */
export function siblingAhead(before: string): boolean {
  return /\birm(?:a|ao|as|aos)(?:\s+(?:del[ae]s?|d[ao]s?))?,?(?:\s+[ao])?\s*$/u.test(before);
}

/** "Na TC1 da Beatriz": a class code followed by a name says who teaches that class. */
export function classCodeOwner(before: string): boolean {
  return /\b[a-z]{1,3}\d{1,2} d[ao]\s*$/u.test(before);
}

/** The literal opens the full name: "Ana Beatriz" for Ana Beatriz Martins, never "Martins". */
export function opensName(literal: string, name: string): boolean {
  const typed = components(literal);
  const full = components(name);
  return typed.length > 0 && typed.every((part, index) => part === full[index]);
}

// Surnames common enough to be read as one in lower case. None is an everyday word of the questions.
const commonSurnames = new Set(
  (
    "almeida alves andrade araujo azevedo barbosa batista cardoso carvalho castro cavalcante " +
    "cavalcanti correa correia fernandes ferreira freitas gomes goncalves lima lopes martins " +
    "medeiros melo mendes monteiro moreira moura nascimento nogueira nunes oliveira pereira " +
    "ramos ribeiro rodrigues santana santos silva siqueira soares sousa souza tavares teixeira vieira"
  ).split(" "),
);
const notSurname =
  /^(?:segunda|terca|quarta|quinta|sexta|sabado|domingo|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|manha|tarde|noite|hoje|ontem|amanha|pix|cpf|rg|natal|aula|turma|nivel|professora?|alun[oa]|responsavel|pagadora?|quanto|quantos|quantas|quem|qual|quais|onde|quando|como|porque|ela|ele|esta|tem|ja|nao|sim|obrigad[oa])$/u;

/** A first name followed by a surname nobody of that name has. */
export function surnameAfter(word: string): boolean {
  const key = normalize(word);
  if (notSurname.test(key)) return false;
  return /^\p{Lu}[\p{Ll}\p{M}]+$/u.test(word) || commonSurnames.has(key);
}

/** Nicknames that are not the beginning of the name they stand for. */
export const nicknames: ReadonlyMap<string, string> = new Map([
  ["bia", "beatriz"],
  ["duda", "eduard"],
  ["dudu", "eduardo"],
  ["nanda", "fernanda"],
  ["nando", "fernando"],
  ["guto", "gustavo"],
  ["chico", "francisco"],
  ["bel", "isabel"],
  ["lipe", "felipe"],
  ["xande", "alexandre"],
  ["teteu", "matheus"],
]);

/** The word before says that a name comes next, and the word itself is not an everyday one. */
export function prefixContext(term: string, before: string): boolean {
  if (
    !/\b(?:[ao]|d[ao]|professora?|profa?\.?|docente|alun[oa]|estudante|responsavel|pagadora?|interessad[oa])$/u.test(
      before,
    )
  )
    return false;
  return !/^(?:de|da|do|dos|das|em|na|no|nas|nos|ou|se|ao|aos|um|uma|com|por|sem|para|pra|que|quem|quando|qual|onde|hoje|mes|ano|dia|hora|aula|turma|curso|sala|nota|pago|valor|total|mais|menos|manha|tarde|noite|escola)$/u.test(
    term,
  );
}

/** A first name that is an ordinary word in this sentence. */
export function ordinaryWord({ before, literal }: { before: string; literal: string }): boolean {
  return (
    (literal === "clara" && /\b(?:de forma|resposta|de maneira)$/u.test(before)) ||
    (literal === "vitória" && /\buma$/u.test(before)) ||
    (literal === "rosa" && /\bquadro$/u.test(before))
  );
}

/** The notes beside a masked name use brackets, and the model sometimes copies them. */
export function withoutBrackets(text: string): string {
  return text.replaceAll(new RegExp(String.raw`\[(${aliasPattern.source})\](?!\()`, "giu"), "$1");
}

export const noTeacher =
  " [sem correspondência como PROFESSOR. Nenhum docente com esse nome entre os professores disponíveis.]";

/** "A turma do Marcos" usually names who teaches it, but may also name a student. */
export function classOwner(before: string, kinds: ReadonlySet<string | undefined>): string {
  if (!/\bturmas? d[oa]$/u.test(before) || kinds.has("PROFESSOR")) return "";
  const missing = " [Nenhum docente com esse nome entre os professores disponíveis.";
  // Asking which class somebody is in speaks of a student.
  return /\b(?:qual|que)(?: e| eh)?(?: a)? turma d[oa]$/u.test(before)
    ? missing + "]"
    : missing + " Diga isso primeiro, antes de oferecer as opções.]";
}
