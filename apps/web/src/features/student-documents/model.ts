import copyPt from "../../i18n/pt";
export const DOCUMENTS = [
  {
    id: "student",
    title: copyPt.studentIdentity,
    detail: copyPt.rgOrCinFrontAndBack,
    extracts: true,
  },
  {
    id: "guardian",
    title: copyPt.identityOfTheGuardian,
    detail: copyPt.forAMinorStudentFrontAndBack,
    extracts: true,
  },
  {
    id: "residence",
    title: copyPt.proofOfResidence,
    detail: copyPt.photoOfTheCompleteVoucher,
    extracts: false,
  },
  {
    id: "payment",
    title: copyPt.paymentOfEnrollment,
    detail: copyPt.proofOfEnrollmentFee,
    extracts: false,
  },
  {
    id: "photo",
    title: copyPt.studentPhoto,
    detail: copyPt.aClearBrightBrightFacePhoto,
    extracts: false,
  },
] as const;
// Registration collects identity and residence documents; payment belongs to finance.
export const ENROLLMENT_DOCUMENTS = DOCUMENTS.filter(
  (document) =>
    document.id === "student" || document.id === "guardian" || document.id === "residence",
);
export type DocumentKind = (typeof DOCUMENTS)[number]["id"];
export type DocumentDefinition = {
  id: DocumentKind | `custom_${string}`;
  title: string;
  detail: string;
  extracts: boolean;
};
export type DocumentJson =
  | string
  | number
  | boolean
  | null
  | readonly DocumentJson[]
  | { [key: string]: DocumentJson | undefined };
export type CapturedDocument = {
  status: string;
  revision: string;
  extraction?: DocumentJson;
  format?: "pdf" | "image";
};
export const DOCUMENT_ACCEPT = "image/jpeg,image/png,application/pdf";
export const DOCUMENT_ACCEPT_LABEL = copyPt.jpgPngOrPdf;
export const DOCUMENT_SIZE_LIMITS = { "application/pdf": 5_242_880 };
export const DOCUMENT_SIZE_LABEL = copyPt.imagesUp25MbPdfUp5Mb;
export type CaptureSession = {
  status: string;
  documents: Partial<Record<string, CapturedDocument>>;
};
export async function captureRequest<T>(
  token: string,
  { path = "", options }: { path?: string; options?: RequestInit } = {},
): Promise<T> {
  const response = await fetch(`/api/student-documents${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...options?.headers },
    cache: "no-store",
  });
  const result = (await response.json()) as T & { code?: string };
  if (!response.ok) throw new Error(result.code ?? "UNAVAILABLE");
  return result;
}
export function statusLabel(status?: string): string {
  if (status === "READY" || status === "done") return copyPt.sent;
  if (status === "FAILED" || status === "error") return copyPt.receivedReadingFailed;
  if (status === "RECEIVED" || status === "PROCESSING" || status === "working")
    return copyPt.readingTheData;
  return copyPt.waitingForUpload;
}
