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
  const labels = new Map<string, string>();
  const ids = new Map<string, string>();
  const tokens = new Map<string, string>();
  const names = new Map<string, Set<string>>();
  function token(id: string, label?: string, kind = "REF") {
    if (!tokens.has(id)) {
      const value = kind + "_" + String(tokens.size + 1).padStart(3, "0");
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
    add("ALUNO", await tx.student.findMany({ where, select }));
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
    return s.replace(
      /\b(ALUNO|PROFESSOR|PAGADOR|RESPONSAVEL|COLABORADOR|INTERESSADO|FORNECEDOR|TURMA|SEMESTRE|REF)_\d+\b/g,
      (key) => labels.get(key) ?? "[referência]",
    );
  }
  function question(value: string) {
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
    const safe = mask.maskText(value, people);
    if (!safe.text)
      throw new Feedback(
        "Encontrei mais de uma pessoa com esse nome. Pode informar o nome completo?",
      );
    let result = safe.text;
    for (const [key, item] of Object.entries(mask.snapshot()))
      result = result.replaceAll(key, token(item.id));
    for (const [placeholder, key] of refs) result = result.replaceAll(placeholder, key);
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
    const unknown = Object.keys(args).filter((key) => !Object.hasOwn(fields, key));
    if (unknown.length) throw new Feedback("Entrada inválida. Esquema: " + JSON.stringify(spec));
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
      if (hidden.test(key)) continue;
      if (Array.isArray(v)) {
        row[key + "_quantidade"] = v.length;
        continue;
      }
      if (v && typeof v === "object" && !(v instanceof Date)) {
        flatten(v, row, key + "_", depth + 1);
        continue;
      }
      const val = safeCell(key, v);
      if (val !== undefined) row[key] = val;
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
    return { name, type, ...(/Cents$/.test(name) ? { unit: "centavos" } : {}) } as const;
  });
  return { name, rows, filters, columns, total, cut };
}
