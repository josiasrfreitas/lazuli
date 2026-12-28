import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CONTRACT_PREVIEW_PDF_WORKFLOW } from "@lazuli/job-contracts";
import pdfmake, { type Content, type TableCell, type Size } from "pdfmake";
import type { TDocumentDefinitions, TDocumentInformation } from "pdfmake/interfaces";
import {
  contractFields,
  contractCellParts,
  type TableLabels,
  footerText,
  logoUrl,
  signatureLabels,
  subtitle,
  title,
  type Preview,
} from "./template.js";

// The OFL-1.1 font files and their license ship with @fontsource/eb-garamond.
const normal = fileURLToPath(
  import.meta.resolve("@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff"),
);
const bold = fileURLToPath(
  import.meta.resolve("@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff"),
);

pdfmake.setFonts({ "EB Garamond": { normal, bold } });
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((path) => [normal, bold].includes(path));

type Margins = [number, number, number, number];

/** Sizes in points; the layout reproduces the school's printed A4 contract. */
const LAYOUT = {
  cellSize: 9,
  clauseHeadingSize: 12,
  bodySize: 11,
  footerSize: 8,
  ruleWidth: 0.5,
  cellPadding: 3.5,
  logoWidth: 110,
} as const;
const COLUMNS = {
  identity: Object.values({ label: 65, value: "*", side: 39, sideValue: 155 }) as Size[],
  course: Object.values({ stages: 232, classLabel: "*" }) as Size[],
  values: Object.values({ enrollment: 115, tuition: "*", material: "*" }) as Size[],
  notes: Object.values({ label: 98, text: "*" }) as Size[],
  schedule: Object.values({ place: 80, amount: 120, due: 120 }) as Size[],
};

function margin({
  top = 0,
  bottom = 0,
  side = 0,
}: {
  top?: number;
  bottom?: number;
  side?: number;
}): Margins {
  return [side, top, side, bottom];
}

const PAGE_MARGINS = margin({ side: 51.4, top: 45, bottom: 42.5 });

const halfPoint = (): number => LAYOUT.ruleWidth;
const padding = (): number => LAYOUT.cellPadding;
function table(
  widths: Size[],
  {
    rows,
    labels = "side",
    headed = false,
  }: { rows: TableCell[][]; labels?: TableLabels; headed?: boolean },
): Content {
  const body = rows.map((cells, row) =>
    cells.map((cell, column) => {
      if (typeof cell !== "string") return cell;
      const { label, value } = contractCellParts(cell, { labels, row, column });
      return label ? { text: [{ text: label, bold: true }, value] } : value;
    }),
  );
  return {
    fontSize: LAYOUT.cellSize,
    table: {
      widths,
      body,
      ...(headed && { headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true }),
    },
    layout: {
      hLineWidth: halfPoint,
      vLineWidth: halfPoint,
      paddingTop: padding,
      paddingBottom: padding,
      paddingLeft: padding,
      paddingRight: padding,
    },
  };
}

function heading(text: string, clause = false): Content {
  return {
    text,
    bold: true,
    ...(clause ? { fontSize: LAYOUT.clauseHeadingSize } : {}),
    headlineLevel: 1,
    margin: clause ? margin({ top: 12, bottom: 2 }) : margin({ top: 9, bottom: 4 }),
  };
}

function prose(text: string): Content {
  return {
    text: text
      .split(/(LAGARTO – SERGIPE)/u)
      .map((part) => ({ text: part, bold: part === "LAGARTO – SERGIPE" })),
    alignment: "justify",
    marginBottom: 2,
  };
}

/** Its header comes again on the next page, and no line is cut in two. */
const scheduleTable = (rows: string[][]): Content => ({
  stack: [table(COLUMNS.schedule, { rows, labels: "top", headed: true })],
  margin: margin({ top: 2, bottom: 6 }),
});

function signatures(place: string): Content {
  return {
    unbreakable: true,
    bold: true,
    stack: [
      { text: place, alignment: "right", margin: margin({ top: 8, bottom: 27 }) },
      {
        columns: signatureLabels.map((label) => ({
          stack: [
            { canvas: [{ type: "line" as const, x1: 0, x2: 240, y1: 0, y2: 0, lineWidth: 0.5 }] },
            { text: label, alignment: "center" as const, fontSize: LAYOUT.cellSize, marginTop: 4 },
          ],
        })),
        columnGap: 10,
      },
    ],
  };
}

// The artifact ID follows one generation request through Hatchet and download.
// Keywords expose it in readers that do not display custom PDF properties.
function metadata(requestId: string): TDocumentInformation & Record<string, string> {
  return {
    title: "Prévia do contrato de prestação de serviços educacionais",
    author: "Lazuli",
    creator: "Lazuli",
    producer: "Lazuli",
    RequestId: requestId,
    Operation: CONTRACT_PREVIEW_PDF_WORKFLOW,
    keywords: `RequestId=${requestId}, Operation=${CONTRACT_PREVIEW_PDF_WORKFLOW}`,
  };
}

function letterhead(image: string): Content {
  return {
    columns: [
      { image: "data:image/png;base64," + image, width: LAYOUT.logoWidth },
      {
        stack: [
          { text: title, fontSize: LAYOUT.clauseHeadingSize, marginBottom: 4 },
          { text: subtitle, fontSize: LAYOUT.bodySize },
        ],
        bold: true,
        marginTop: 13,
      },
    ],
    columnGap: 9,
    marginBottom: 6,
  };
}

function contractContent(preview: Preview, image: string): Content[] {
  const fields = contractFields(preview);
  return [
    letterhead(image),
    prose(fields.intro),
    heading("CONTRATANTE"),
    table(COLUMNS.identity, { rows: fields.contractingParty }),
    heading("ALUNO (A)"),
    table(COLUMNS.identity, { rows: fields.student }),
    heading("CURSO / VALORES"),
    table(COLUMNS.course, { rows: fields.course, labels: "top" }),
    { stack: [table(COLUMNS.values, { rows: fields.values, labels: "values" })], marginTop: 7 },
    {
      text: fields.dueDate,
      bold: true,
      fontSize: LAYOUT.cellSize,
      margin: margin({ top: 6, bottom: 6 }),
    },
    table(COLUMNS.notes, {
      rows: [["OBSERVAÇÕES", { text: fields.observations.join("\n"), alignment: "justify" }]],
    }),
    ...fields.clauses.flatMap((clause) => [
      heading(clause.heading, true),
      ...clause.paragraphs.map((block) =>
        typeof block === "string" ? prose(block) : scheduleTable(block.schedule),
      ),
    ]),
    signatures(fields.place),
  ];
}

function contractDefinition(
  preview: Preview,
  { image, requestId }: { image: string; requestId: string },
): TDocumentDefinitions {
  return {
    pageSize: "A4",
    pageMargins: PAGE_MARGINS,
    defaultStyle: { font: "EB Garamond", fontSize: LAYOUT.bodySize, lineHeight: 1.1 },
    info: metadata(requestId),
    footer: (page) => ({
      text: footerText + page,
      alignment: "center",
      fontSize: LAYOUT.footerSize,
      color: "#777777",
      marginTop: 12,
    }),
    pageBreakBefore: (node, queries) =>
      node.headlineLevel === 1 && queries.getFollowingNodesOnPage().length === 0,
    content: contractContent(preview, image),
  };
}

export async function studentContractPdf(preview: Preview, requestId: string): Promise<Buffer> {
  const image = await readFile(logoUrl, "base64");
  return pdfmake.createPdf(contractDefinition(preview, { image, requestId })).getBuffer();
}
