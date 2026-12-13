import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { writeFile } from "node:fs/promises";
import { previewStudentContract } from "../packages/domain/src/student-contract-preview.js";
import { studentContractExamples } from "../packages/domain/test/support/student-contract-examples.js";
import { studentContractDocx } from "../packages/worker-handlers/src/exports/contract/docx.js";

const {
  positionals: [selected],
  values,
} = parseArgs({
  allowPositionals: true,
  options: {
    docx: { type: "string" },
    "request-id": { type: "string" },
    imagem: { type: "string" },
    observacoes: { type: "string" },
  },
});
if (selected !== "EX1" && selected !== "EX2" && selected !== "EX3") {
  throw new Error("Escolha o exemplo EX1, EX2 ou EX3.");
}
if (values.imagem !== undefined && values.imagem !== "sim" && values.imagem !== "nao") {
  throw new Error("Use --imagem sim ou --imagem nao.");
}
function imageClause(
  option: string | undefined,
  fallback: "included" | "omitted" | null,
): "included" | "omitted" | null {
  if (option === undefined) return fallback;
  return option === "sim" ? "included" : "omitted";
}

const example = studentContractExamples[selected];
const preview = previewStudentContract({
  ...example,
  imageClause: imageClause(values.imagem, example.imageClause),
  contractualObservations: values.observacoes ?? example.contractualObservations,
});
if (values.docx) {
  const requestId = values["request-id"] ?? randomUUID();
  await writeFile(values.docx, await studentContractDocx(preview, requestId));
  process.stdout.write(JSON.stringify({ RequestId: requestId }) + "\n");
} else {
  process.stdout.write(JSON.stringify(preview, null, 2) + "\n");
}
