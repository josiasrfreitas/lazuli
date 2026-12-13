import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { ChartWorkbook, ChartSeries } from "./chart-workbook.js";

type WithChart = ChartWorkbook & { chart: NonNullable<ChartWorkbook["chart"]> };
const drawing = "http://schemas.openxmlformats.org/drawingml/2006";
const relations = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const axes = '<c:axId val="1"/><c:axId val="2"/>';
const straightLines = '<c:smooth val="0"/>';
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function columnLetter(index: number): string {
  const quotient = Math.floor(index / alphabet.length);
  return (quotient ? columnLetter(quotient - 1) : "") + alphabet.charAt(index % alphabet.length);
}

function title(text: string): string {
  const safe = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${safe}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
}

function seriesXml(
  input: WithChart,
  { column, kind, index }: ChartSeries & { index: number },
): string {
  const letter = (key: string): string =>
    columnLetter(input.columns.findIndex((entry) => entry.key === key));
  const range = (key: string): string =>
    `'Dados'!$${letter(key)}$2:$${letter(key)}$${input.rows.length + 1}`;
  const category = input.chart.category;
  const ref =
    input.columns.find((entry) => entry.key === category)?.type === "text" ? "strRef" : "numRef";
  const palette = ["21476B", "138578", "D37A28", "8055A6", "C64756", "467CC2"];
  const fill = `<a:solidFill><a:srgbClr val="${palette[index % palette.length]}"/></a:solidFill>`;
  const style = kind === "line" ? `<a:ln w="28575">${fill}</a:ln>` : fill;
  const marker =
    kind === "line"
      ? '<c:marker><c:symbol val="circle"/><c:spPr>' + fill + "</c:spPr></c:marker>"
      : "";
  return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/>
 <c:tx><c:strRef><c:f>'Dados'!$${letter(column)}$1</c:f></c:strRef></c:tx><c:spPr>${style}</c:spPr>${marker}
 <c:cat><c:${ref}><c:f>${range(category)}</c:f></c:${ref}></c:cat>
 <c:val><c:numRef><c:f>${range(column)}</c:f></c:numRef></c:val>${kind === "line" ? straightLines : ""}</c:ser>`;
}

function groupSeries(input: WithChart): Map<string, ChartSeries[]> {
  const groups = new Map<string, ChartSeries[]>();
  for (const series of input.chart.series) {
    const key = JSON.stringify([series.kind, series.stack]);
    const group = groups.get(key) ?? [];
    group.push(series);
    groups.set(key, group);
  }
  return groups;
}

function plotOptions({ kind, stack }: ChartSeries): string {
  if (kind === "line") return straightLines;
  if (kind === "bar" && stack) return '<c:overlap val="100"/>';
  return "";
}

function plots(input: WithChart): string {
  const groups = groupSeries(input);
  let index = 0;
  let xml = "";
  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    const { kind, stack } = first;
    const bar = kind === "bar";
    const normal = bar ? "clustered" : "standard";
    const grouping = stack ? "stacked" : normal;
    xml += `<c:${kind}Chart>${bar ? '<c:barDir val="col"/>' : ""}<c:grouping val="${grouping}"/>`;
    for (const series of group) xml += seriesXml(input, { ...series, index: index++ });
    xml += plotOptions(first);
    xml += `${axes}</c:${kind}Chart>`;
  }
  return xml;
}

function chartXml(input: WithChart): string {
  const { category, valueAxisLabel } = input.chart;
  const categoryLabel = input.columns.find((column) => column.key === category)?.label ?? "";
  const valueTitle = valueAxisLabel?.trim() ? title(valueAxisLabel) : "";
  const scaling = '<c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>';
  return `<c:chartSpace xmlns:c="${drawing}/chart" xmlns:a="${drawing}/main">
 <c:lang val="pt-BR"/><c:chart>${title(input.title)}<c:plotArea><c:layout/>${plots(input)}
 <c:catAx><c:axId val="1"/>${scaling}<c:axPos val="b"/>${title(categoryLabel)}<c:crossAx val="2"/></c:catAx>
 <c:valAx><c:axId val="2"/>${scaling}<c:axPos val="l"/><c:majorGridlines/>${valueTitle}<c:crossAx val="1"/><c:crossBetween val="between"/></c:valAx>
 </c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`;
}

function drawingXml(row: number): string {
  return `<xdr:wsDr xmlns:xdr="${drawing}/spreadsheetDrawing" xmlns:a="${drawing}/main">
 <xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
 <xdr:ext cx="5520000" cy="3570000"/><xdr:graphicFrame macro="">
 <xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Gráfico"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>
 <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
 <a:graphic><a:graphicData uri="${drawing}/chart"><c:chart xmlns:c="${drawing}/chart" xmlns:r="${relations}" r:id="rId1"/></a:graphicData></a:graphic>
 </xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
}

function relationship(kind: string): Uint8Array<ArrayBuffer> {
  return strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relations}/${kind}" Target="../${kind}s/${kind}1.xml"/></Relationships>`,
  );
}

// The cover generated by write-excel-file contains no images or other relationships.
export function addChart(bytes: Buffer, input: WithChart & { anchorRow: number }): Buffer {
  const files = unzipSync(bytes);
  function append(path: string, xml: string): void {
    const closing = path === "[Content_Types].xml" ? "</Types>" : "</worksheet>";
    const part = files[path];
    if (!part || !strFromU8(part).includes(closing)) throw new Error("Estrutura XLSX inesperada");
    files[path] = strToU8(strFromU8(part).replace(closing, xml + closing));
  }
  append(
    "[Content_Types].xml",
    `<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
 <Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`,
  );
  append("xl/worksheets/sheet1.xml", '<drawing r:id="rId1"/>');
  files["xl/worksheets/_rels/sheet1.xml.rels"] = relationship("drawing");
  files["xl/drawings/drawing1.xml"] = strToU8(drawingXml(input.anchorRow));
  files["xl/drawings/_rels/drawing1.xml.rels"] = relationship("chart");
  files["xl/charts/chart1.xml"] = strToU8(chartXml(input));
  return Buffer.from(zipSync(files));
}
