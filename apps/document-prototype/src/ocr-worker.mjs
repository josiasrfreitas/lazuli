import { extractFields } from "./extract-fields.mjs";
import { identityOcr } from "@lazuli/integrations/identity-ocr";
import { parentPort, workerData } from "node:worker_threads";

// Dedicated prototype worker: no database, Hatchet payloads, document logs or file persistence.
try {
  const lines = await identityOcr().read(workerData);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const extraction = extractFields(lines, today);
  parentPort.postMessage({
    status: "done",
    result: {
      fields: Object.fromEntries(
        Object.entries(extraction.fields).map(([key, field]) => [key, field.value]),
      ),
      extraction,
      text: lines.map((line) => line.text).join("\n"),
      lines,
    },
  });
} catch (error) {
  parentPort.postMessage({
    status: "error",
    code: error.name === "AccessDeniedException" ? "ACCESS_DENIED" : "OCR_FAILED",
  });
}
