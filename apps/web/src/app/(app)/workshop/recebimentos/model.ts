import {
  cardFeeQuote,
  type CardFeeBearer,
  quoteSettlement,
  settlementInterestDetails,
  type SettlementInput,
  type SettlementQuote,
} from "@lazuli/domain";

/** Synthetic charges. Every amount on screen comes from the real domain calculators. */

export const TODAY = "2026-12-15";
export const DIRECTION_IDS = ["lista", "recibo", "perguntas"] as const;
export type Direction = (typeof DIRECTION_IDS)[number];
export const DIRECTIONS: Record<Direction, string> = {
  lista: "A · Lista única",
  recibo: "B · Lista e recibo",
  perguntas: "C · Duas perguntas",
};
export const COUNT_IDS = ["1", "2", "5", "12"] as const;
export type Count = (typeof COUNT_IDS)[number];
export const SCENARIO_IDS = [
  "atraso",
  "em-dia",
  "cartao",
  "combinada",
  "mista",
  "parcial",
  "terceiro",
] as const;
export type Scenario = (typeof SCENARIO_IDS)[number];
export const SCENARIOS: Record<Scenario, string> = {
  atraso: "Em atraso",
  "em-dia": "Em dia",
  cartao: "Cartão com taxa",
  combinada: "Taxa já combinada",
  mista: "Livro e mensalidade no cartão",
  parcial: "Parcial",
  terceiro: "Pix de terceiro",
};

export type Charge = {
  id: string;
  payer: string;
  student: string;
  origin: "TUITION" | "MATERIAL";
  label: string;
  dueDate: string;
  nominalCents: number;
  payments?: { date: string; amountCents: number }[];
  postedInterestCents?: number;
  /** Agreed when the receivable was planned, before the fee moved to the payment. */
  agreedFee?: { pct: number; times: number };
};

const FRANCIELE = "Franciele do Nascimento Jesus";
const LORENNA = "Lorenna Barbosa Paixão";
const ADRYAN = "Adryan do Nascimento Correa Santos";
const ALICE = "Alice do Nascimento Correa Santos";
const AYLA = "Ayla Lorenna Barbosa Paixão";
const TUITION_CENTS = 25_000;
const MONTHLY_PCT = 3;
const PUNCTUALITY_PCT = 10;
const NOVEMBER_25 = "2026-11-25";
const ADRYAN_BOOK_ID = "adryan-livro";
const ALICE_BOOK_ID = "alice-livro-1";
const LATE_SEQUENCES = ["05", "06", "07", "08", "09", "10"];

const tuition = (
  id: string,
  charge: Pick<Charge, "payer" | "student" | "label" | "dueDate"> & Partial<Charge>,
): Charge => ({ id, origin: "TUITION", nominalCents: TUITION_CENTS, ...charge });

const ADRYAN_BOOK: Charge = {
  id: ADRYAN_BOOK_ID,
  payer: FRANCIELE,
  student: ADRYAN,
  origin: "MATERIAL",
  label: "Livro American English 2",
  dueDate: "2026-12-10",
  nominalCents: 73_440,
};

const CHARGES: Charge[] = [
  tuition("adryan-1", {
    payer: FRANCIELE,
    student: ADRYAN,
    label: "Mensalidade 1/4",
    dueDate: "2026-10-25",
    payments: [{ date: "2026-12-03", amountCents: 3975 }],
    postedInterestCents: 975,
  }),
  tuition("ayla-4", {
    payer: LORENNA,
    student: AYLA,
    label: "Mensalidade 4/12",
    dueDate: "2026-05-25",
    payments: [{ date: "2026-12-03", amountCents: 8800 }],
    postedInterestCents: 4800,
  }),
  tuition("adryan-2", {
    payer: FRANCIELE,
    student: ADRYAN,
    label: "Mensalidade 2/4",
    dueDate: NOVEMBER_25,
  }),
  tuition("alice-3", {
    payer: FRANCIELE,
    student: ALICE,
    label: "Mensalidade 3/12",
    dueDate: NOVEMBER_25,
  }),
  ADRYAN_BOOK,
  tuition("alice-2", {
    payer: FRANCIELE,
    student: ALICE,
    label: "Mensalidade 2/12",
    dueDate: "2026-10-25",
  }),
  ...LATE_SEQUENCES.map((sequence) =>
    tuition(`ayla-${sequence}`, {
      payer: LORENNA,
      student: AYLA,
      label: `Mensalidade ${Number(sequence)}/12`,
      dueDate: `2026-${String(Number(sequence) + 1).padStart(2, "0")}-25`,
    }),
  ),
  tuition("adryan-3", {
    payer: FRANCIELE,
    student: ADRYAN,
    label: "Mensalidade 3/4",
    dueDate: "2026-12-25",
  }),
  tuition("alice-4", {
    payer: FRANCIELE,
    student: ALICE,
    label: "Mensalidade 4/12",
    dueDate: "2026-12-25",
  }),
  {
    id: ALICE_BOOK_ID,
    payer: FRANCIELE,
    student: ALICE,
    origin: "MATERIAL",
    label: "Livro Everybody Up 3 · 1/2",
    dueDate: "2026-12-15",
    nominalCents: 33_210,
  },
  {
    id: "alice-livro-2",
    payer: FRANCIELE,
    student: ALICE,
    origin: "MATERIAL",
    label: "Livro Everybody Up 3 · 2/2",
    dueDate: "2027-01-15",
    nominalCents: 33_210,
  },
  tuition("adryan-4", {
    payer: FRANCIELE,
    student: ADRYAN,
    label: "Mensalidade 4/4",
    dueDate: "2027-01-25",
  }),
];

