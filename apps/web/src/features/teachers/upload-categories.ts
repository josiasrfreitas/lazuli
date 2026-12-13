import copyPt from "../../i18n/pt";
import type { UploadCategory } from "~/features/mobile-upload/file-editor";
export const TEACHER_UPLOAD_CATEGORIES: UploadCategory[] = [
  { id: "PHOTO", label: copyPt.registrationPhoto, photo: true },
  { id: "ID", label: copyPt.identification, subtitle: copyPt.rgOrCinFrontAndBack },
  { id: "CONTRACT", label: copyPt.contract, subtitle: copyPt.documentOfTheLinkWithTheSchool },
  { id: "OTHER", label: copyPt.otherDocument, customLabel: true },
];
