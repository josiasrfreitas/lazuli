import type { DirectoryEntry } from "./pseudonyms.js";

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const words = /[\p{L}\p{M}]+/gu;
const link = /^(?:de|do|da|dos|das)$/u;
const stop = new Set(
  "de da do dos das em quantas quantos quanto quanta ativo ativa pagou veio aumentou inativo inativa novo nova ficou junto fez ta teve saiu usa vai deu nao sim ja q pra pro sobre perdeu ainda mesmo mesma mais menos foi apareceu pode sabe confirmou faltou tem estao esta tava disse quer tinha a o e ou com qual quais quem como onde quando porque preciso quero me veja mostra mostre liste lista buscar procure busca esse essa aquele aquela minha meu sem so por para ate no na nos nas ao aos aluna aluno professor professora prof docente responsavel pagador pagadora interessado interessada estudante turma nivel estagio livro contrato semestre boleto mensalidade divida pagamento pix matricula rematricula visita teste chamada falta faltas notas presenca saldo hoje ontem amanha dezembro novembro janeiro segunda terca quarta quinta sexta sabado domingo manha tarde noite ingles".split(
    " ",
  ),
);
type Context = {
  directory: DirectoryEntry[];
  families: Map<string, string>;
  mentioned: Set<string>;
  shown: Set<string>;
  token: (id: string) => string;
  priorMissing?: Map<string, string>;
  reference: (text: string, ambiguous: boolean) => string;
};

