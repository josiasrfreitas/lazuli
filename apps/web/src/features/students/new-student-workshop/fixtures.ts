import type { Address, Book, DocumentId, Draft, Person } from "./model";
import { splitBook, withAmount } from "./model";

/** Fictitious people, classes and prices: no record here exists in the school. */

export const SCENARIOS = [
  "menor",
  "adulto",
  "vazio",
  "nivelamento",
  "sem-estagio",
  "dois-livros",
  "tres-livros",
  "cinco-livros",
  "anexos",
  "bolsa-parcial",
  "bolsa-integral",
  "erros",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

export const SCENARIO_LABEL: Record<Scenario, string> = {
  menor: "Aluna menor, livro em 3 parcelas",
  adulto: "Adulto vindo de um lead",
  vazio: "Cadastro em branco",
  nivelamento: "Nivelamento pendente",
  "sem-estagio": "Sem estágio e sem livro",
  "dois-livros": "Dois livros parcelados",
  "tres-livros": "Três livros parcelados",
  "cinco-livros": "Cinco livros parcelados",
  anexos: "Quatro anexos avulsos",
  "bolsa-parcial": "Bolsa parcial",
  "bolsa-integral": "Bolsa integral",
  erros: "Erros de validação",
};

export const STAGES = [
  { id: "ess1", label: "Essentials 1", code: "ESS1", priceCents: 73440, track: "Adultos" },
  { id: "ess2", label: "Essentials 2", code: "ESS2", priceCents: 73440, track: "Adultos" },
  { id: "ess3", label: "Essentials 3", code: "ESS3", priceCents: 73440, track: "Adultos" },
  {
    id: "int1",
    label: "Intermediate Conversation 1",
    code: "INT1",
    priceCents: 81250,
    track: "Adultos",
  },
  {
    id: "int2",
    label: "Intermediate Conversation 2",
    code: "INT2",
    priceCents: 81250,
    track: "Adultos",
  },
  { id: "adv1", label: "Advanced Fluency 1", code: "ADV1", priceCents: 89900, track: "Adultos" },
  {
    id: "teen2",
    label: "Teens Explorer 2",
    code: "TEX2",
    priceCents: 68900,
    track: "Adolescentes",
  },
  { id: "teen", label: "Teens Explorer 3", code: "TEX3", priceCents: 68900, track: "Adolescentes" },
  {
    id: "teen4",
    label: "Teens Explorer 4",
    code: "TEX4",
    priceCents: 68900,
    track: "Adolescentes",
  },
  { id: "kids1", label: "Kids Adventure 1", code: "KID1", priceCents: 59000, track: "Crianças" },
  { id: "kids2", label: "Kids Adventure 2", code: "KID2", priceCents: 59000, track: "Crianças" },
  { id: "bus", label: "Business English", code: "BUS1", priceCents: 94500, track: "Cursos livres" },
] as const;

export const stageOf = (id: string | null): (typeof STAGES)[number] | undefined =>
  STAGES.find((stage) => stage.id === id);

export const METHODS = [
  { id: "later", label: "Definir no pagamento" },
  { id: "pix", label: "Pix" },
  { id: "boleto", label: "Boleto" },
  { id: "credit", label: "Cartão de crédito" },
  { id: "debit", label: "Cartão de débito" },
  { id: "cash", label: "Dinheiro" },
] as const;

export const DOCUMENT_TITLES: Record<DocumentId, { title: string; detail: string; file: string }> =
  {
    student: {
      title: "RG ou CIN do aluno",
      detail: "Preenche CPF, RG e nascimento",
      file: "rg-aluno-frente-verso.jpg",
    },
    guardian: {
      title: "RG ou CIN do responsável",
      detail: "Frente e verso",
      file: "cin-responsavel.pdf",
    },
    residence: {
      title: "Comprovante de residência",
      detail: "Conta dos últimos 3 meses",
      file: "conta-de-luz-novembro.pdf",
    },
    photo: { title: "Foto do aluno", detail: "Rosto visível, boa luz", file: "foto.jpg" },
  };

/** The file that arrives when something is sent, by document. */
export const DOCUMENT_FILES: Record<string, string> = Object.fromEntries(
  Object.entries(DOCUMENT_TITLES).map(([id, { file }]) => [id, file]),
);

const EMPTY_PERSON: Person = { name: "", birth: "", cpf: "", rg: "", phone: "", email: "" };
const EMPTY_ADDRESS: Address = {
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  postalCode: "",
};

const MARINA: Person = {
  name: "Marina Albuquerque de Vasconcelos Prado",
  birth: "22/08/2012",
  cpf: "390.533.447-05",
  rg: "52.318.904-7",
  phone: "(11) 98123-4410",
  email: "marina.prado@exemplo.com",
};
const LUCIANA: Person = {
  name: "Luciana Albuquerque de Vasconcelos",
  birth: "14/03/1984",
  cpf: "168.995.350-09",
  rg: "28.447.016-2",
  phone: "(11) 99740-2256",
  email: "luciana.vasconcelos@exemplo.com",
};
const OTAVIO: Person = {
  name: "Otávio Henrique Figueiredo Sampaio",
  birth: "05/11/1991",
  cpf: "529.982.247-25",
  rg: "49.232.141-3",
  phone: "(11) 98765-4321",
  email: "otavio.sampaio@exemplo.com",
};

const ACACIAS: Address = {
  street: "Rua Doutor Alcides de Campos Barreto",
  number: "",
  complement: "",
  neighborhood: "Jardim das Acácias",
  city: "São Bernardo do Campo",
  state: "SP",
  postalCode: "09750-220",
};
const IPES: Address = {
  street: "Avenida dos Ipês-Amarelos",
  number: "",
  complement: "",
  neighborhood: "Vila Esperança",
  city: "Santo André",
  state: "SP",
  postalCode: "09180-115",
};
export const ADDRESSES: readonly Address[] = [ACACIAS, IPES];
const HOME: Address = { ...ACACIAS, number: "1284", complement: "Bloco B, apto 72" };

export const LEADS: { id: string; person: Person; origin: string }[] = [
  { id: "otavio", person: OTAVIO, origin: "Contato em 02/12/2026 pelo Instagram" },
  {
    id: "olivia",
    person: {
      ...EMPTY_PERSON,
      name: "Olívia Martins Cavalcanti",
      birth: "19/02/1998",
      phone: "(11) 97222-1830",
      email: "olivia.cavalcanti@exemplo.com",
    },
    origin: "Indicação de aluno em 09/12/2026",
  },
  { id: "marina", person: MARINA, origin: "Visita à escola em 27/11/2026" },
];

const FIRST_DUE = "15/01/2027";

export function newBook(
  stageId: string | null,
  { count = 1, firstDue = FIRST_DUE, id = stageId ?? "novo" } = {},
): Book {
  const book: Book = {
    id,
    stageId,
    priceCents: stageOf(stageId)?.priceCents ?? 0,
    scholarshipPct: "",
    lines: [],
  };
  return { ...book, lines: splitBook(book, count, firstDue) };
}

const BASE: Draft = {
  student: EMPTY_PERSON,
  lead: null,
  guardian: EMPTY_PERSON,
  address: EMPTY_ADDRESS,
  stageId: null,
  placement: null,
  entry: "CURRENT",
  scheduleType: "REGULAR",
  format: "IN_PERSON",
  teacher: null,
  classId: "",
  payerMode: "student",
  payer: EMPTY_PERSON,
  term: {
    start: "15/12/2026",
    end: "15/12/2027",
    agreed: "15/12/2026",
    firstDue: FIRST_DUE,
  },
  tuition: {
    cents: 25_000,
    count: "12",
    onTimePct: "10",
    scholarship: "none",
    pct: "",
    agreement: "",
  },
  books: [],
  documents: {
    student: { status: "missing" },
    guardian: { status: "missing" },
    residence: { status: "missing" },
    photo: { status: "missing" },
  },
  extras: [],
};

/** A term of study with several books, one semester after the other. */
function manyBooks(count: number): Book[] {
  return [
    newBook("ess1", { count: 3 }),
    newBook("ess2", { count: 4, firstDue: "15/07/2027" }),
    newBook("ess3", { count: 3, firstDue: "15/01/2028" }),
    newBook("int1", { count: 6, firstDue: "15/07/2028" }),
    newBook("int2", { firstDue: "15/01/2029" }),
  ].slice(0, count);
}

const EXTRAS = [
  { id: "extra-historico", title: "Histórico escolar do último ano", file: "historico-2026.pdf" },
  { id: "extra-convenio", title: "Carta do convênio da empresa", file: "carta-convenio.pdf" },
  { id: "extra-laudo", title: "Laudo para atendimento adaptado", file: "laudo.pdf" },
  { id: "extra-autorizacao", title: "Autorização de saída", file: undefined },
];

const sent = (id: DocumentId): Draft["documents"][string] => ({
  status: "sent",
  file: DOCUMENT_TITLES[id].file,
});

function minorDraft(): Draft {
  return {
    ...BASE,
    student: MARINA,
    guardian: LUCIANA,
    address: HOME,
    stageId: "ess1",
    classId: "ess1-seg",
    payerMode: "guardian",
    books: [newBook("ess1", { count: 3 })],
    documents: { ...BASE.documents, student: sent("student"), guardian: sent("guardian") },
  };
}

function adultDraft(): Draft {
  return {
    ...BASE,
    student: OTAVIO,
    lead: LEADS[0]!.origin,
    address: HOME,
    stageId: "int1",
    classId: "int1-ter",
    books: [newBook("int1")],
    documents: { ...BASE.documents, student: sent("student") },
  };
}

export function scenarioDraft(scenario: Scenario): Draft {
  const minor = minorDraft();
  const drafts: Record<Scenario, () => Draft> = {
    menor: () => minor,
    adulto: adultDraft,
    vazio: () => BASE,
    nivelamento: () => ({
      ...adultDraft(),
      stageId: null,
      classId: "",
      books: [],
      placement: { date: "18/12/2026", time: "15:00", teacher: "Rafael Monteiro" },
    }),
    "sem-estagio": () => ({ ...adultDraft(), stageId: null, classId: "", books: [] }),
    "dois-livros": () => ({ ...minor, books: manyBooks(2) }),
    "tres-livros": () => ({ ...minor, books: manyBooks(3) }),
    "cinco-livros": () => ({ ...minor, books: manyBooks(5) }),
    anexos: () => ({
      ...minor,
      extras: EXTRAS.map(({ id, title }) => ({ id, title })),
      documents: {
        ...minor.documents,
        ...Object.fromEntries(
          EXTRAS.map(({ id, file }) => [
            id,
            file ? { status: "sent" as const, file } : { status: "missing" as const },
          ]),
        ),
      },
    }),
    "bolsa-parcial": () => ({
      ...minor,
      tuition: {
        ...BASE.tuition,
        scholarship: "partial",
        pct: "50",
        agreement:
          "Convênio com a Metalúrgica São Caetano: metade da mensalidade, revisada a cada semestre.",
      },
    }),
    "bolsa-integral": () => ({
      ...minor,
      tuition: {
        ...BASE.tuition,
        scholarship: "full",
        agreement:
          "Bolsa social 2027, aprovada pela direção em 10/12/2026. Material por conta da família.",
      },
    }),
    erros: () => ({
      ...minor,
      student: { ...MARINA, cpf: "" },
      guardian: { ...EMPTY_PERSON, email: LUCIANA.email },
      tuition: { ...BASE.tuition, cents: null, scholarship: "partial", pct: "0" },
      books: minor.books.map((book) => ({
        ...book,
        lines: withAmount(book, 0, 80_000),
      })),
    }),
  };
  return drafts[scenario]();
}

type Weekday = "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY";
export type ClassFixture = {
  id: string;
  /** When the class started; tells apart two classes equal in everything else. */
  since: string;
  stageId: string;
  stageName: string;
  teacherId: string;
  teacherName: string;
  scheduleType: Draft["scheduleType"];
  format: Draft["format"];
  enrolled: number;
  future: boolean;
  slots: { weekday: Weekday; startTime: string; endTime: string }[];
};

function classFixture(
  id: string,
  teacherName: string,
  schedule: { days: Weekday[]; startTime: string; endTime: string },
  extra: Partial<ClassFixture> = {},
): ClassFixture {
  const stageId = id.split("-")[0] ?? "";
  const stage = stageOf(stageId);
  return {
    id,
    since: "03/08/2026",
    stageId,
    stageName: stage?.label ?? "PPT",
    teacherId: teacherName,
    teacherName,
    scheduleType: "REGULAR",
    format: "IN_PERSON",
    enrolled: 6,
    future: false,
    slots: schedule.days.map((weekday) => ({
      weekday,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
    })),
    ...extra,
  };
}

function stageClasses(stageId: string): ClassFixture[] {
  const c = (
    suffix: string,
    ...rest: [string, Parameters<typeof classFixture>[2], Partial<ClassFixture>?]
  ): ClassFixture => classFixture(`${stageId}-${suffix}`, ...rest);
  return [
    c(
      "seg",
      "Camila Duarte",
      { days: ["MONDAY", "WEDNESDAY"], startTime: "14:00", endTime: "15:30" },
      { enrolled: 7 },
    ),
    c(
      "seg2",
      "Camila Duarte",
      { days: ["MONDAY", "WEDNESDAY"], startTime: "14:00", endTime: "15:30" },
      { enrolled: 3, since: "12/10/2026" },
    ),
    c(
      "ter",
      "Rafael Monteiro",
      { days: ["TUESDAY", "THURSDAY"], startTime: "14:00", endTime: "15:30" },
      { enrolled: 4 },
    ),
    c(
      "noi",
      "Maria Eduarda Nogueira",
      { days: ["MONDAY", "WEDNESDAY"], startTime: "19:00", endTime: "20:30" },
      { enrolled: 9 },
    ),
    c(
      "qui",
      "Rafael Monteiro",
      { days: ["TUESDAY", "THURSDAY"], startTime: "19:00", endTime: "20:30" },
      { enrolled: 5 },
    ),
    c(
      "sex",
      "Beatriz Antunes",
      { days: ["FRIDAY"], startTime: "16:00", endTime: "19:00" },
      { enrolled: 3 },
    ),
    c(
      "sab",
      "Camila Duarte",
      { days: ["SATURDAY"], startTime: "09:00", endTime: "12:00" },
      { enrolled: 8 },
    ),
    c(
      "onl",
      "Beatriz Antunes",
      { days: ["TUESDAY", "THURSDAY"], startTime: "20:00", endTime: "21:30" },
      { enrolled: 6, format: "ONLINE" },
    ),
    c(
      "vip",
      "Maria Eduarda Nogueira",
      { days: ["FRIDAY"], startTime: "10:00", endTime: "11:30" },
      { enrolled: 1, scheduleType: "VIP" },
    ),
  ];
}

export const CLASSES: ClassFixture[] = STAGES.flatMap((stage) => stageClasses(stage.id));

const DAY_SHORT: Record<Weekday, string> = {
  MONDAY: "seg",
  TUESDAY: "ter",
  WEDNESDAY: "qua",
  THURSDAY: "qui",
  FRIDAY: "sex",
  SATURDAY: "sáb",
};

export function scheduleLabel(choice: ClassFixture): string {
  const first = choice.slots[0];
  const days = choice.slots.map((slot) => DAY_SHORT[slot.weekday]).join(" e ");
  return first ? `${days}, ${first.startTime}–${first.endTime}` : "Sem horário fixo";
}

/** Words that tell a class from its twin: same stage, schedule and teacher. Empty without one. */
export function twinMark(choice: ClassFixture): string {
  const same = CLASSES.filter(
    (item) =>
      item.stageId === choice.stageId &&
      item.teacherId === choice.teacherId &&
      scheduleLabel(item) === scheduleLabel(choice),
  );
  return same.length > 1 ? `Iniciada em ${choice.since}` : "";
}

export function visibleClasses(draft: Draft): ClassFixture[] {
  return CLASSES.filter(
    (choice) =>
      choice.stageId === draft.stageId &&
      choice.scheduleType === draft.scheduleType &&
      choice.format === draft.format &&
      (!draft.teacher || choice.teacherId === draft.teacher),
  );
}
