import { extractIdentityDocument } from "@lazuli/domain";

export { identityLines } from "@lazuli/integrations/identity-ocr";
export function extractFields(lines, today) {
  return extractIdentityDocument({ lines, today });
}
