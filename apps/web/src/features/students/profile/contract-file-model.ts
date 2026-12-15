import { useState } from "react";
import {
  contractPreviewPerson,
  missingStudentContractFields,
  suggestedContractSigner,
  supplementContractPerson,
  type StudentContractPreviewInput,
} from "@lazuli/domain";
import type { FinanceContract } from "./contract-conditions";
import {
  keys,
  missingKeys,
  otherParty,
  requiredKey,
  validatedValue,
  type Signer,
  type Values,
} from "./contract-draft-logic";
import { blankValues, useDraftSave, type DraftValues, type SaveState } from "./contract-draft-save";
import { useContractDownload, type DownloadKind } from "./contract-download-logic";
import type { StudentProfile } from "./logic";

export type Terms = NonNullable<FinanceContract["draftTerms"]>;
export type DocumentOptions = {
  observations: string;
  includeImageClause: boolean;
  /** Only asked when the contract has no enrollment fee on record. */
  waived: boolean;
};
export type ContractFile = {
  profile: StudentProfile;
  today: string;
  terms: Terms;
  signer: Signer;
  suggested: Signer;
  pickSigner: (signer: Signer) => void;
  people: Signer[];
  values: DraftValues;
  setValue: (who: Signer, change: { key: keyof Values; value: string }) => void;
  persistence: SaveState;
  options: DocumentOptions;
  setOptions: (options: DocumentOptions) => void;
  /** What still stops the file, in words; filled by the last attempt. */
  issues: string[];
  /** Counts attempts stopped by a field, so the first one scrolls into view. */
  revision: number;
  checking: boolean;
  download: ReturnType<typeof useContractDownload>;
  input: StudentContractPreviewInput;
  generate: (kind: DownloadKind) => Promise<void>;
  dirty: boolean;
};

function documentInput(
  profile: StudentProfile,
  data: {
    signer: Signer;
    other: Values;
    terms: Terms;
    today: string;
    options: DocumentOptions;
  },
): StudentContractPreviewInput {
  const { terms, today, options, signer, other } = data;
  const student = contractPreviewPerson(profile.contact, profile.address);
  const guardian = signer === "guardian" ? profile.guardian : null;
  const party =
    signer === "student" ? student : contractPreviewPerson(guardian, guardian?.address ?? null);
  return {
    ...terms,
    student,
    contractingParty:
      signer === "other"
        ? supplementContractPerson(party, { values: otherParty(other), today })
        : party,
    enrollmentFeeCents: terms.enrollmentFeeCents ?? (options.waived ? 0 : null),
    issuedOn: today,
    materialOffers: [],
    contractualObservations: options.observations,
    imageClause: options.includeImageClause ? "included" : "omitted",
  };
}

function hasInvalidFields(
  profile: StudentProfile,
  { people, values, today }: { people: Signer[]; values: DraftValues; today: string },
): boolean {
  return people.some((who) => {
    const absent = missingKeys(profile, who);
    const data = values[who];
    return absent.some(
      (key) =>
        (data[key]?.trim() || requiredKey(key, { absent, values: data })) &&
        !validatedValue(key, { raw: data[key] ?? "", today }),
    );
  });
}

/** Typed here and not in the record yet; what the payer already filled in does not count. */
function hasUnsavedText(
  values: DraftValues,
  {
    saved,
    initial,
    observations,
  }: { saved: DraftValues; initial: DraftValues; observations: string },
): boolean {
  const unsaved = keys.some(
    (key) =>
      (values.other[key]?.trim() ?? "") !== (initial.other[key] ?? "") ||
      Boolean(values.student[key]?.trim() && !saved.student[key]) ||
      Boolean(values.guardian[key]?.trim() && !saved.guardian[key]),
  );
  return unsaved || Boolean(observations.trim());
}

async function commitProfiles(
  commit: SaveState["commit"],
  { values, signer }: { values: DraftValues; signer: Signer },
): Promise<StudentProfile | null> {
  const result = await commit("student", values.student);
  return result && signer === "guardian" ? commit(signer, values.guardian) : result;
}

/** One contract's file: who signs, what the record lacks, the wording and the download. */
export function useContractFile({
  profile: current,
  contract,
  terms,
  today,
}: {
  profile: StudentProfile;
  contract: FinanceContract;
  terms: Terms;
  today: string;
}): ContractFile {
  // Saving a field updates the record; the fields asked here must not disappear while typing.
  const [profile] = useState(current);
  const [initial] = useState<DraftValues>(() => ({
    ...blankValues(),
    other: contract.payerRole === "other" ? { name: contract.payerName } : {},
  }));
  const [values, setValues] = useState(initial);
  const [picked, setPicked] = useState<Signer | null>(null);
  const [options, setOptions] = useState<DocumentOptions>({
    observations: "",
    includeImageClause: false,
    waived: false,
  });
  const [issues, setIssues] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(false);
  const persistence = useDraftSave(profile, today);
  const download = useContractDownload();
  const suggested = suggestedContractSigner({
    minor: contract.studentMinor,
    hasGuardian: Boolean(profile.guardian),
    payer: contract.payerRole,
  });
  const signer = picked ?? suggested;
  const people: Signer[] = signer === "student" ? ["student"] : ["student", signer];
  const settings = { signer, other: values.other, terms, today, options };

  function changed(): void {
    setIssues([]);
    download.reset();
  }
  async function generate(kind: DownloadKind): Promise<void> {
    if (checking || download.state === "pending") return;
    if (hasInvalidFields(profile, { people, values, today })) {
      setRevision((count) => count + 1);
      return;
    }
    setChecking(true);
    try {
      const saved = await commitProfiles(persistence.commit, { values, signer });
      if (!saved) return;
      const input = documentInput(saved, settings);
      const missing = missingStudentContractFields(input);
      setIssues(missing);
      if (missing.length > 0) return;
      void download.download(kind, {
        input,
        request: {
          contractId: contract.id,
          studentId: profile.id,
          signer,
          studentValues: {},
          partyValues: signer === "other" ? otherParty(values.other) : {},
          ...options,
        },
      });
    } finally {
      setChecking(false);
    }
  }

  return {
    profile,
    today,
    terms,
    signer,
    suggested,
    pickSigner: (next) => {
      setPicked(next);
      setRevision(0);
      changed();
    },
    people,
    values,
    setValue: (who, { key, value }) => {
      setValues((previous) => ({ ...previous, [who]: { ...previous[who], [key]: value } }));
      changed();
    },
    persistence,
    options,
    setOptions: (next) => {
      setOptions(next);
      changed();
    },
    issues,
    revision,
    checking,
    download,
    input: documentInput(current, settings),
    generate,
    dirty: hasUnsavedText(values, {
      saved: persistence.saved,
      initial,
      observations: options.observations,
    }),
  };
}
