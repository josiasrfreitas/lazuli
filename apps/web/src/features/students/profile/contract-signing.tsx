import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import type { FinanceContract } from "./contract-conditions";
import { DraftPersonFields } from "./contract-draft-fields";
import { missingKeys, requiredKey, type Signer } from "./contract-draft-logic";
import type { ContractFile } from "./contract-file-model";
import styles from "./contract-file.module.css";

/** Who signs comes chosen, with the reason; below it, only what the record still lacks. */
export function ContractSigning({
  file,
  contract,
  headingId,
}: {
  file: ContractFile;
  contract: FinanceContract;
  headingId: string;
}): ReactElement {
  const { signer, suggested, people, profile } = file;
  // A missing complement or second document does not stop the file, so it is not asked here.
  const incomplete = people.filter((who) => {
    const absent = missingKeys(profile, who);
    return absent.some((key) => requiredKey(key, { absent, values: {} }));
  });
  return (
    <section className={styles.signer} aria-labelledby={headingId} data-record-focus="">
      <h3 id={headingId}>{copyPt.whoSigns}</h3>
      <SegmentedControl
        size="sm"
        wrap
        aria-labelledby={headingId}
        value={signer}
        onValueChange={(value) => {
          if (value === "student" || value === "guardian" || value === "other")
            file.pickSigner(value);
        }}
      >
        <SegmentedControlItem value="student" disabled={contract.studentMinor}>
          {copyPt.student}
        </SegmentedControlItem>
        <SegmentedControlItem value="guardian" disabled={!profile.guardian}>
          {copyPt.guardian}
        </SegmentedControlItem>
        <SegmentedControlItem value="other">{copyPt.someoneElse}</SegmentedControlItem>
      </SegmentedControl>
      <p key={signer} className={motion.fade}>
        {signer === suggested ? reason(signer, { file, contract }) : copyPt.chosenByYou}
      </p>
      {incomplete.length > 0 && (
        <div className={`${styles.missing} ${motion.enter}`}>
          <p>{copyPt.missingForTheContractFile}</p>
          {incomplete.map((who) => (
            <DraftPersonFields
              key={who}
              who={who}
              title={personTitle(who, file)}
              absent={missingKeys(profile, who)}
              values={file.values[who]}
              saved={file.persistence.saved[who]}
              pending={file.persistence.pending[who]}
              today={file.today}
              submitted={file.revision > 0}
              onChange={(key, value) => file.setValue(who, { key, value })}
              onCommit={(key, value) => {
                if (who !== "other") void file.persistence.saveField(who, { key, value });
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function reason(
  signer: Signer,
  { file: { profile }, contract }: { file: ContractFile; contract: FinanceContract },
): string {
  if (signer === "guardian")
    return formatMessage(
      contract.studentMinor ? copyPt.formatSignerOfAMinor : copyPt.formatSignerIsPayer,
      profile.guardian?.fullName ?? "",
    );
  if (signer === "student")
    return formatMessage(copyPt.formatStudentSignsAndPays, profile.contact.fullName);
  return contract.payerRole === "other"
    ? formatMessage(copyPt.formatSignerIsPayer, contract.payerName)
    : copyPt.noGuardianOnFile;
}

function personTitle(who: Signer, { profile }: ContractFile): string {
  if (who === "student") return `${copyPt.student} · ${profile.contact.fullName}`;
  if (who === "guardian") return `${copyPt.guardian} · ${profile.guardian?.fullName ?? ""}`;
  return copyPt.someoneElseThisContractOnly;
}
