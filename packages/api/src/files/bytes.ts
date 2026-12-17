import { TRPCError } from "@trpc/server";
import type { z, PaymentProofUpload } from "@lazuli/validators";
const SIGNATURES = {
  "application/pdf": Buffer.from("%PDF-"),
  "image/jpeg": Buffer.from("ffd8ff", "hex"),
  "image/png": Buffer.from("89504e470d0a1a0a", "hex"),
};

export function requireSameOrigin(request: Request): void {
  const url = new URL(request.url);
  const protocol =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.slice(0, -1);
  if (request.headers.get("origin") !== `${protocol}://${request.headers.get("host") || url.host}`)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Abra o sistema novamente para anexar o arquivo.",
    });
}

export function proofUploadInput<T extends { contentType: string }>(
  request: Request,
  options: z.ZodType<T> | { schema: z.ZodType<T>; message: string },
): T {
  const { schema, message } =
    "schema" in options
      ? options
      : { schema: options, message: "Escolha um PDF, JPG ou PNG de até 5 MB." };
  requireSameOrigin(request);
  let metadata: Record<string, string | number>;
  try {
    metadata = JSON.parse(
      decodeURIComponent(request.headers.get("x-upload-metadata") ?? ""),
    ) as Record<string, string | number>;
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Dados do arquivo inválidos." });
  }
  const parsed = schema.safeParse(metadata);
  if (!parsed.success || request.headers.get("content-type") !== parsed.data.contentType)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message,
    });
  return parsed.data;
}

export async function proofBytes(
  request: Request,
  input: { byteLength: number; contentType: PaymentProofUpload["contentType"] | "image/webp" },
): Promise<Buffer> {
  const reader = request.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined;
  if (!reader) throw new TRPCError({ code: "BAD_REQUEST", message: "Arquivo vazio." });
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > input.byteLength) {
      await reader.cancel();
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "O arquivo excede o tamanho informado.",
      });
    }
    chunks.push(part.value);
  }
  if (length !== input.byteLength)
    throw new TRPCError({ code: "BAD_REQUEST", message: "Envio interrompido. Tente novamente." });
  const bytes = Buffer.concat(chunks, length);
  if (input.contentType === "image/webp") {
    validateWebP(bytes);
    return bytes;
  }
  const signature = SIGNATURES[input.contentType];
  if (!bytes.subarray(0, signature.length).equals(signature))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "O conteúdo não corresponde a um PDF, JPG ou PNG válido.",
    });
  return bytes;
}

function validateWebP(bytes: Buffer): void {
  const sizeOffset = 4,
    formatOffset = 8,
    chunkOffset = 12,
    chunkEnd = 16;
  if (
    bytes.toString("latin1", 0, sizeOffset) !== "RIFF" ||
    bytes.toString("latin1", formatOffset, chunkOffset) !== "WEBP" ||
    !["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("latin1", chunkOffset, chunkEnd)) ||
    bytes.readUInt32LE(sizeOffset) !== bytes.length - formatOffset
  )
    throw new TRPCError({ code: "BAD_REQUEST", message: "WebP inválido." });
}
