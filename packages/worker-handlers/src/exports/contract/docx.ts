import { readFile } from "node:fs/promises";
import { CONTRACT_PREVIEW_DOCX_WORKFLOW as OPERATION } from "@lazuli/job-contracts";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import {
  contractFields,
  contractCellParts,
  type TableLabels,
  logoUrl,
  title,
  subtitle,
  signatureLabels,
  footerText,
  type Preview,
} from "./template.js";

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

type Fields = ReturnType<typeof contractFields>;
type Cell = string | Paragraph[];

/** Sizes in half-points, as Word stores them. */
const TEXT_SIZE = 22;
const SMALL_TEXT_SIZE = 18;
const TITLE_SIZE = 24;
const DEFAULT_HEADING_SPACING = { before: 180, after: 80 };
const CLAUSE_HEADING_SPACING = { before: 240, after: 30 };

/** Column widths in twentieths of a point; every full-width table adds up to 9850. */
const IDENTITY_COLUMNS = Object.values({ label: 1460, value: 4200, side: 920, sideValue: 3270 });
const LETTERHEAD_COLUMNS = Object.values({ logo: 2370, title: 7480 });
const COURSE_COLUMNS = Object.values({ stages: 4800, classLabel: 5050 });
const VALUE_COLUMNS = Object.values({ enrollment: 2450, tuition: 3700, material: 3700 });
const NOTES_COLUMNS = Object.values({ label: 2120, text: 7730 });
const SCHEDULE_COLUMNS = Object.values({ place: 1600, amount: 2400, due: 2400 });
const SIGNATURE_COLUMNS = Object.values({ student: 4925, school: 4925 });

/** A4 in twentieths of a point. */
const A4_WIDTH = 11_906;
const A4_HEIGHT = 16_838;
/** Vertical cell padding in twentieths of a point. */
const CELL_PADDING = { bordered: 50, plain: 22 };

const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const invisible = {
  top: noBorder,
  bottom: noBorder,
  left: noBorder,
  right: noBorder,
  insideHorizontal: noBorder,
  insideVertical: noBorder,
};

function paragraph(
  text: string,
  { bold = false, size = TEXT_SIZE }: { bold?: boolean; size?: number } = {},
): Paragraph {
  return new Paragraph({ children: [new TextRun({ text, bold, size })] });
}

function prose(text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    children: text
      .split(/(LAGARTO – SERGIPE)/u)
      .map((part) => new TextRun({ text: part, bold: part === "LAGARTO – SERGIPE" })),
  });
}

function heading(text: string, clause = false): Paragraph {
  return new Paragraph({
    keepNext: true,
    spacing: clause ? CLAUSE_HEADING_SPACING : DEFAULT_HEADING_SPACING,
    children: [new TextRun({ text, bold: true, size: clause ? TITLE_SIZE : TEXT_SIZE })],
  });
}

function dataCell(
  text: string,
  place: { labels: TableLabels; row: number; column: number },
): Paragraph {
  const { label, value } = contractCellParts(text, place);
  return new Paragraph({
    children: [
      ...(label ? [new TextRun({ text: label, bold: true, size: SMALL_TEXT_SIZE })] : []),
      ...(value || !label ? [new TextRun({ text: value, size: SMALL_TEXT_SIZE })] : []),
    ],
  });
}

function table(
  widths: number[],
  {
    rows,
    borders = true,
    labels = "side",
    headed = false,
  }: { rows: Cell[][]; borders?: boolean; labels?: TableLabels; headed?: boolean },
): Table {
  const verticalPadding = borders ? CELL_PADDING.bordered : CELL_PADDING.plain;
  return new Table({
    width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    ...(borders ? {} : { borders: invisible }),
    margins: { left: 65, right: 65, top: verticalPadding, bottom: verticalPadding },
    rows: rows.map(
      (row, rowIndex) =>
        new TableRow({
          ...(headed && { cantSplit: true, tableHeader: rowIndex === 0 }),
          children: row.map(
            (value, index) =>
              new TableCell({
                verticalAlign: borders ? VerticalAlign.TOP : VerticalAlign.CENTER,
                width: { size: widths[index]!, type: WidthType.DXA },
                children:
                  typeof value === "string"
                    ? [dataCell(value, { labels, row: rowIndex, column: index })]
                    : value,
              }),
          ),
        }),
    ),
  });
}

