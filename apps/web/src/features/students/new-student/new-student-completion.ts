import { missingRegistrationDocuments, type RegistrationDocumentKind } from "@lazuli/domain";
import type { EnrollmentDocuments } from "~/features/student-documents/use-enrollment-documents";
import { isMinorFromFields, type NewStudentFields } from "./reducer";

type CompletionInput = {
  documents: EnrollmentDocuments;
  fields: NewStudentFields;
  today: string;
  existingStudentId: string | undefined;
};

export function missingIntakeDocuments(input: CompletionInput): RegistrationDocumentKind[] | null {
  const { documents, fields, today, existingStudentId } = input;
  const files = documents.query.data?.files;
  if (!files && (existingStudentId || documents.session)) return null;
  return missingRegistrationDocuments(
    isMinorFromFields(fields, today),
    (files ?? []).map((file) => file.kind),
  );
}
