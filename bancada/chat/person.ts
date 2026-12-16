import { readFileSync, existsSync } from "node:fs";
import type { DirectoryEntry } from "./pseudonyms.js";

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const words = /[\p{L}\p{M}\d]+/gu;
const link = /^(?:de|do|da|dos|das)$/u;
const stop = new Set(
  "que dias dia oq qual quem primeiro jan fev mar abr mai jun jul ago set out nov dez mes meses fevereiro marco abril maio junho julho agosto setembro outubro reais dinheiro papelaria verdade agora pessoal mostrar preciso colocar conta fica saber onde pediu troca pode falar quem dela dele deles ligou passando aula aulas contato telefone entrou preciso dia quer quarta valor total grupo outro outras deu esta turma turmas de da do dos das em quantas quantos quanto quanta ativo ativa pagou veio aumentou inativo inativa novo nova ficou junto fez ta teve saiu usa vai deu nao sim ja q pra pro sobre perdeu ainda mesmo mesma mais menos foi apareceu pode sabe confirmou faltou tem estao esta tava disse quer tinha a o e ou com qual quais quem como onde quando porque preciso quero me veja mostra mostre liste lista buscar procure busca esse essa aquele aquela minha meu sem so por para ate no na nos nas ao aos aluna aluno professor professora prof docente responsavel pagador pagadora interessado interessada estudante turma nivel estagio livro contrato semestre boleto mensalidade divida pagamento pix matricula rematricula visita teste chamada falta faltas notas presenca saldo hoje ontem amanha dezembro novembro janeiro segunda terca quarta quinta sexta sabado domingo manha tarde noite ingles".split(
    " ",
  ),
);
// The Brazilian Portuguese UI corpus covers everyday words and inflected
// school vocabulary. The bench can run from an archived subdirectory.
const messagesPath = new URL("../../apps/web/src/i18n/pt.json", import.meta.url);
const messages = JSON.parse(
  readFileSync(existsSync(messagesPath) ? messagesPath : "apps/web/src/i18n/pt.json", "utf8"),
);
const portuguese = new Set(norm(Object.values(messages).join(" ")).match(/[a-z]+/g));
type Context = {
  teacherContext?: boolean;
  missingTeacher?: string;
  directory: DirectoryEntry[];
  vocabulary?: Set<string>;
  group?: (name: string, left: string, right: string) => { id: string; note: string } | undefined;
  links?: Map<string, Set<string>>;
  classes?: Map<string, string[]>;
  families: Map<string, string>;
  mentioned: Set<string>;
  shown: Set<string>;
  token: (id: string) => string;
  priorMissing?: Map<string, string>;
  reference: (text: string, ambiguous: boolean) => string;
};

