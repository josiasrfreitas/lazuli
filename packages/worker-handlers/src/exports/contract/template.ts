import type { previewStudentContract } from "@lazuli/domain";
import model from "./modelo.json" with { type: "json" };

export type Preview = ReturnType<typeof previewStudentContract>;
export const logoUrl = new URL("fisk.png", import.meta.url);
export const title = "CONTRATO DE PRESTAÇÃO DE SERVIÇOS EDUCACIONAIS";
export const subtitle = "UNIDADE: LAGARTO – MÉTODO AUTORIZADO";
export const signatureLabels = ["CONTRATANTE/ALUNO", "CONTRATADA"];
export const footerText = "PRÉVIA PARA CONFERÊNCIA   ·   ";

function required(value: string | null | undefined): string {
  if (!value?.trim() || /^a conferir$/iu.test(value.trim())) {
    throw new Error("Campo obrigatório ausente no contrato.");
  }
  return value;
}

/** The contracting party shows the RG and moves the birth date to the last row. */
function identity(party: Preview["student"] | null, rg?: string | null): string[][] {
  const withRg = rg !== undefined;
  const rows = [
    ["NOME", required(party?.name), "TEL.", required(party?.phone)],
    ["ENDEREÇO", required(party?.address), "CPF", required(party?.cpf)],
    ["CIDADE/UF", required(party?.cityState), ...identityThirdRow(party, rg)],
    [
      "EMAIL",
      required(party?.email),
      ...(withRg ? ["NASC.", required(party?.birthDate)] : ["", ""]),
    ],
  ];
  return rows;
}

function identityThirdRow(
  party: Preview["student"] | null,
  rg: string | null | undefined,
): [string, string] {
  return rg === undefined ? ["NASC.", required(party?.birthDate)] : ["RG", required(rg)];
}

function assertExportable(preview: Preview): void {
  if (preview.pending.length > 0) {
    throw new Error(`Preencha os campos do contrato: ${preview.pending.join(", ")}.`);
  }
  if (preview.imageClause !== "included" && preview.imageClause !== "omitted") {
    throw new Error("Confirme a inclusão da cláusula de imagem e voz antes de exportar.");
  }
}

type ContractFields = {
  intro: string;
  contractingParty: string[][];
  student: string[][];
  course: string[][];
  values: string[][];
  dueDate: string;
  observations: string[];
  clauses: { heading: string; paragraphs: string[] }[];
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
      paragraphs: paragraphs.map((text) =>
        text
          .replace("R$ 250,00", required(preview.nominalMonthly))
          .replace("R$ <VALOR_PARCELA_COM_DESCONTO>", required(preview.onTimeMonthly)),
      ),
    }));
  return {
    intro: model.intro,
    contractingParty: identity(preview.contractingParty, preview.contractingParty?.rg ?? null),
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
