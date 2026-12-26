import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { Namesake } from "@lazuli/validators";

/** What tells apart two students with the same full name: "B2 Terça, resp. Maria Souza". */
export function namesakeHint(namesake: Namesake | undefined): string | null {
  if (!namesake) return null;
  const { className, responsible } = namesake;
  return [
    className ?? copyPt.namesakeWithoutClass,
    responsible
      ? formatMessage(copyPt.formatNamesakeResponsible, responsible)
      : copyPt.namesakeWithoutResponsible,
  ].join(", ");
}

export function identifiedName(person: {
  fullName: string;
  namesake?: Namesake | undefined;
}): string {
  const hint = namesakeHint(person.namesake);
  return hint ? `${person.fullName} (${hint})` : person.fullName;
}
