import {
  ADMINISTRATIVE,
  ADMINISTRATIVE_AND_TEACHER,
  EVERY_CAPABILITY,
  SYSTEM_ADMIN_ONLY,
  TEACHER_ONLY,
  requires,
  type Access,
} from "./access";

/**
 * Who opens each guarded page of the `(app)` route group, keyed by its route. The page guard
 * (`requirePageAccess`), the navigation and the command palette all read this table, so a link
 * is shown exactly to the profiles its page admits.
 *
 * Administrative profiles reach every page that touches none of the separated data classes.
 * A page whose subject is one class requires it; a page that only shows a part of a class stays
 * open and leaves that part out (see `useStaffAccess`).
 */
/** The teacher record: registration data and the metrics that expose a teacher. */
export const TEACHER_RECORD = ["staff-records", "teacher-performance"] as const;
const STAFF_RECORDS = requires("staff-records");

export const PAGE_ACCESS = {
  "/": ADMINISTRATIVE,
  "/acompanhamento/intervencoes/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/acompanhamento/ocorrencias/[id]": ADMINISTRATIVE_AND_TEACHER,
  // Each section inside follows `features/settings/sections.ts`; teachers only get their own.
  "/ajustes": ADMINISTRATIVE_AND_TEACHER,
  // The modules and cards inside follow `features/analytics/modules.ts` and `card-catalog.ts`.
  // The former `/pedagogico/analytics`, `/financeiro` and `/comercial/analytics` redirect here.
  "/analytics": ADMINISTRATIVE,
  "/alunos": ADMINISTRATIVE,
  "/alunos/[id]": ADMINISTRATIVE,
  "/atendimentos/[id]": ADMINISTRATIVE_AND_TEACHER,
  // The whole log needs every capability, as `activity.list` decides.
  "/atividades": EVERY_CAPABILITY,
  "/aulas": ADMINISTRATIVE_AND_TEACHER,
  "/aulas/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/aulas/calendario-workshop": ADMINISTRATIVE,
  "/avaliacoes": ADMINISTRATIVE_AND_TEACHER,
  "/avaliacoes/lancar": ADMINISTRATIVE_AND_TEACHER,
  "/colaboradores": STAFF_RECORDS,
  "/colaboradores/[id]": STAFF_RECORDS,
  "/configuracoes/presenca": ADMINISTRATIVE,
  "/contratos": requires("contracts-receivables"),
  "/design-system": ADMINISTRATIVE,
  "/despesas": requires("expenses"),
  "/estagios": ADMINISTRATIVE,
  "/estagios/[id]": ADMINISTRATIVE,
  "/interessados": ADMINISTRATIVE,
  "/interessados/[id]": ADMINISTRATIVE,
  "/laboratorio/assistente": SYSTEM_ADMIN_ONLY,
  "/laboratorio/chat": SYSTEM_ADMIN_ONLY,
  "/laboratorio/chat-elements": SYSTEM_ADMIN_ONLY,
  "/laboratorio/respostas": SYSTEM_ADMIN_ONLY,
  "/laboratorio/inicio": SYSTEM_ADMIN_ONLY,
  "/laboratorio/inicio-alternativas": SYSTEM_ADMIN_ONLY,
  "/laboratorio/inicio-real": SYSTEM_ADMIN_ONLY,
  "/organizacao": ADMINISTRATIVE,
  "/parcelas-a-pagar": requires("expenses"),
  "/planejamento": ADMINISTRATIVE_AND_TEACHER,
  "/professor": TEACHER_ONLY,
  // Without the teacher record, the list shows only names, classes and schedule.
  "/professores": ADMINISTRATIVE,
  "/professores/[id]": requires(...TEACHER_RECORD),
  "/proximo-semestre": ADMINISTRATIVE,
  "/recebiveis": requires("contracts-receivables"),
  "/turmas": ADMINISTRATIVE,
  "/turmas/[id]": ADMINISTRATIVE_AND_TEACHER,
  "/turmas/formacao": ADMINISTRATIVE,
} as const satisfies Record<string, Access>;

export type GuardedPage = keyof typeof PAGE_ACCESS;

/**
 * The rule of the page `href` leads to: its own entry, or the closest guarded ancestor
 * (`/professor/agenda` follows the `/professor` layout). `null` for a page outside the table.
 */
export function pageAccessFor(href: string): Access | null {
  const pathname = href.split(/[?#]/, 1)[0] ?? href;
  for (let path = pathname; path.length > 0; path = path.slice(0, path.lastIndexOf("/"))) {
    if (path in PAGE_ACCESS) return PAGE_ACCESS[path as GuardedPage];
  }
  return null;
}
