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
  schema: z.ZodType<T>,
  message = "Escolha um PDF, JPG ou PNG de até 5 MB.",
): T {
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
    if (
      bytes.toString("latin1", 0, 4) !== "RIFF" ||
      bytes.toString("latin1", 8, 12) !== "WEBP" ||
      !["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("latin1", 12, 16)) ||
      bytes.readUInt32LE(4) !== bytes.length - 8
    )
      throw new TRPCError({ code: "BAD_REQUEST", message: "WebP inválido." });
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