// Keep person spans local. Only generated references are inserted after maskText.
export function personSpans(value: string, ctx: Context, refs: Map<string, string>) {
  const index = new Map<string, DirectoryEntry[]>();
  for (const p of ctx.directory) {
    const parts = norm(p.name).match(words);
    if (!parts) continue;

    const aliases = new Set([
      parts.join(" "),
      parts[0]!,
      ...parts
        .slice(1)
        .filter((x) => !link.test(x))
        .map((x) => parts[0] + " " + x),
    ]);
    for (let i = 2; i < parts.length; i++)
      if (!link.test(parts[i - 1]!)) aliases.add(parts.slice(0, i).join(" "));
    for (const key of aliases) {
      if (!index.has(key)) index.set(key, []);
      index.get(key)!.push(p);
    }
  }
  const notes: string[] = [];
  const selected: string[] = [];
  const context = norm(value);
  const matches = [...value.matchAll(words)];
  const end = (i: number) => matches[i]!.index + matches[i]![0].length;
  const connected = (i: number) =>
    i + 1 < matches.length && /^[\s'-]+$/u.test(value.slice(end(i), matches[i + 1]!.index));
  let out = "",
    cursor = 0;
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i]!.index;
    const first = norm(matches[i]![0]);
    const prefix = norm(value.slice(0, start));
    const title = (j: number) =>
      /^\p{Lu}(?:\p{Ll}+|\p{Lu}{3,})/u.test(matches[j]![0]) && !stop.has(norm(matches[j]![0]));
    let last = i;
    let candidates = index.get(first) ?? [];
    const similar = candidates;
    let key = first;
    for (let j = i; connected(j) && j < i + 8; j++) {
      const next = norm(matches[j + 1]![0]);
      key += " " + next;
      const more = index.get(key);
      if (more) {
        candidates = more;
        last = j + 1;
      }
    }
    let extent = last;
    while (connected(extent)) {
      if (
        title(extent + 1) ||
        ((similar.length || namedPrefix()) &&
          extent === i &&
          /^\p{Ll}{4,}$/u.test(matches[extent + 1]![0]) &&
          !stop.has(norm(matches[extent + 1]![0])))
      )
        extent++;
      else if (
        link.test(norm(matches[extent + 1]![0])) &&
        connected(extent + 1) &&
        title(extent + 2)
      )
        extent += 2;
      else break;
    }
    function namedPrefix() {
      return /\b(?:alun[oa]|professor[a]?|prof|pagador[a]?|responsavel|interessad[oa]|estudante|chamad[oa]|nome (?:e|de))$/.test(
        prefix,
      );
    }
    if (
      !candidates.length &&
      !(
        (namedPrefix() && !stop.has(first)) ||
        (title(i) &&
          (extent > i ||
            (!/^\s*\d/.test(value.slice(end(i))) && /\b(?:da|do|de|sobre|para|a|o)$/.test(prefix))))
      )
    )
      continue;
    if (extent > last) {
      last = extent;
      candidates = [];
    }
    const prior = last === i ? ctx.priorMissing?.get(first) : undefined;
    if (prior && candidates.length > 1) {
      out += value.slice(cursor, start) + "§" + refs.size + "§";
      refs.set("§" + refs.size + "§", prior);
      notes.push(prior + " sem correspondência na busca anterior");
      cursor = end(last);
      continue;
    }
    const literal = value.slice(start, end(last));
    const full = candidates.filter((p) => norm(p.name) === norm(literal));
    if (full.length) candidates = full;
    const familyIds = new Set([...ctx.mentioned].map((id) => ctx.families.get(id)).filter(Boolean));
    const siblings = candidates.filter(
      (p) => !ctx.mentioned.has(p.id) && familyIds.has(ctx.families.get(p.id)),
    );
    const role = /professor|docente|turma d[oa] /.test(context)
      ? "PROFESSOR"
      : /visita|nivelamento|interessad/.test(context)
        ? "INTERESSADO"
        : /pagador|debitad|pix|cobranca/.test(context)
          ? "PAGADOR"
          : /alun|estud|turma|matricul|boletim|falt/.test(context)
            ? "ALUNO"
            : undefined;
    const explicitTeacher = /\b(?:prof|professor[a]?|docente|turma d[oa])$/.test(prefix);
    if (explicitTeacher) candidates = candidates.filter((p) => p.kind === "PROFESSOR");
    const relevant = candidates.filter((p) => p.kind === role);
    if (/\birma[oa]s?\b/.test(context) && siblings.length === 1) candidates = siblings;
    else if (new Set(candidates.map((p) => norm(p.name))).size > 1) {
      if (relevant.length) candidates = relevant;
      for (const ids of [ctx.mentioned, ctx.shown]) {
        const prior = candidates.filter((p) => ids.has(p.id));
        if (prior.length && new Set(prior.map((p) => norm(p.name))).size === 1) {
          candidates = prior;
          break;
        }
      }
    }
    let replacement: string;
    const grouped =
      candidates.length > 1 &&
      new Set(candidates.map((p) => norm(p.name))).size === 1 &&
      new Set(candidates.map((p) => p.kind)).size === candidates.length &&
      candidates.every((p) => ["ALUNO", "PAGADOR", "RESPONSAVEL", "INTERESSADO"].includes(p.kind));
    if (candidates.length === 1 || grouped) {
      const person = candidates.find((p) => p.kind === role) ?? candidates[0]!;
      replacement = ctx.token(person.id);
      ctx.priorMissing?.delete(first);
      selected.push(...candidates.map((p) => p.id));
      if (grouped)
        notes.push(
          "Mesmo nome em papéis distintos, use a referência de cada papel sem pedir escolha: " +
            candidates.map((p) => ctx.token(p.id)).join(", "),
        );
      if (!full.length) notes.push("Nome parcial, indique quem assumiu: " + replacement);
    } else {
      replacement = ctx.reference(literal, candidates.length > 0);
      if (!candidates.length) ctx.priorMissing?.set(first, replacement);
      const ranked = [
        ...(candidates.length
          ? candidates
          : similar.filter((p) => !explicitTeacher || p.kind === "PROFESSOR")),
      ].sort((a, b) => Number(b.kind === role) - Number(a.kind === role));
      const options = ranked
        .filter(
          (p, i) =>
            candidates.length || ranked.findIndex((x) => norm(x.name) === norm(p.name)) === i,
        )
        .slice(0, 5)
        .map((p) => ctx.token(p.id));
      notes.push(
        replacement +
          (candidates.length ? " ambíguo, opções: " : " sem correspondência, parecidos: ") +
          (options.join(", ") || "nenhum"),
      );
    }
    out += value.slice(cursor, start) + "§" + refs.size + "§";
    refs.set("§" + refs.size + "§", replacement);
    cursor = end(last);
    i = last;
  }
  return { value: out + value.slice(cursor), notes, selected };
}
