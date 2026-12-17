import { noClass, multipleClasses, multipleStages, noStage, noTrack } from "./class-attributes.js";
import { sql, type RawBuilder } from "kysely";
import { terms, dimension } from "./definitions.js";
export const classAttributes = [
  dimension("semestre_turma", [
    "administrative",
    "Semestre da turma",
    "category",
    "Semestre da turma do evento",
  ]),
  dimension("professor", [
    "teacher-performance",
    "Professor",
    "entity",
    "Docente habitual da turma na data do fato, exibido só na escola",
  ]),
  dimension("formato_turma", [
    "administrative",
    "Formato da turma",
    "category",
    "Presencial ou on-line",
  ]),
  dimension("horario_turma", [
    "administrative",
    "Horário da turma",
    "category",
    "Dias e horários da turma",
  ]),
  dimension("estagio_turma", [
    "administrative",
    "Estágio da turma",
    "category",
    "Código do estágio comum da turma",
  ]),
  dimension("trilha_turma", [
    "administrative",
    "Trilha da turma",
    "category",
    "Trilha do estágio comum da turma",
  ]),
] as const;
export const common = [
  ...classAttributes,
  dimension("pagador_contrato", [
    "contracts-receivables",
    "Pagador do contrato",
    "entity",
    "Pagador do contrato vigente do aluno",
  ]),
  dimension("mes", [
    "administrative",
    "Mês",
    "time",
    terms["Período letivo e mês de competência"].description,
  ]),
  dimension("ano", ["administrative", "Ano", "time", terms["Horário de negócio"].description]),
  dimension("turma", [
    "administrative",
    "Turma",
    "category",
    "Turma da matrícula do evento ou única turma no vencimento",
  ]),
  dimension("estagio", [
    "administrative",
    "Estágio do aluno",
    "category",
    "Único estágio vigente na matrícula do evento",
  ]),
  dimension("trilha", [
    "administrative",
    "Trilha do aluno",
    "category",
    "Trilha do estágio vigente",
  ]),
  dimension("faixa_etaria", [
    "administrative",
    "Faixa etária",
    "category",
    "Idade no início do semestre da turma, desconhecida se ausente",
  ]),
  dimension("aluno", [
    "administrative",
    "Aluno",
    "entity",
    "Aluno da matrícula ou beneficiário da cobrança, identificado localmente",
  ]),
] as const;
const billing = dimension("tipo_cobranca", [
  "administrative",
  "Tipo de cobrança",
  "category",
  "Natureza do pedido, inclusive material",
]);
export const billingDimensions = [
  ...common,
  billing,
  dimension("situacao", [
    "administrative",
    "Situação",
    "category",
    "Situação no dia de negócio com baixas atuais. Atraso exige vencimento anterior ao dia e saldo positivo.",
  ]),
  dimension("pagador", [
    "contracts-receivables",
    "Pagador",
    "entity",
    terms["Pagador vs. responsável vs. aluno"].description,
  ]),
] as const;
const renewal = [
  dimension("campanha", [
    "administrative",
    "Campanha",
    "time",
    "Semestre de origem → semestre alvo",
  ]),
  dimension("contrato_vence_na_virada", [
    "administrative",
    "Contrato vence na virada",
    "category",
    "Sim ou Não, inclusive contratos já renovados",
  ]),
  dimension("semestre_alvo", [
    "administrative",
    "Semestre alvo",
    "time",
    "Semestre seguinte ao de origem",
  ]),
  dimension("situacao_rematricula", [
    "administrative",
    "Rematrícula",
    "category",
    "Confirmou, Pendente ou Não continua",
  ]),
  dimension("estagio_destino", [
    "administrative",
    "Estágio de destino",
    "category",
    "Estágio proposto para o semestre alvo",
  ]),
  dimension("data_renovacao", [
    "administrative",
    "Mês da rematrícula",
    "time",
    "Mês da primeira confirmação ou entrada válida no alvo",
  ]),
] as const;
const books = [
  dimension("semestre", ["administrative", "Semestre", "time", "Semestre da turma de origem"]),
  dimension("situacao_material", [
    "administrative",
    "Material",
    "category",
    "Comprado, Pendente, Repete estágio, Fim da trilha, Mais tarde ou Sem plano",
  ]),
] as const;
export const renewalDimensions = [...common, ...renewal] as const;
export const bookDimensions = [
  ...common.filter((axis) => axis.name !== "trilha"),
  ...books,
] as const;
export const pendingAxes = [
  dimension("grupo", ["administrative", "Grupo", "category", "Fila do Início"]),
  dimension("urgencia", ["administrative", "Urgência", "category", "Prioridade do item no Início"]),
  dimension("idade_faixa", [
    "administrative",
    "Tempo em aberto",
    "category",
    "0–7, 8–30, 31–90, 91+ dias ou Sem data",
  ]),
  dimension("docente_responsavel", [
    "teacher-performance",
    "Docente responsável",
    "entity",
    "Docente identificado na fila, apenas localmente",
  ]),
] as const;
export const currentAge = dimension("faixa_etaria", [
  "administrative",
  "Faixa etária hoje",
  "category",
  "Idade hoje em São Paulo, até 11, de 12 a 17 ou a partir de 18 anos.",
  "igual à tela Início",
]);
export const contract = dimension("contrato", [
  "administrative",
  "Contrato",
  "category",
  "Com ou sem contrato não excluído, independentemente da vigência.",
  "igual à tela Pendências",
]);
export const entry = dimension("entrada", [
  "administrative",
  "Entrada",
  "category",
  "Cadastro criado neste mês civil em São Paulo ou fora dele, independentemente da matrícula.",
  "igual à tela Início",
]);
export const classStatus = dimension("situacao_turma", [
  "administrative",
  "Situação da turma",
  "category",
  "Em turma se houver ao menos uma turma vigente hoje, inclusive em caso de várias turmas. Caso contrário, Sem turma.",
]);
export const waiting = dimension("situacao", [
  "administrative",
  "Situação na fila",
  "category",
  "Aguardando turma regular inclui horários definidos e não personalizados. Separar personalizados e horários ausentes.",
  "igual à tela Demanda pedagógica",
]);
export const schedule = dimension("horario", [
  "administrative",
  "Horário",
  "category",
  "Tipo de horário solicitado pelo interessado.",
]);
export const format = dimension("formato", [
  "administrative",
  "Formato",
  "category",
  "Formato solicitado pelo interessado.",
]);
export const paymentAxes = [
  dimension("dia", [
    "administrative",
    "Dia",
    "time",
    "Data civil do pagamento ou estorno em São Paulo",
  ]),
  dimension("metodo", ["administrative", "Método", "category", "Meio do pagamento original"]),
] as const;
export const week = dimension("semana", [
  "administrative",
  "Semana",
  "time",
  "Segunda-feira da semana da chamada",
]);
export const aging = [
  dimension("faixa_atraso", [
    "administrative",
    "Faixa de atraso",
    "category",
    "Dias em atraso até 30, 60, 90 ou mais",
  ]),
  dimension("faixa_posicao", [
    "administrative",
    "Faixa da posição",
    "category",
    "Dias em atraso de 1 a 7, 8 a 29 ou 30 e mais",
  ]),
] as const;
export const dimensions = [
  week,
  ...aging,
  ...paymentAxes,
  ...billingDimensions,
  ...renewal,
  ...books,
  ...pendingAxes,
  contract,
  entry,
  classStatus,
  schedule,
  format,
] as const;
export const ageToday = sql<string>`
  case when event.birth_date is null or event.birth_date>event.day then 'Não informada'
  when age(event.day,event.birth_date)<interval '12 years' then 'Crianças'
  when age(event.day,event.birth_date)<interval '18 years' then 'Adolescentes'
  else 'Adultos' end
`;
export type FactDimension = (typeof dimensions)[number];
export const keys = {
  semana: sql<string>`date_trunc('week',event.day)::date::text`,
  faixa_atraso: sql<string>`case when event.situacao <> 'OVERDUE' then 'Sem atraso' when event.dias <= 30 then '1–30 dias' when event.dias <= 60 then '31–60 dias' when event.dias <= 90 then '61–90 dias' else 'Mais de 90 dias' end`,
  faixa_posicao: sql<string>`case when event.situacao <> 'OVERDUE' then 'Sem atraso' when event.dias <= 7 then '1 a 7 dias' when event.dias < 30 then '8 a 29 dias' else '30 dias ou mais' end`,
  dia: sql<string>`to_char(event.day,'YYYY-MM-DD')`,
  metodo: sql<string>`event.metodo`,
  campanha: sql<string>`event.campanha`,
  contrato_vence_na_virada: sql<string>`event.contrato_vence_na_virada`,
  semestre_alvo: sql<string>`event.semestre_alvo`,
  situacao_rematricula: sql<string>`event.situacao_rematricula`,
  estagio_destino: sql<string>`event.estagio_destino`,
  data_renovacao: sql<string>`coalesce(to_char(event.renewed_on,'YYYY-MM'),'Sem renovação')`,
  semestre: sql<string>`event.semestre`,
  situacao_material: sql<string>`event.situacao_material`,
  grupo: sql<string>`event.grupo`,
  urgencia: sql<string>`event.urgencia`,
  idade_faixa: sql<string>`event.idade_faixa`,
  docente_responsavel: sql<string>`event.docente_responsavel`,
  contrato: sql<string>`event.contrato`,
  entrada: sql<string>`case when date_trunc('month',event.created_at at time zone 'America/Sao_Paulo')=date_trunc('month',event.day::timestamp) then 'Neste mês' else 'Fora deste mês' end`,
  situacao_turma: sql<string>`case when school.matches=0 then ${sql.lit(noClass)} else 'Em turma' end`,
  horario: sql<string>`event.horario`,
  formato: sql<string>`event.formato`,
  mes: sql<string>`to_char(event.day,'YYYY-MM')`,
  ano: sql<string>`to_char(event.day,'YYYY')`,
  turma: sql<string>`school.turma`,
  pagador_contrato: sql<string>`contract_payer.label`,
  semestre_turma: sql<string>`attributes.semestre`,
  professor: sql<string>`attributes.professor`,
  formato_turma: sql<string>`attributes.formato`,
  horario_turma: sql<string>`attributes.horario`,
  estagio_turma: sql<string>`attributes.estagio`,
  trilha_turma: sql<string>`attributes.trilha`,
  estagio: sql<string>`coalesce(school.estagio,${sql.lit(noStage)})`,
  trilha: sql<string>`coalesce(school.trilha,${sql.lit(noTrack)})`,
  faixa_etaria: sql<string>`
    case when student.birth_date is null or school.start_date is null then 'Idade não informada'
    when age(school.start_date,student.birth_date)<interval '12 years' then 'Até 11 anos'
    when age(school.start_date,student.birth_date)<interval '18 years' then '12 a 17 anos'
    else '18 anos ou mais' end
  `,
  tipo_cobranca: sql<string>`event.tipo_cobranca`,
  situacao: sql<string>`event.situacao`,
  pagador: sql<string>`event.pagador`,
  aluno: sql<string>`student.full_name`,
} satisfies Record<FactDimension["name"], RawBuilder<string>>;