type Person = { roles: DirectoryEntry[]; parts: string[]; name: string; related: Set<Person> };
type Index = {
  exact: Map<string, Person[]>;
  prefix: Map<string, Set<Person>>;
  byId: Map<string, Person>;
};
const cache = new WeakMap<DirectoryEntry[], Index>();
const nicknames: Record<string, string[]> = {
  bia: ["beatriz"],
  ju: ["juliana", "julia"],
  juju: ["juliana", "julia"],
  re: ["renata"],
  rafa: ["rafael", "rafaela"],
  cami: ["camila"],
  duda: ["eduarda", "eduardo"],
  gui: ["guilherme"],
  gabi: ["gabriel", "gabriela"],
  nati: ["natalia"],
  leo: ["leonardo"],
  lu: ["lucas", "luciana", "luisa", "luiza"],
  ze: ["jose"],
  beto: ["roberto"],
  pedrinho: ["pedro"],
  joaozinho: ["joao"],
  chico: ["francisco"],
  paty: ["patricia"],
  pati: ["patricia"],
  lari: ["larissa"],
};
function build(ctx: Context) {
  const cached = cache.get(ctx.directory);
  if (cached) return cached;
  const exact = new Map<string, Person[]>(),
    prefix = new Map<string, Set<Person>>(),
    byId = new Map<string, Person>();
  const all = new Map<string, DirectoryEntry[]>();
  for (const entry of ctx.directory) {
    const key = norm(entry.name);
    const names = all.get(key) ?? [];
    names.push(entry);
    all.set(key, names);
  }
  for (const [name, entries] of all) {
    const group: Person[] = [];
    for (const e of entries) {
      const linked = group.find(
        (p) =>
          p.roles.some((r) => ctx.links?.get(r.id)?.has(e.id)) &&
          !p.roles.some((r) => r.kind === e.kind),
      );
      const unique =
        new Set(entries.map((r) => r.kind)).size === entries.length &&
        entries.every((r) =>
          ["ALUNO", "PAGADOR", "RESPONSAVEL", "INTERESSADO", "CONTATO"].includes(r.kind),
        );
      const match = linked ?? (unique ? group[0] : undefined);
      const p: Person = match ?? {
        roles: [],
        name,
        parts: name.match(words) ?? [],
        related: new Set(),
      };
      if (!match) group.push(p);
      p.roles.push(e);
      byId.set(e.id, p);
    }
    exact.set(name, group);
    for (const p of group)
      for (const part of p.parts) {
        if (link.test(part)) continue;
        for (let n = 2; n <= part.length; n++) {
          const term = part.slice(0, n);
          if (!prefix.has(term)) prefix.set(term, new Set());
          prefix.get(term)!.add(p);
        }
      }
  }
  for (const [id, p] of byId)
    for (const ref of ctx.links?.get(id) ?? []) {
      const q = byId.get(ref);
      if (q && p !== q) p.related.add(q);
    }
  const index = { exact, prefix, byId };
  cache.set(ctx.directory, index);
  return index;
}
function explicitRole(prefix: string) {
  if (/\b(prof\.?|professora?|docente)$/.test(prefix)) return "PROFESSOR";
  if (/\b(alun[oa]|estudante)$/.test(prefix)) return "ALUNO";
  if (/\bpagadora?$/.test(prefix)) return "PAGADOR";
  if (/\bresponsavel$/.test(prefix)) return "RESPONSAVEL";
  if (/\binteressad[oa]$/.test(prefix)) return "INTERESSADO";
}
function roleFor(prefix: string, value: string) {
  const named = explicitRole(prefix);
  if (named) return named;
  if (/\b(irma[oa]|filh[oa])$/.test(prefix)) return "ALUNO";
  if (/\b(mae|pai)$/.test(prefix)) return "RESPONSAVEL";
  if (/\b(prof|professor[a]?|docente)\b/.test(value)) return "PROFESSOR";
  if (/telefone|contato/.test(value)) return "CONTATO";
  if (/visita|nivelamento|interessad/.test(value)) return "INTERESSADO";
  if (/pagador|pix|cobranca/.test(value)) return "PAGADOR";
  if (/turma|alun|estud|matricul|boletim|falt/.test(value)) return "ALUNO";
}
function fragment(person: Person, terms: string[]) {
  const parts = person.parts;
  function match(i: number, used: Set<number>): boolean {
    if (i === terms.length) return true;
    const term = terms[i]!;
    return parts.some(
      (p, j) =>
        !used.has(j) &&
        (p.startsWith(term) || nicknames[term]?.includes(p)) &&
        match(i + 1, new Set([...used, j])),
    );
  }
  return match(0, new Set());
}