const FIRST_BY_SCENARIO: Partial<Record<Scenario, string[]>> = {
  "em-dia": ["adryan-3", "alice-4", ALICE_BOOK_ID, "adryan-4", "alice-livro-2"],
  cartao: [ADRYAN_BOOK_ID, ALICE_BOOK_ID],
  combinada: [ADRYAN_BOOK_ID, ALICE_BOOK_ID],
  mista: [ADRYAN_BOOK_ID, "adryan-3", "adryan-4"],
};

export function openCharges(scenario: Scenario): Charge[] {
  const first = FIRST_BY_SCENARIO[scenario] ?? [];
  const all =
    scenario === "combinada"
      ? CHARGES.map((charge) =>
          charge.id === ADRYAN_BOOK.id ? { ...charge, agreedFee: { pct: 8, times: 4 } } : charge,
        )
      : CHARGES;
  return [
    ...first.flatMap((id) => all.filter((charge) => charge.id === id)),
    ...all.filter((charge) => !first.includes(charge.id)),
  ];
}

export const overdue = (charge: Charge): boolean => charge.dueDate < TODAY;
export const negotiable = (): Charge[] => CHARGES.filter((charge) => overdue(charge));

function settlement(
  charge: Charge,
  { date, receivedCents }: { date: string; receivedCents?: number | undefined },
): SettlementInput {
  const contract = charge.origin === "TUITION";
  return {
    nominalCents: charge.nominalCents,
    terms: {
      dueDate: charge.dueDate,
      monthlyPct: contract ? MONTHLY_PCT : 0,
      discountPct: contract ? PUNCTUALITY_PCT : 0,
    },
    payments: charge.payments ?? [],
    principalAdjustments: [],
    postedInterestCents: charge.postedInterestCents ?? 0,
    effectiveDate: date,
    receivedCents,
  };
}

export type Line = {
  charge: Charge;
  quote: SettlementQuote;
  details: ReturnType<typeof settlementInterestDetails>;
  invalid: boolean;
};

/** `null` is an emptied field; `undefined` means nobody changed the suggested amount. */
export function quoteLine(
  charge: Charge,
  { date, amount }: { date: string; amount: number | null | undefined },
): Line {
  const full = quoteSettlement(settlement(charge, { date }));
  const invalid =
    amount === null || (amount !== undefined && (amount <= 0 || amount > full.settlementCents));
  const receivedCents = amount === undefined || amount === null ? undefined : amount;
  return {
    charge,
    quote: invalid ? full : quoteSettlement(settlement(charge, { date, receivedCents })),
    details: settlementInterestDetails(settlement(charge, { date })),
    invalid,
  };
}

/** Example rates, in the shape of Ajustes → Livros → taxa por parcela no cartão. */
const CARD_RATES: Record<number, number> = {
  1: 4,
  2: 6,
  3: 7,
  4: 8,
  5: 9,
  6: 10,
  7: 11,
  8: 11.5,
  9: 12,
  10: 12.5,
  11: 13,
  12: 13.5,
};
export const MAX_CARD_TIMES = 12;
export const configuredRate = (times: number): number => CARD_RATES[times] ?? 0;

/** One card swipe per receipt. Only books carry the fee. */
export function cardFee(
  lines: Line[],
  { pct, bearer }: { pct: number; bearer: CardFeeBearer },
): { baseCents: number; feeCents: number } {
  const baseCents = lines
    .filter((line) => line.charge.origin === "MATERIAL")
    .reduce((sum, line) => sum + (line.invalid ? 0 : line.quote.receivedCents), 0);
  return {
    baseCents,
    feeCents: cardFeeQuote({ priceCents: baseCents, cardFeePct: pct, bearer }).feeCents,
  };
}

export const METHODS = [
  { code: "PIX", name: "Pix" },
  { code: "CASH", name: "Dinheiro" },
  { code: "DEBIT", name: "Débito" },
  { code: "CREDIT", name: "Crédito" },
  { code: "RECURRING_CREDIT", name: "Recorrente" },
] as const;
