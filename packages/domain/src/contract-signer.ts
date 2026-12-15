export type ContractSigner = "student" | "guardian" | "other";

type Identity = { name: string; document?: string | null | undefined };

/**
 * Payers are kept apart from students and guardians, so the link is read from the document;
 * the name decides only when one of the two has no document on file.
 */
export function contractPayerRole(
  payer: Identity,
  { student, guardian }: { student: Identity; guardian: Identity | null },
): ContractSigner {
  if (samePerson(payer, student)) return "student";
  return guardian && samePerson(payer, guardian) ? "guardian" : "other";
}

/** A minor is represented by the guardian; an adult's contract is signed by whoever pays it. */
export function suggestedContractSigner({
  minor,
  hasGuardian,
  payer,
}: {
  minor: boolean;
  hasGuardian: boolean;
  payer: ContractSigner;
}): ContractSigner {
  if (minor) return hasGuardian ? "guardian" : "other";
  return payer === "guardian" && !hasGuardian ? "other" : payer;
}

function samePerson(left: Identity, right: Identity): boolean {
  const documents = [documentKey(left), documentKey(right)];
  if (documents.every(Boolean)) return documents[0] === documents[1];
  const names = [nameKey(left.name), nameKey(right.name)];
  return names[0] !== "" && names[0] === names[1];
}

function documentKey({ document }: Identity): string {
  return (document ?? "").replaceAll(/[^\da-z]/giu, "").toLowerCase();
}

function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/\s+/gu, " ")
    .trim()
    .toLowerCase();
}