export function personSpans(value: string, ctx: Context, refs: Map<string, string>) {
  const { exact, prefix, byId } = build(ctx);
  const context = norm(value);
  const parts = [...value.matchAll(words)];
  const word = (i: number) => norm(parts[i]?.[0] ?? "");
  const end = (i: number) => parts[i]!.index + parts[i]![0].length;
  const adjacent = (i: number) =>
    i + 1 < parts.length && /^[\s'-]+$/u.test(value.slice(end(i), parts[i + 1]!.index));
  function schoolWord(i: number) {
    const term = word(i);
    // Portuguese contractions inherit the function of their demonstrative.
    if (
      /^(?:d|n)(?:ess|est|aquel)(?:es?|as?|o)$/.test(term) ||
      /^(?:d|n)(?:isto|isso|aquilo)$/.test(term)
    )
      return !prefix.has(term);
    if (!ctx.vocabulary?.has(term)) return false;
    const before = norm(value.slice(0, parts[i]!.index));
    if (prefix.has(term) || nicknames[term]) {
      return (
        /\b(?:trilha|curso|nivel|estagio|programa|turmas?)$/.test(before) &&
        !(adjacent(i) && prefix.has(word(i + 1)))
      );
    }
    return !/\b(?:chamad[oa]|nome|sobrenome|alun[oa]|professor[a]?|pagador[a]?)$/.test(before);
  }
  const knownPart = (word: string) =>
    !!nicknames[word] ||
    [...(prefix.get(word) ?? [])].some((p) => p.parts.includes(word) && !link.test(word));
  const common = (i: number) =>
    !knownPart(word(i)) &&
    (portuguese.has(word(i)) ||
      (/^(?:[a-z]{4,})(?:ar|er|ir|ando|endo|indo|aram|eram|iram|aria|ariam)$/.test(word(i)) &&
        !/^\p{Lu}/u.test(parts[i]?.[0] ?? "")));
  const proper = (i: number) =>
    /^\p{Lu}(?:\p{Ll}+|\p{Lu}{3,})/u.test(parts[i]?.[0] ?? "") && !stop.has(word(i));
  const mentions: {
    start: number;
    end: number;
    literal: string;
    choices: Person[];
    similar: Person[];
    role?: string;
    full: boolean;
    first: string;
  }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const first = word(i),
      start = parts[i]!.index,
      before = norm(value.slice(0, start));
    if (value[start - 1] === "§" || /^\d/.test(first)) continue;
    const explicit =
      /\b(?:alun[oa]|professor[a]?|prof|pagador[a]?|responsavel|interessad[oa]|estudante|chamado|nome (?:e|de))$/.test(
        before,
      );
    const article = /\b(?:da|do|de|sobre|para|a|o|inclui|com)$/.test(before);
    let fullEnd = i - 1;
    for (let j = i; j < parts.length && j < i + 14; j++) {
      if (j > i && !adjacent(j - 1)) break;
      if (exact.has(norm(value.slice(start, end(j))))) fullEnd = j;
    }
    if (
      fullEnd <= i &&
      (schoolWord(i) ||
        common(i) ||
        (stop.has(first) &&
          ![...(prefix.get(first) ?? [])].some(
            (p) => p.parts.includes(first) && !link.test(first) && (explicit || proper(i)),
          ))) &&
      !(
        adjacent(i) &&
        [...(prefix.get(first) ?? [])].some(
          (p) => p.parts[0] === first && p.parts.includes(word(i + 1)),
        )
      )
    )
      continue;
    const seed = new Set(prefix.get(first));
    for (const n of nicknames[first] ?? []) for (const p of prefix.get(n) ?? []) seed.add(p);
    const similar = [...seed];
    let choices = similar.filter(
      (p) =>
        p.parts.includes(first) ||
        nicknames[first]?.some((n) => p.parts.includes(n)) ||
        proper(i) ||
        explicit ||
        (article && first.length <= 3),
    );
    if (
      fullEnd < i &&
      !choices.length &&
      !proper(i) &&
      !(explicit && adjacent(i) && knownPart(word(i + 1)))
    )
      continue;
    let last = Math.max(i, fullEnd);
    if (fullEnd < i) {
      const terms = [first];
      while (adjacent(last)) {
        const next = word(last + 1);
        if (link.test(next) && adjacent(last + 1) && proper(last + 2)) {
          last++;
          continue;
        }
        if (next.length < 2 || schoolWord(last + 1) || common(last + 1)) break;
        const narrowed = choices.filter((p) => fragment(p, [...terms, next]));
        if (stop.has(next) && !choices.some((p) => p.parts.includes(next) && narrowed.includes(p)))
          break;
        if (
          !narrowed.length &&
          !proper(last + 1) &&
          !(last === i && choices.length && next.length >= 4 && /^\p{Ll}+$/u.test(next))
        )
          break;
        choices = narrowed;
        terms.push(next);
        last++;
      }
      if (
        !choices.length &&
        last === i &&
        !explicit &&
        (!proper(i) || !article || /^\s*\d/.test(value.slice(end(i))))
      )
        continue;
      if (last === i) {
        const direct = choices.filter((p) => p.parts[0] === first);
        if (direct.length) choices = direct;
      }
    } else choices = exact.get(norm(value.slice(start, end(last))))!;
    const literal = value.slice(start, end(last));
    mentions.push({
      start,
      end: end(last),
      literal,
      choices,
      similar,
      role: roleFor(before, context),
      full: fullEnd >= i,
      first,
    });
    i = last;
  }
  const previous = (ids: Set<string>) =>
    new Set([...ids].map((id) => byId.get(id)).filter((p): p is Person => !!p));
  const recent = previous(ctx.mentioned),
    shown = previous(ctx.shown);
  const unique = new Set(mentions.flatMap((m) => (m.choices.length === 1 ? m.choices : [])));
  const selected: string[] = [],
    notes: string[] = [];
  const token = (p: Person, role?: string) =>
    ctx.token(
      (
        p.roles.find((r) => r.kind === role) ??
        p.roles.find((r) => r.kind === "ALUNO") ??
        p.roles[0]!
      ).id,
    );
  const family = (p: Person, q: Person) =>
    p.roles.some((a) =>
      q.roles.some(
        (b) =>
          ctx.families.has(a.id) &&
          ctx.families.get(a.id) === ctx.families.get(b.id) &&
          a.id !== b.id,
      ),
    );
  let out = "",
    cursor = 0;
  for (const m of mentions) {
    const members = ctx.group?.(m.literal, value.slice(0, m.start), value.slice(m.end));
    if (members) {
      const key = "§" + refs.size + "§";
      refs.set(key, members.id);
      notes.push(members.note);
      out += value.slice(cursor, m.start) + key;
      cursor = m.end;
      continue;
    }
    const prefix = norm(value.slice(0, m.start));
    const teacherScope =
      (ctx.teacherContext && /\b(?:turmas?|aulas?) d[oa]$/.test(prefix)) ||
      (ctx.missingTeacher && norm(m.literal) === norm(ctx.missingTeacher));
    const requested = explicitRole(prefix) ?? (teacherScope ? "PROFESSOR" : undefined);
    const roles = new Set(m.choices.flatMap((p) => p.roles.map((r) => r.kind)));
    if (requested && roles.size && !roles.has(requested)) {
      const key = "§" + refs.size + "§";
      const ref = ctx.reference(m.literal, false);
      refs.set(key, ref);
      notes.push(
        ref +
          " sem correspondência como " +
          requested +
          ". Esse nome só consta como " +
          [...roles].join(", ") +
          ". Informe a diferença e não atribua dados de outro papel.",
      );
      out += value.slice(cursor, m.start) + key;
      cursor = m.end;
      continue;
    }
    let options = requested
      ? m.choices.filter((p) => p.roles.some((r) => r.kind === requested))
      : m.choices;
    const narrow = (f: (p: Person) => boolean) => {
      const keep = options.filter(f);
      if (keep.length) options = keep;
    };
    const other = new Set(mentions.filter((x) => x !== m).flatMap((x) => x.choices));
    for (const group of [unique, other, recent])
      narrow((p) =>
        [...group].some(
          (q) => p.related.has(q) || (family(p, q) && /\birma[oa]s?\b/.test(context)),
        ),
      );
    if (m.role) narrow((p) => p.roles.some((r) => r.kind === m.role));
    narrow((p) => recent.has(p));
    narrow((p) => shown.has(p));
    let replacement: string;
    const prior = norm(m.literal) === m.first ? ctx.priorMissing?.get(m.first) : undefined;
    if (prior && options.length > 1)
      notes.push("Referência anterior sem correspondência: " + prior);
    if (options.length === 1) {
      const p = options[0]!;
      replacement = token(p, requested ?? m.role);
      ctx.priorMissing?.delete(m.first);
      selected.push(...p.roles.map((r) => r.id));
      if (p.roles.some((r) => r.kind === "CONTATO"))
        notes.push("Contato de " + [...p.related].map((q) => token(q, "INTERESSADO")).join(", "));
      if (p.roles.length > 1)
        notes.push("Mesma pessoa nos papéis " + p.roles.map((r) => ctx.token(r.id)).join(", "));
      if (!m.full) notes.push("Nome parcial, indique quem assumiu: " + replacement);
      unique.add(p);
    } else {
      replacement = ctx.reference(m.literal, options.length > 0);
      if (!options.length) ctx.priorMissing?.set(m.first, replacement);
      const choices = (options.length ? options : m.similar).slice(0, 8).map((p) => {
        const roles = p.roles.map((r) => ctx.token(r.id));
        const classes = p.roles
          .flatMap((r) => ctx.classes?.get(r.id) ?? [])
          .map((id) => ctx.token(id));
        const related = [...p.related].slice(0, 3).map((q) => token(q));
        return (
          roles.join("/") +
          (classes.length ? " turma " + classes.join(",") : "") +
          (related.length ? " vínculo " + related.join(",") : "")
        );
      });
      notes.push(
        replacement +
          (options.length ? " ambíguo, opções: " : " sem correspondência, parecidos: ") +
          (choices.join("; ") || "nenhum"),
      );
    }
    if (
      !requested &&
      roles.has("ALUNO") &&
      !roles.has("PROFESSOR") &&
      (!m.full || /\bturmas?\b/.test(context))
    ) {
      notes.push(
        replacement +
          " tem registro de aluno. Nenhum professor acessível com esse nome. Se o assunto for docência, esclareça isso sem usar dados do aluno.",
      );
    }
    const key = "§" + refs.size + "§";
    refs.set(key, replacement);
    out += value.slice(cursor, m.start) + key;
    cursor = m.end;
  }
  return { value: out + value.slice(cursor), notes, selected };
}
