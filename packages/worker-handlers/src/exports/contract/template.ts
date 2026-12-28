import type { previewStudentContract } from "@lazuli/domain";
import model from "./modelo.json" with { type: "json" };

export type Preview = ReturnType<typeof previewStudentContract>;
export const logoUrl = new URL("fisk.png", import.meta.url);
export const title = "CONTRATO DE PRESTAÇÃO DE SERVIÇOS EDUCACIONAIS";
export const subtitle = "UNIDADE: LAGARTO – MÉTODO AUTORIZADO";
export const signatureLabels = ["CONTRATANTE/ALUNO", "CONTRATADA"];
export const footerText = "PRÉVIA PARA CONFERÊNCIA   ·   ";

/** How the paragraph of the monthly amount starts in the draft. */
const MONTHLY_CLAUSE = "§3º - O valor mensal do curso";

function required(value: string | null | undefined): string {
  if (!value?.trim() || /^a conferir$/iu.test(value.trim())) {
    throw new Error("Campo obrigatório ausente no contrato.");
  }
  return value;
}

/** Keep the printed labels paired with their own document, including older single-document records. */
function identity(party: Preview["student"] | null): string[][] {
  if (!party) throw new Error("Confirme os dados do contratante.");
  const primary = party.cpf ? ["CPF", required(party.cpf)] : ["RG", required(party.rg)];
  const secondary = party.cpf && party.rg ? ["RG", required(party.rg)] : null;
  const birthDate = ["NASC.", required(party.birthDate)];
  return [
    ["NOME", required(party.name), "TEL.", required(party.phone)],
    ["ENDEREÇO", required(party.address), ...primary],
    ["CIDADE/UF", required(party.cityState), ...(secondary ?? birthDate)],
    ["EMAIL", required(party.email), ...(secondary ? birthDate : ["", ""])],
  ];
}

function assertExportable(preview: Preview): void {
  if (preview.pending.length > 0) {
    throw new Error(`Preencha os campos do contrato: ${preview.pending.join(", ")}.`);
  }
  if (preview.imageClause !== "included" && preview.imageClause !== "omitted") {
    throw new Error("Confirme a inclusão da cláusula de imagem e voz antes de exportar.");
  }
}

/** Most of a clause is text; the installments of a course agreed by its total may be a table. */
export type ClauseBlock = string | { schedule: string[][] };
function totalBlocks({ text, schedule, rest }: NonNullable<Preview["totalClause"]>): ClauseBlock[] {
  return [
    text,
    ...(schedule ? [{ schedule: [schedule.header, ...schedule.rows] }] : []),
    ...(rest ? [rest] : []),
  ];
}
function monthlyBlocks(preview: Preview, text: string): ClauseBlock[] {
  const isMonthly = text.startsWith(MONTHLY_CLAUSE);
  if (preview.totalClause && isMonthly) return totalBlocks(preview.totalClause);
  if (preview.monthlyClause && isMonthly) return [preview.monthlyClause];
  return [
    text
      .replace("R$ 250,00", required(preview.nominalMonthly))
      .replace("R$ <VALOR_PARCELA_COM_DESCONTO>", required(preview.onTimeMonthly)),
  ];
}

type ContractFields = {
  intro: string;
  contractingParty: string[][];
  student: string[][];
  course: string[][];
  values: string[][];
  dueDate: string;
  observations: string[];
  clauses: { heading: string; paragraphs: ClauseBlock[] }[];
  place: string;
};

export function contractFields(preview: Preview): ContractFields {
  assertExportable(preview);
  const clauses = model.clauses
    .filter(
      ({ heading }) => !heading.startsWith("CLÁUSULA SEXTA") || preview.imageClause !== "omitted",
    )
    .map(({ heading, paragraphs }) => ({
      heading,
      paragraphs: paragraphs.flatMap((text) => monthlyBlocks(preview, text)),
    }));
  return {
    intro: model.intro,
    contractingParty: identity(preview.contractingParty),
    student: identity(preview.student),
    course: [
      ["ESTÁGIO(S)", "TURMA"],
      [preview.stages, required(preview.classLabel)],
    ],

    values: [
      ["(RE)MATRÍCULA", "CURSO", "MATERIAL"],
      [
        required(preview.enrollmentFee),
        `INTEGRAL: ${required(preview.tuition?.total)}`,
        `INTEGRAL: ${required(preview.material?.total)}`,
      ],
      [
        "",
        `PAGAMENTO: ${required(preview.tuition?.payment)}`,
        `PAGAMENTO: ${required(preview.material?.payment)}`,
      ],
    ],

    dueDate: `* DATA DE VENCIMENTO: ${required(preview.firstTuitionDueDate)}`,
    observations: (preview.observations || "SEM OBSERVAÇÕES").split(/\r\n?|\n/u),
    clauses,
    place: `Lagarto, ${required(preview.issuedOn)}.`,
  };
}

export type TableLabels = "side" | "top" | "values";

export function contractCellParts(
  text: string,
  { labels, row, column }: { labels: TableLabels; row: number; column: number },
): { label: string; value: string } {
  if (labels === "side" ? column % 2 === 0 : row === 0) return { label: text, value: "" };
  const prefix = labels === "values" ? (/^(?:INTEGRAL|PAGAMENTO): /u.exec(text)?.[0] ?? "") : "";
  return { label: prefix, value: text.slice(prefix.length) };
}