// An explicit enrollment fixes the class. A charge has no enrollment and must never fan out.
export function classAtDate(
  day: RawBuilder<Date> = sql<Date>`event.day`,
  scope: "event" | "campaign" = "event",
): RawBuilder<{
  turma: string;
  estagio: string | null;
  trilha: string | null;
  start_date: string | null;
  stage_id: string | null;
  track_id: string | null;
  matches: number;
}> {
  const membership =
    scope === "campaign"
      ? sql`e.id=any(event.enrollment_ids)`
      : sql`event.enrollment_id is null or e.id=event.enrollment_id`;
  const singleStage = scope === "campaign" ? sql`count(distinct stage.id)=1` : sql`count(*)=1`;
  const ambiguousStage =
    scope === "campaign"
      ? sql`when count(distinct stage.id)>1 then ${sql.lit(multipleStages)}`
      : sql``;
  return sql`
    select count(*)::int matches, array_agg(distinct c.id) class_ids,
    case count(distinct c.id) when 0 then ${sql.lit(noClass)} when 1 then min(c.id::text) else ${sql.lit(multipleClasses)} end turma,
    case when count(*)=1 then min(p.start_date) end start_date,
    case when ${singleStage} then min(stage.id::text) end stage_id,
    case when count(*)=1 then min(track.id::text) end track_id,
    case when ${singleStage} then min(stage.internal_code) ${ambiguousStage} end estagio,
    case when count(*)=1 then min(track.name) end trilha
    from "Enrollment" e join "Class" c on c.id=e.class_id and c.deleted_at is null
    join "Semester" p on p.id=c.semester_id and p.deleted_at is null
    left join lateral (
      select (array_agg(progress.stage_id))[1] stage_id from "PedagogicalProgress" progress
      where progress.enrollment_id=e.id and progress.deleted_at is null and progress.start_date<=${day}
        and (progress.end_date is null or progress.end_date>${day}) having count(*)=1
    ) placement on true
    left join "Stage" stage on stage.id=placement.stage_id and stage.deleted_at is null
    left join "Track" track on track.id=stage.track_id and track.deleted_at is null
    where e.student_id=student.id and e.deleted_at is null
    and (${membership})
    and e.entry_date<=${day} and (e.exit_date is null or e.exit_date>${day})
    and e.exit_reason is distinct from 'CORRECTION' and ${day} between p.start_date and p.end_date
  `;
}
