export function identityOcrProvider(env: NodeJS.ProcessEnv = process.env): "vision" | "textract" {
  const provider =
    env.IDENTITY_OCR_PROVIDER ?? (env.STORAGE_PROVIDER === "gcs" ? "vision" : "textract");
  if (provider === "vision" || provider === "textract") return provider;
  throw new Error("Invalid IDENTITY_OCR_PROVIDER");
}
