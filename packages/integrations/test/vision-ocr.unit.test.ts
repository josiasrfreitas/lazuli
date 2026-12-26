import assert from "node:assert/strict";
import { it } from "node:test";
import { extractIdentityDocument } from "@lazuli/domain";
import { identityOcr, textractIdentityOcr } from "../src/identity-ocr.js";
import { visionIdentityOcr, visionLines, type Word } from "../src/vision-ocr.js";

void it("keeps selection explicit, defaults GCS to Vision and rejects unknown providers", () => {
  assert.equal(identityOcr({ STORAGE_PROVIDER: "gcs" }), visionIdentityOcr);
  assert.equal(identityOcr({ STORAGE_PROVIDER: "s3" }), textractIdentityOcr);
  assert.equal(identityOcr({ IDENTITY_OCR_PROVIDER: "vision" }), visionIdentityOcr);
  assert.throws(() => identityOcr({ IDENTITY_OCR_PROVIDER: "unknown" }), /Invalid/);
});

function word(
  text: string,
  {
    left = 0,
    top = 0,
    type,
    confidence = 0.99,
  }: { left?: number; top?: number; type: string; confidence?: number },
): Word {
  return {
    symbols: [{ text, property: { detectedBreak: { type } } }],
    confidence,
    boundingBox: {
      vertices: [
        { ...(left ? { ["x"]: left } : {}), ...(top ? { ["y"]: top } : {}) },
        { ["x"]: left + 80, ["y"]: top + 10 },
      ],
    },
  };
}

void it("keeps page, line geometry and confidence for human review of a synthetic CIN", () => {
  const lines = visionLines([
    {
      width: 400,
      height: 400,
      blocks: [
        {
          paragraphs: [
            {
              words: [
                word("Registro Geral - CPF / Personal", { type: "SPACE" }),
                word("Number", { left: 85, type: "EOL_SURE_SPACE" }),
                word("529.982.247-25", { top: 16, type: "LINE_BREAK", confidence: 0.98 }),
              ],
            },
          ],
        },
      ],
    },
    { blocks: [{ paragraphs: [{ words: [{ symbols: [{ text: "EXEMPLO" }] }] }] }] },
  ]);
  assert.deepEqual(lines[0], {
    id: "line-0",
    page: 1,
    text: "Registro Geral - CPF / Personal Number",
    confidence: 99,
    box: { left: 0, top: 0, width: 0.4125, height: 0.025 },
  });
  assert.deepEqual(lines[2], { id: "line-2", page: 2, text: "EXEMPLO" });
  const result = extractIdentityDocument({ lines, today: "2026-10-26" });
  assert.equal(result.fields.cpf.value, "529.982.247-25");
  assert.equal(result.fields.cpf.candidates[0]?.ocrConfidence, 98);
});

void it("does not guess missing geometry or concatenate paragraphs", () => {
  const lines = visionLines([
    {
      blocks: [
        {
          paragraphs: [
            {
              words: [
                {
                  symbols: [
                    { text: "A" },
                    {
                      text: "B",
                      property: { detectedBreak: { type: "LINE_BREAK", isPrefix: true } },
                    },
                  ],
                },
              ],
            },
            { words: [{ symbols: [{ text: "C" }] }] },
          ],
        },
      ],
    },
  ]);
  assert.deepEqual(
    lines.map(({ text }) => text),
    ["A", "B", "C"],
  );
  assert.equal(lines[0]?.box, undefined);
});
