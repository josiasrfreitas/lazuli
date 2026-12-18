import type { AttachmentFile, AttachmentUpload } from "@lazuli/ui";

const drawing = (label: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="640"><rect width="900" height="640" fill="#d9e2ef"/><rect x="90" y="70" width="720" height="500" rx="8" fill="#fff"/><text x="140" y="150" font-family="sans-serif" font-size="34" fill="#222">${label}</text><path d="M140 220h560M140 280h480M140 340h520M140 400h300" stroke="#bbb" stroke-width="14"/></svg>`,
  )}`;

export const PHOTO: AttachmentFile = {
  id: "photo",
  storedId: "photo",
  name: "conversa-familia.png",
  size: 482_000,
  type: "image/png",
  url: drawing("Conversa de exemplo"),
  state: "ready",
};
export const FORM: AttachmentFile = {
  ...PHOTO,
  id: "form",
  storedId: "form",
  name: "pedido-assinado.png",
  size: 1_240_000,
  url: drawing("Pedido de exemplo"),
};

const PDF = "application/pdf";
const picked = (name: string, type: string): File => new File(["x"], name, { type });
/** One of each state. The transfer that was on its way starts over when it appears. */
export const EVERY_STATE: AttachmentFile[] = [
  PHOTO,
  {
    id: "sending",
    name: "contrato.pdf",
    size: 2_400_000,
    type: PDF,
    url: "",
    state: "sending",
    progress: 40,
    source: picked("contrato.pdf", PDF),
  },
  {
    id: "failed",
    name: "documento.png",
    size: 900_000,
    type: "image/png",
    url: "",
    state: "failed",
    source: picked("documento.png", "image/png"),
  },
  {
    id: "type",
    name: "filmagem-da-aula.mp4",
    size: 9_000_000,
    type: "video/mp4",
    url: "",
    state: "refused",
    problem: "Só PDF, JPG ou PNG",
  },
  {
    id: "size",
    name: "digitalizacao-do-historico-completo.pdf",
    size: 104_857_600,
    type: PDF,
    url: "",
    state: "refused",
    problem: "Maior que 50 MB",
  },
];

const HALFWAY = 40;
const STEPS = ["15", "40", "70", "100"].map(Number);
const FOREVER = 3_600_000;
const STEP_TIME = 220;
const wait = (time: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, time);
  });

/** Stands in for the transport. `fails` drops the first try of each file; `stuck` never ends. */
export function pretendUpload(mode: "ok" | "fails" | "stuck" = "ok"): AttachmentUpload {
  const tried = new Set<string>();
  return async (file, { onProgress, signal }) => {
    for (const percent of STEPS) {
      await wait(STEP_TIME);
      signal.throwIfAborted();
      onProgress(percent);
      if (mode === "stuck" && percent === HALFWAY) await wait(FOREVER);
      if (mode === "fails" && percent === HALFWAY && !tried.has(file.name)) {
        tried.add(file.name);
        throw new Error("offline");
      }
    }
    return { id: `stored-${file.name}`, url: URL.createObjectURL(file) };
  };
}