/** Its header comes again on the next page, and no line is cut in two. */
function scheduleTable(rows: string[][]): (Table | Paragraph)[] {
  return [
    table(SCHEDULE_COLUMNS, { rows, labels: "top", headed: true }),
    new Paragraph({ spacing: { after: 0, line: 120, lineRule: LineRuleType.EXACT } }),
  ];
}

function letterhead(logo: Buffer): Table {
  const image = new Paragraph({
    spacing: { after: 100, line: 240, lineRule: LineRuleType.AT_LEAST },
    children: [
      new ImageRun({ type: "png", data: logo, transformation: { width: 146, height: 73 } }),
    ],
  });
  const labels = [
    paragraph(title, { bold: true, size: TITLE_SIZE }),
    paragraph(subtitle, { bold: true }),
  ];
  return table(LETTERHEAD_COLUMNS, { rows: [[[image], labels]], borders: false });
}

function courseAndValues(fields: Fields): (Table | Paragraph)[] {
  return [
    heading("CURSO / VALORES"),
    table(COURSE_COLUMNS, {
      rows: fields.course,
      labels: "top",
    }),
    // Keep Google Docs from merging adjacent tables with different column widths.
    new Paragraph({ spacing: { after: 0, line: 120, lineRule: LineRuleType.EXACT } }),
    table(VALUE_COLUMNS, {
      rows: fields.values,
      labels: "values",
    }),
    new Paragraph({
      spacing: { before: 120, after: 120 },
      children: [
        new TextRun({
          text: fields.dueDate,
          bold: true,
          size: SMALL_TEXT_SIZE,
        }),
      ],
    }),
  ];
}

function observations(fields: Fields): Table {
  const lines = fields.observations.map(
    (line) =>
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        children: [new TextRun({ text: line, size: SMALL_TEXT_SIZE })],
      }),
  );
  return table(NOTES_COLUMNS, { rows: [["OBSERVAÇÕES", lines]] });
}

function signatures(fields: Fields): (Table | Paragraph)[] {
  const place = new Paragraph({
    alignment: AlignmentType.RIGHT,
    keepNext: true,
    spacing: { before: 150, after: 540 },
    children: [new TextRun({ text: fields.place, bold: true })],
  });
  const lines = signatureLabels.map((label) => [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: "444444", space: 4 } },
      children: [new TextRun({ text: label, size: SMALL_TEXT_SIZE, bold: true })],
    }),
  ]);
  return [place, table(SIGNATURE_COLUMNS, { rows: [lines], borders: false })];
}

function createFooter(): Footer {
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({ text: footerText, size: 16, color: "777777" }),
          new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "777777" }),
        ],
      }),
    ],
  });
}

/** Render an editable draft from the projected fields and the school's reference text. */
export async function studentContractDocx(preview: Preview, requestId: string): Promise<Buffer> {
  if (!REQUEST_ID.test(requestId)) throw new Error("Informe um UUID válido para RequestId.");
  const fields = contractFields(preview);
  const logo = await readFile(logoUrl);
  const children = [
    letterhead(logo),
    prose(fields.intro),
    heading("CONTRATANTE"),
    table(IDENTITY_COLUMNS, { rows: fields.contractingParty }),
    heading("ALUNO (A)"),
    table(IDENTITY_COLUMNS, { rows: fields.student }),
    ...courseAndValues(fields),
    observations(fields),
    ...fields.clauses.flatMap((clause) => [
      heading(clause.heading, true),
      ...clause.paragraphs.flatMap((block) =>
        typeof block === "string" ? [prose(block)] : scheduleTable(block.schedule),
      ),
    ]),
    ...signatures(fields),
  ];
  const doc = new Document({
    creator: "Lazuli",
    lastModifiedBy: "Lazuli",
    keywords: `RequestId=${requestId}, Operation=${OPERATION}`,
    customProperties: [
      { name: "RequestId", value: requestId },
      { name: "Operation", value: OPERATION },
      { name: "Producer", value: "Lazuli" },
    ],
    title: "Prévia do contrato de prestação de serviços educacionais",
    styles: {
      default: {
        document: {
          run: { font: "EB Garamond", size: TEXT_SIZE },
          paragraph: { spacing: { after: 45, line: 264 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: A4_WIDTH, height: A4_HEIGHT },
            margin: { top: 900, bottom: 850, left: 1028, right: 1028, footer: 400 },
          },
        },
        footers: { default: createFooter() },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}
