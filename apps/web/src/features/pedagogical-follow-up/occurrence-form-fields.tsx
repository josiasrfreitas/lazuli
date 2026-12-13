import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { FormSection } from "@lazuli/ui";
import { CalendarDays, Check, FileText, MessageSquare, Tag, Zap } from "lucide-react";
import { SelectControl, TextControl } from "~/features/classes/form-controls";
import { NarrativeField } from "~/features/shared/task-form";
import { CATEGORY, dateLabel } from "./shared";
import type { OccurrenceFormModel } from "./occurrence-form-model";
import styles from "./occurrence-form.module.css";

const ISO_TIME_START_INDEX = 11;
const ISO_MINUTE_END_INDEX = 16;

export function OccurrenceFields({ model }: { model: OccurrenceFormModel }): ReactElement {
  return (
    <div className={styles.fields}>
      <SelectedLesson model={model} />
      <OccurrenceNarrative model={model} />
      <InitialResponse model={model} />
    </div>
  );
}

function SelectedLesson({ model }: { model: OccurrenceFormModel }): ReactElement {
  const { selected } = model;
  return (
    <div className={styles.selection} aria-live="polite" aria-atomic="true">
      {selected ? (
        <>
          <Check aria-hidden="true" className="size-4" />
          <div>
            <strong>{selected.className}</strong>
            <p>
              {dateLabel(selected.date)} ·{" "}
              {selected.startTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX)}–
              {selected.endTime.toISOString().slice(ISO_TIME_START_INDEX, ISO_MINUTE_END_INDEX)}
            </p>
          </div>
        </>
      ) : (
        <>
          <CalendarDays aria-hidden="true" className="size-4" />
          <p>
            {copyPt.select} {model.mobileList ? copyPt.list : copyPt.calendar2}{" "}
            {copyPt.theLessonThatHappened}
          </p>
        </>
      )}
    </div>
  );
}

function OccurrenceNarrative({ model }: { model: OccurrenceFormModel }): ReactElement {
  const { values, validation, change } = model;
  return (
    <FormSection title={copyPt.report}>
      <TextControl
        name="title"
        label={copyPt.title}
        labelIcon={<FileText aria-hidden="true" className="size-3.5" />}
        value={values.title}
        onChange={(value) => change("title", value)}
        placeholder={copyPt.eGDifficultyInListeningActivity}
        error={validation.errors.title}
      />
      <SelectControl
        name="category"
        label={copyPt.context}
        labelIcon={<Tag aria-hidden="true" className="size-3.5" />}
        value={values.category}
        onChange={(value) => change("category", value)}
        choices={Object.entries(CATEGORY).map(([value, label]) => ({ value, label }))}
        error={validation.errors.category}
      />
      <NarrativeField
        name="account"
        label={copyPt.whatHappened2}
        labelIcon={<MessageSquare aria-hidden="true" className="size-3.5" />}
        value={values.account}
        onChange={(value) => change("account", value)}
        placeholder={copyPt.describeFactsObservedContextActivity}
        error={validation.errors.account}
        rows={5}
      />
    </FormSection>
  );
}

function InitialResponse({ model }: { model: OccurrenceFormModel }): ReactElement {
  const { values, validation, change } = model;
  return (
    <NarrativeField
      name="initialResponse"
      label={copyPt.immediateActionOptional}
      labelIcon={<Zap aria-hidden="true" className="size-3.5" />}
      value={values.initialResponse}
      onChange={(value) => change("initialResponse", value)}
      placeholder={copyPt.iReTookInstructionExampleArrangedReview}
      error={validation.errors.initialResponse}
      rows={2}
    />
  );
}
