import { GoogleAuth } from "google-auth-library";
import type { IdentityOcrLine } from "@lazuli/domain";
import type { IdentityOcr } from "./identity-ocr.js";

interface Vertex {
  x?: number;
  y?: number;
}
export interface Word {
  boundingBox?: { vertices?: Vertex[] };
  confidence?: number;
  symbols?: {
    text?: string;
    property?: { detectedBreak?: { type?: string; isPrefix?: boolean } };
  }[];
}
interface Page {
  width?: number;
  height?: number;
  blocks?: { paragraphs?: { words?: Word[] }[] }[];
}

function geometry(words: Word[], page: Page): Pick<IdentityOcrLine, "box"> {
  if (!page.width || !page.height) return {};
  const vertices = words.flatMap((word) => word.boundingBox?.vertices ?? []);
  if (vertices.length === 0) return {};
  // Vision omits individual zero coordinates in JSON.
  const xs = vertices.map((vertex) => vertex.x ?? 0);
  const ys = vertices.map((vertex) => vertex.y ?? 0);
  const left = Math.max(0, Math.min(...xs));
  const top = Math.max(0, Math.min(...ys));
  const right = Math.min(page.width, Math.max(...xs));
  const bottom = Math.min(page.height, Math.max(...ys));
  if (right <= left || bottom <= top) return {};
  return {
    box: {
      left: left / page.width,
      top: top / page.height,
      width: (right - left) / page.width,
      height: (bottom - top) / page.height,
    },
  };
}

const lineBreaks = new Set(["EOL_SURE_SPACE", "HYPHEN", "LINE_BREAK"]);

const PERCENT = 100;
const TIMEOUT_MS = 30_000;
type Line = { text: string; words: Word[] };

function symbolBreak(symbol: NonNullable<Word["symbols"]>[number]): {
  prefix: boolean;
  kind: string;
} {
  const split = symbol.property?.detectedBreak;
  return { prefix: split?.isPrefix === true, kind: split?.type ?? "" };
}

function paragraphLines(words: Word[]): Line[] {
  const lines: Line[] = [];
  let line: Line = { text: "", words: [] };
  function separate(kind: string): void {
    if (lineBreaks.has(kind)) {
      if (line.text.trim()) lines.push(line);
      line = { text: "", words: [] };
    } else if (kind === "SPACE" || kind === "SURE_SPACE") line.text += " ";
  }
  for (const word of words) {
    for (const symbol of word.symbols ?? []) {
      const { prefix, kind } = symbolBreak(symbol);
      if (prefix) separate(kind);
      if (line.words.at(-1) !== word) line.words.push(word);
      line.text += symbol.text ?? "";
      if (!prefix) separate(kind);
    }
  }
  separate("LINE_BREAK");
  return lines;
}

/** Convert Vision's symbol breaks and word boxes into page-relative OCR lines. */
export function visionLines(pages: Page[]): IdentityOcrLine[] {
  const lines: IdentityOcrLine[] = [];
  for (const [index, page] of pages.entries()) {
    const paragraphs = page.blocks?.flatMap((block) => block.paragraphs ?? []) ?? [];
    for (const paragraph of paragraphs) {
      for (const { text, words } of paragraphLines(paragraph.words ?? [])) {
        const scores = words.flatMap((word) => word.confidence ?? []);
        lines.push({
          id: `line-${lines.length}`,
          text: text.trim(),
          page: index + 1,
          ...(scores.length > 0 ? { confidence: Math.min(...scores) * PERCENT } : {}),
          ...geometry(words, page),
        });
      }
    }
  }
  return lines;
}

interface VisionResponse {
  responses?: { error?: { code?: number }; fullTextAnnotation?: { pages?: Page[] } }[];
}

const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-vision"] });

export const visionIdentityOcr: IdentityOcr = {
  async read(bytes) {
    try {
      const { data } = await auth.request<VisionResponse>({
        url: "https://vision.googleapis.com/v1/images:annotate",
        method: "POST",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        retry: false,
        data: {
          requests: [
            {
              image: { content: Buffer.from(bytes).toString("base64") },
              features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
            },
          ],
        },
      });
      const response = data.responses?.[0];
      if (!response || response.error) throw new Error("Invalid Vision response");
      return visionLines(response.fullTextAnnotation?.pages ?? []);
    } catch {
      // Provider errors can include the request image and authorization headers.
      throw new Error("VISION_OCR_FAILED");
    }
  },
};
