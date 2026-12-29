import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { useId, useState, type ReactElement } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { previewStudentContract } from "@lazuli/domain";
import { Button, Checkbox, Field, Label, Textarea } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import type { ContractFile } from "./contract-file-model";
import styles from "./contract-file.module.css";

const MAX_NOTES_LENGTH = 4000;

/** The wording that changes from one contract to another, folded until someone needs it. */
export function ContractWording({ file }: { file: ContractFile }): ReactElement {
  const { options, setOptions, terms } = file;
  const asksFee = terms.enrollmentFeeCents === null;
  // Without a fee on record the file cannot be generated, so the question starts in view.
  const [open, setOpen] = useState(asksFee);
  const id = useId();
  return (
    <section className={styles.adjust}>
      <Button
        size="sm"
        variant="ghost"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden="true" /> {copyPt.adjustContractWording}
        <ChevronDown aria-hidden="true" className={motion.chevron} />
      </Button>
      <div id={id} className={motion.expand} data-open={open} inert={!open}>
        <div>
          <div className={styles.adjustBody}>
            <WordingChoices file={file} />
            <Field>
              <Label>{copyPt.contractNotes}</Label>
              <Textarea
                rows={2}
                name="observations"
                autoComplete="off"
                placeholder={copyPt.agreementsSpecificToThisContract}
                value={options.observations}
                maxLength={MAX_NOTES_LENGTH}
                onChange={(event) => setOptions({ ...options, observations: event.target.value })}
              />
            </Field>
            <WordingReview file={file} />
          </div>
        </div>
      </div>
    </section>
  );
}

function WordingChoices({ file }: { file: ContractFile }): ReactElement {
  const { options, setOptions, terms } = file;
  return (
    <>
      {terms.enrollmentFeeCents === null && (
        <label>
          <Checkbox
            checked={options.waived}
            onCheckedChange={(waived) => setOptions({ ...options, waived })}
          />
          {copyPt.iConfirmTheReEnrollmentFeeWaiver}
        </label>
      )}
      <label>
        <Checkbox
          checked={options.includeImageClause}
          onCheckedChange={(includeImageClause) => setOptions({ ...options, includeImageClause })}
        />
        {copyPt.includeClauseOnTheUseOfImageAndVoice}
      </label>
    </>
  );
}

type TotalClause = NonNullable<ReturnType<typeof previewStudentContract>["totalClause"]>;
function TotalWording({ clause: { text, schedule, rest } }: { clause: TotalClause }): ReactElement {
  return (
    <>
      <p>{text}</p>
      {schedule && (
        <ul>
          {schedule.rows.map((cells) => (
            <li key={cells[0]}>{cells.join(" · ")}</li>
          ))}
        </ul>
      )}
      {rest && <p>{rest}</p>}
    </>
  );
}

/** What the file will say from the record, to check before signing. */
function WordingReview({ file }: { file: ContractFile }): ReactElement {
  const draft = previewStudentContract(file.input);
  return (
    <div className={styles.review}>
      <p>
        {[
          draft.classLabel && formatMessage(copyPt.formatFileClass, draft.classLabel),
          draft.material && formatMessage(copyPt.formatFileBooks, draft.material.payment),
          !draft.monthlyClause &&
            !draft.totalClause &&
            draft.nominalMonthly &&
            draft.onTimeMonthly &&
            formatMessage(copyPt.formatFileMonthly, draft.nominalMonthly, draft.onTimeMonthly),
        ]
          .filter(Boolean)
          .join(". ")}
      </p>
      {draft.monthlyClause && <p>{draft.monthlyClause}</p>}
      {draft.totalClause && <TotalWording clause={draft.totalClause} />}
      {[...draft.priceConditions, ...draft.materialConditions].map((line) => (
        <p key={line}>{line}</p>
      ))}
      {draft.clauseReview.length > 0 && (
        <>
          <p>{copyPt.clausesToCheckBeforeSigning}</p>
          <ul>
            {draft.clauseReview.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
