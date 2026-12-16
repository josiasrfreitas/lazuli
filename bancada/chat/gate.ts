import { fixture, now, today } from "./fixture.js";
import { Pseudonyms, type DirectoryEntry, type Person } from "./pseudonyms.js";
import { withChatToolRead } from "../../packages/api/src/chat/tool-read.js";
import { catalogReadContext } from "../../packages/api/src/catalog/read-context.js";
import { createCaller } from "../../packages/api/src/root.js";
import { holdsCapability } from "../../packages/api/src/trpc/rbac.js";
import { listing, schema, procedures } from "./reads.js";
import type { StaffUser } from "../../packages/api/src/trpc/context.js";
import type { Row, Result, Cell } from "./contract.js";
export const norm = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
const hidden =
  /password|cookie|secret|token|url|credential|document|documento|cpf|cnpj|rgNumber|email|phone|address|zipCode|picture|photo|file|objectKey|notes?|comment|justification|description|message|signature|historyText|observation|reasonText|attachment|excerpt|payload|metadata|freeText|body|title|password|birthDate/i;
const actorFields = { id: true, role: true, name: true, email: true, isEnabled: true } as const;
export class Feedback extends Error {}
export type Gate = Awaited<ReturnType<typeof gate>>;
export async function gate(role = "ADMIN") {
  const db = await fixture();
  role =
    (
      {
        dev: "SYSTEM_ADMIN",
        admin: "ADMIN",
        operations: "SECRETARY",
        "restricted-admin": "COORDINATOR",
      } as Record<string, string>
    )[role] ?? role.toUpperCase();
  if (!["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"].includes(role))
    throw new Feedback("Perfil sem acesso ao chat.");
  const actor = await withChatToolRead(db, (tx) =>
    tx.user.findFirst({
      where: { deletedAt: null, isEnabled: true, role: role as never },
      select: actorFields,
      orderBy: { id: "asc" },
    }),
  );
  if (!actor) throw new Feedback("Perfil indisponível na carga.");
  const staffUser: StaffUser = { ...actor, client: "chat" };
  const access = listing(staffUser);
  const mask = new Pseudonyms({ today, shareTraffic: false });
  const people: DirectoryEntry[] = [];
  const families = new Map<string, string>();
  const mentioned = new Set<string>();
  const shown = new Set<string>();
  const searches = new Map<string, string>();
  function matchesName(value: unknown, term: string, prefix: boolean) {
    const part = norm(searches.get(term) ?? term);
    const name = typeof value === "string" ? norm(labels.get(value)) : "";
    if (!part || (/^BUSCA_/.test(term) && !searches.has(term)))
      throw new Feedback("Trecho de nome inválido.");
    return prefix ? name.startsWith(part) : name.includes(part);
  }
  function remember(text: string, target = shown) {
    for (const ref of text.match(/\b[A-Z]+_\d+\b/g) ?? []) {
      const id = ids.get(ref);
      if (id && labels.has(ref)) target.add(id);
    }
  }
  const labels = new Map<string, string>();
  const ids = new Map<string, string>();
  const tokens = new Map<string, string>();
  const names = new Map<string, Set<string>>();
  function token(id: string, label?: string, kind = "REF") {
    if (!tokens.has(id)) {
      const value =
        kind +
        "_" +
        String(tokens.size + 1).padStart(Math.max(3, String(people.length).length), "0");
      tokens.set(id, value);
      ids.set(value, id);
    }
    const value = tokens.get(id)!;
    if (label) {
      labels.set(value, label);
      const list = names.get(norm(label)) ?? new Set<string>();
      list.add(value);
      names.set(norm(label), list);
    }
    return value;
  }
  async function auth(tx: any) {
    const user = await tx.user.findFirst({
      where: { id: staffUser.id, role: staffUser.role, isEnabled: true, deletedAt: null },
      select: { id: true },
    });
    if (!user) throw new Feedback("Acesso encerrado.");
  }
  const periods = await withChatToolRead(db, async (tx) => {
    await auth(tx);
    const where = { deletedAt: null };
    const select = { id: true, fullName: true };
    function add(kind: Person, list: { id: string; fullName: string }[]) {
      for (const row of list) people.push({ kind, id: row.id, name: row.fullName });
    }
    const students = await tx.student.findMany({ where, select: { ...select, guardianId: true } });
    add("ALUNO", students);
    for (const s of students) if (s.guardianId) families.set(s.id, s.guardianId);
    add(
      "RESPONSAVEL",
      await tx.guardian.findMany({ where: { ...where, students: { some: where } }, select }),
    );
    add("INTERESSADO", await tx.admissionCandidate.findMany({ where, select }));
    const named = { id: true, name: true };
    if (holdsCapability(staffUser, "contracts-receivables"))
      for (const row of await tx.payer.findMany({ where, select: named }))
        people.push({ ...row, kind: "PAGADOR" });
    if (holdsCapability(staffUser, "expenses"))
      for (const row of await tx.supplier.findMany({ where, select: named }))
        people.push({ ...row, kind: "FORNECEDOR" });
    for (const row of await tx.user.findMany({
      where,
      select: { ...named, teacherProfile: { select: { userId: true } }, role: true },
    }))
      people.push({
        kind: row.teacherProfile || row.role === "TEACHER" ? "PROFESSOR" : "COLABORADOR",
        id: row.id,
        name: row.name,
      });
    // Within a role, ordering the opaque references now preserves pt-BR name order.
    const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });
    people.sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
    for (const item of people) token(item.id, item.name, item.kind);
    for (const row of await tx.class.findMany({
      where,
      select: { id: true, portalClassName: true },
    }))
      token(row.id, row.portalClassName, "TURMA");
    const periods = await tx.period.findMany({
      where,
      orderBy: { startDate: "desc" },
      select: { id: true, name: true, startDate: true, endDate: true },
    });
    for (const row of periods) token(row.id, row.name, "SEMESTRE");
    return periods;
  });
  const current = periods.find((p) => p.startDate <= now && p.endDate >= new Date(today));
  function resolve(value: string) {
    if (ids.has(value)) return ids.get(value)!;
    const matches = names.get(norm(value));
    if (matches?.size === 1) return ids.get([...matches][0]!)!;
    throw new Feedback(
      "Referência ambígua ou inválida. Consulte a lista e use a referência retornada.",
    );
  }
  function unmask(s: string) {
    remember(s);
    return s.replace(
      /\b(ALUNO|PROFESSOR|PAGADOR|RESPONSAVEL|COLABORADOR|INTERESSADO|FORNECEDOR|TURMA|SEMESTRE|TELEFONE|EMAIL|DOCUMENTO|REF)_\d+\b/g,
      (key) => labels.get(key) ?? "[referência]",
    );
  }
  let pending: { text: string; choices: { item: DirectoryEntry; details: string }[] } | undefined;
  async function question(value: string): Promise<string> {
    let directory = people;
    if (/\b(?:deixa|esquece|voltando|muda de assunto|outra coisa)\b/.test(norm(value)))
      pending = undefined;
    if (pending) {
      const hint = norm(value)
        .split(/[^a-z0-9]+/)
        .filter(
          (x) =>
            x.length >= 2 &&
            ![
              "do",
              "da",
              "de",
              "dos",
              "das",
              "uma",
              "com",
              "que",
              "turma",
              "anos",
              "aluno",
              "aluna",
            ].includes(x),
        );
      const matches = pending.choices.filter((c) =>
        hint.some((word) =>
          norm(c.details + " " + c.item.name)
            .split(/[^a-z0-9]+/)
            .includes(word),
        ),
      );
      if (matches.length === 1) {
        const chosen = matches[0].item;
        directory = people.filter(
          (p) => !pending!.choices.some((x) => x.item === p) || p === chosen,
        );
        value = pending.text;
      }
      pending = undefined;
    }
    // Match codes before names (some personalized codes include a teacher).
    const refs = new Map<string, string>();
    for (const [key, label] of [...labels].sort((a, b) => b[1].length - a[1].length)) {
      if (!key.startsWith("TURMA_") || !label || !value.toLowerCase().includes(label.toLowerCase()))
        continue;
      const placeholder = "§" + refs.size + "§";
      refs.set(placeholder, key);
      value = value.replaceAll(
        new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        placeholder,
      );
    }
    // Keep literal name fragments local, including first names shared by several people.
    value = value.replace(
      /\b(come[cç](?:a|am|ando) com|inicia(?:m)? com|cont[eé]m|nome com|sobrenome)\s+["“']?([\p{L}]+)["”']?/giu,
      (whole, verb, fragment) => {
        if (!/nome|alun|profess|docente|pagador|respons[aá]vel|fornecedor|interessad/iu.test(value))
          return whole;
        const key = "BUSCA_" + String(searches.size + 1).padStart(3, "0");
        searches.set(key, fragment);
        const placeholder = "§" + refs.size + "§";
        refs.set(placeholder, key);
        return verb + " " + placeholder;
      },
    );
    // Resolve short forms only among people already named in this conversation.
    value = value.replace(
      /\b(da|do|a|o|prof)\s+([\p{L}]{2,3})(?![\p{L}])/giu,
      (whole, article, part) => {
        if (
          [
            "de",
            "da",
            "do",
            "no",
            "na",
            "em",
            "com",
            "que",
            "dia",
            "mes",
            "ano",
            "dos",
            "das",
            "por",
            "pra",
            "tur",
            "tem",
            "vai",
            "foi",
            "ja",
            "so",
            "ate",
          ].includes(norm(part))
        )
          return whole;
        const options = directory.filter(
          (p) =>
            (mentioned.has(p.id) || shown.has(p.id)) &&
            norm(p.name).split(" ")[0].startsWith(norm(part)),
        );
        if (
          options.length !== 1 ||
          directory.some((p) => norm(p.name).split(" ")[0] === norm(part))
        )
          return whole;
        const placeholder = "§" + refs.size + "§";
        refs.set(placeholder, token(options[0].id));
        return article + " " + placeholder;
      },
    );
    let safe = mask.maskText(value, directory);
    if (safe.choices) {
      const context = norm(value);
      const role = /pagador|debitad|pagamento|\bpix\b|cobran[cç]a|divida/.test(context)
        ? "PAGADOR"
        : /visita|nivelamento|interessad/.test(context)
          ? "INTERESSADO"
          : /professor|docente/.test(context)
            ? "PROFESSOR"
            : /turma|alun|estud|matricul|estagio|boletim|falt/.test(context)
              ? "ALUNO"
              : undefined;
      const chosen = safe.choices.filter((c) => c.kind === role);
      let candidates = chosen.length ? chosen : safe.choices;
      const relatives = new Set([...mentioned].map((id) => families.get(id)).filter(Boolean));
      const siblings = candidates.filter(
        (c) => families.has(c.id) && relatives.has(families.get(c.id)) && !mentioned.has(c.id),
      );
      const named = candidates.filter((c) => mentioned.has(c.id));
      const visible = candidates.filter((c) => shown.has(c.id));
      if (/\birma[oa]s?\b/.test(context) && siblings.length === 1) candidates = siblings;
      else if (named.length === 1) candidates = named;
      else if (visible.length === 1) candidates = visible;
      if (candidates.length === 1) {
        const others = safe.choices.filter((x) => x !== candidates[0]);
        safe = mask.maskText(
          value,
          directory.filter((p) => !others.includes(p)),
        );
      }
      if (safe.choices) {
        const choices = [];
        for (const item of candidates.slice(0, 10)) {
          let details = String(item.kind).toLowerCase();
          if (item.kind === "ALUNO") {
            const { raw } = await query("students.byId", { id: item.id });
            const { rows } = await query("students.list", { search: item.name });
            const c = rows.find((r) => r.id === item.id)?.enrollment?.classCode;
            const birth = raw.contact.birthDate;
            const age = birth
              ? Number(today.slice(0, 4)) -
                Number(birth.slice(0, 4)) -
                Number(today.slice(5) < birth.slice(5))
              : null;
            details =
              [c, age != null ? age + " anos" : null, raw.guardian?.fullName]
                .filter(Boolean)
                .join(", ") || details;
          }
          choices.push({ item, details });
        }
        pending = { text: value, choices };
        throw new Feedback(
          "Qual destas pessoas?\n" +
            choices.map((c) => "- " + c.item.name + " (" + c.details + ")").join("\n"),
        );
      }
    }
    if (!safe.text) throw new Feedback("Qual pessoa você procura?");
    let result = safe.text;
    for (const [key, item] of Object.entries(mask.snapshot()))
      result = result.replaceAll(key, token(item.id));
    for (const [placeholder, key] of refs) result = result.replaceAll(placeholder, key);
    remember(result, mentioned);
    return result;
  }
  function convert(v: any, key = ""): any {
    if (Array.isArray(v)) return v.map((item) => convert(item, key));
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, convert(x, k)]));
    if (typeof v === "string" && ids.has(v))
      return /search|query/i.test(key) ? labels.get(v) : ids.get(v);
    return v;
  }
  async function query(path: string, filters: Record<string, any> = {}) {
    if (!access.has(path) || procedures.get(path)?._def.type !== "query")
      throw new Feedback("Consulta não disponível para este perfil.");
    const spec = schema(path) as any;
    const fields = spec.properties ?? {};
    const args = convert(filters);
    for (const [alias, key] of [
      ["aluno", "studentId"],
      ["professor", "teacherId"],
      ["pagador", "payerId"],
      ["turma", "classId"],
      ["search", "query"],
    ] as const) {
      if (
        Object.hasOwn(args, alias) &&
        !Object.hasOwn(fields, alias) &&
        Object.hasOwn(fields, key) &&
        !Object.hasOwn(args, key)
      ) {
        args[key] = args[alias];
        delete args[alias];
      }
    }
    const unknown = Object.keys(args).filter((key) => !Object.hasOwn(fields, key));
    if (unknown.length)
      throw new Feedback(
        "Filtros desconhecidos: " + unknown.join(", ") + ". Esquema: " + JSON.stringify(spec),
      );
    return withChatToolRead(db, async (tx) => {
      await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
      await auth(tx);
      const proxy = new Proxy(tx, {
        get(target, key) {
          if (key === "$transaction") return (work: any) => work(tx);
          return Reflect.get(target, key);
        },
      });
      const caller = createCaller(catalogReadContext({ db: proxy as any, staffUser, now }, "chat"));
      const fn = path.split(".").reduce((o, key) => o[key], caller as any);
      const merged: any[] = [];
      let cursor: string | undefined;
      let cut = false,
        total = 0;
      let raw: any;
      for (let page = 1; page <= 200; page++) {
        const input = {
          ...args,
          ...(fields.page ? { page } : {}),
          ...(fields.pageSize?.maximum ? { pageSize: fields.pageSize.maximum } : {}),
          ...(cursor ? { cursor } : {}),
        };
        raw = await fn(procedures.get(path)!._def.inputs.length ? input : undefined);
        const rows = Array.isArray(raw)
          ? raw
          : (raw?.rows ?? raw?.groups ?? raw?.items ?? raw?.results);
        if (!Array.isArray(rows)) return { rows: [raw], raw, total: 1, cut: false };
        merged.push(...rows);
        total = Number(raw.total ?? raw.totalCount ?? merged.length);
        cursor = raw.nextCursor;
        const more =
          cursor || (fields.page && (merged.length < total || page < raw.pageCount || raw.hasMore));
        if (!more) break;
        if (!rows.length || merged.length >= 10000 || page === 200) {
          cut = true;
          break;
        }
      }
      return { rows: merged, raw, total, cut };
    });
  }
  function safeCell(key: string, value: unknown): Cell | undefined {
    if (
      typeof value === "string" &&
      value.length &&
      /(?:^|_)(phone|mobile|telephone|email|cpf|rg|cnpj|documentNumber|contactPhone|contactEmail)$/i.test(
        key,
      )
    ) {
      const kind = /email/i.test(key)
        ? "EMAIL"
        : /phone|mobile/i.test(key)
          ? "TELEFONE"
          : "DOCUMENTO";
      return token(kind + ":" + value, value, kind);
    }
    if (hidden.test(key)) return;
    if (value === null || typeof value === "number" || typeof value === "boolean") return value;
    if (value instanceof Date)
      return /time/i.test(key)
        ? value.toISOString().slice(11, 16)
        : value.toISOString().slice(0, 10);
    if (typeof value !== "string") return;
    if (tokens.has(value)) return tokens.get(value)!;
    if (/^[0-9a-f-]{36}$/i.test(value)) return token(value);
    const matches = names.get(norm(value));
    if (matches) return matches.size === 1 ? [...matches][0] : undefined;
    if (/^\d{4}(-\d\d(-\d\d)?)?$|^\d\d:\d\d(:\d\d)?$|^\d{4}\.[12]$/.test(value)) return value;
    if (
      /(?:^|_)(status|kind|type|format|weekday|scheduleType|origin|method|situation|role|category|exitReason|state|mode|source|urgency|level|stageCode|stageInternalCode|stage_internalCode|sharedStage_internalCode|grupo|situacao|urgencia|faixa_etaria|estagio|trilha|metodo|tipo_cobranca|semestre_turma|horario_turma|formato_turma|estagio_turma|trilha_turma|mes|ano|semana|dia|period|labelCode)$/i.test(
        key,
      ) &&
      /^[\p{L}\d /_:.+–-]{1,55}$/u.test(value)
    )
      return value;
  }
  function flatten(item: any, row: Row = {}, prefix = "", depth = 0): Row {
    if (depth > 3) return row;
    if (item === null || typeof item !== "object")
      return { valor: safeCell("valor", item) ?? null };
    for (const [k, v] of Object.entries(item)) {
      const key = prefix + k;
      if (hidden.test(key)) {
        const cell = safeCell(key, v);
        if (cell !== undefined) row[key] = cell;
        continue;
      }
      if (Array.isArray(v)) {
        row[key + "_quantidade"] = v.length;
        continue;
      }
      if (v && typeof v === "object" && !(v instanceof Date)) {
        flatten(v, row, key + "_", depth + 1);
        continue;
      }
      const val = safeCell(key, v);
      if (/Cents$/i.test(key) && typeof val === "number")
        row[key.replace(/Cents$/i, "_reais")] = val / 100;
      else if (val !== undefined && !/Cents$/i.test(key)) row[key] = val;
    }
    return row;
  }
  return {
    db,
    staffUser,
    access,
    periods,
    current,
    token,
    resolve,
    unmask,
    matchesName,
    question,
    query,
    flatten,
    safeCell,
    auth,
    ids,
  };
}

export function table(
  name: string,
  rows: Row[],
  filters: Record<string, unknown>,
  cut = false,
  total = rows.length,
): Result {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].map((name) => {
    const value = rows.find((r) => r[name] != null)?.[name];
    const type =
      typeof value === "number"
        ? "number"
        : typeof value === "boolean"
          ? "boolean"
          : typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value)
            ? "date"
            : "text";
    return { name, type, ...(/_reais$/.test(name) ? { unit: "reais" } : {}) } as const;
  });
  return { name, rows, filters, columns, total, cut };
}
