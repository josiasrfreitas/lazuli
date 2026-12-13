import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { CalendarDays, Clock, FileText, MessageSquare, Tag, Zap } from "lucide-react";
import { FormSection, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { NarrativeField } from "~/features/shared/task-form";
import { SelectControl, TextControl } from "~/features/classes/form-controls";
import { CATEGORY } from "./shared";
import { maskDateBR, maskTime24 } from "~/lib/masks";
import type { OccurrenceFormModel } from "./occurrence-form-model";
import styles from "./occurrence-form.module.css";

type OutsideModel = Pick<
  OccurrenceFormModel,
  | "outside"
  | "view"
  | "save"
  | "setOutside"
  | "setView"
  | "change"
  | "values"
  | "validation"
  | "mobileList"
>;

export function OccurrenceViewControl({ model }: { model: OutsideModel }): ReactElement {
  // The phone list already spans every recent lesson; only the lesson/outside choice remains.
  if (model.mobileList)
    return (
      <SegmentedControl
        size="md"
        aria-label={copyPt.whenItHappened}
        value={model.outside ? "outside" : "lesson"}
        onValueChange={(value) => {
          if (model.save.isPending || !value) return;
          model.setOutside(value === "outside");
        }}
      >
        <SegmentedControlItem value="lesson">{copyPt.inALesson}</SegmentedControlItem>
        <SegmentedControlItem value="outside">{copyPt.outOfLesson}</SegmentedControlItem>
      </SegmentedControl>
    );
  return (
    <SegmentedControl
      size="sm"
      aria-label={copyPt.backgroundOfTheIncident}
      value={model.outside ? "outside" : model.view}
      onValueChange={(value) => {
        if (model.save.isPending) return;
        model.setOutside(value === "outside");
        if (value === "day" || value === "week") model.setView(value);
        model.change("classSessionId", "");
      }}
    >
      <SegmentedControlItem value="day">{copyPt.day}</SegmentedControlItem>
      <SegmentedControlItem value="week">{copyPt.week}</SegmentedControlItem>
      <SegmentedControlItem value="outside">{copyPt.outOfLessonTitle}</SegmentedControlItem>
    </SegmentedControl>
  );
}

export function OutsideOccurrenceFields({ model }: { model: OutsideModel }): ReactElement {
  return (
    <div className={styles.outside}>
      <OccurrenceViewControl model={model} />
      <FormSection
        title={copyPt.whenDidItHappen}
        description={copyPt.useSaoPauloTimeDateTimeTitleAndDescription}
      >
        <div className={styles.outsideDateTime}>
          <TextControl
            name="occurredOn"
            label={copyPt.date}
            labelIcon={<CalendarDays aria-hidden="true" className="size-3.5" />}
            placeholder={copyPt.ddMmYyyyLabel}
            inputMode="numeric"
            value={model.values.occurredOn}
            onChange={(value) => model.change("occurredOn", maskDateBR(value))}
            error={model.validation.errors.occurredOn}
          />
          <TextControl
            name="occurredTime"
            label={copyPt.timeSlot2}
            labelIcon={<Clock aria-hidden="true" className="size-3.5" />}
            placeholder={copyPt.hhMm}
            inputMode="numeric"
            value={model.values.occurredTime}
            onChange={(value) => model.change("occurredTime", maskTime24(value))}
            error={model.validation.errors.occurredTime}
          />
          <SelectControl
            name="category"
            label={copyPt.context}
            labelIcon={<Tag aria-hidden="true" className="size-3.5" />}
            value={model.values.category}
            onChange={(value) => model.change("category", value)}
            choices={Object.entries(CATEGORY).map(([value, label]) => ({ value, label }))}
            error={model.validation.errors.category}
          />
        </div>
        <TextControl
          name="title"
          label={copyPt.title}
          labelIcon={<FileText aria-hidden="true" className="size-3.5" />}
          placeholder={copyPt.eGCulturalEventBreakOrChatWayOut}
          value={model.values.title}
          onChange={(value) => model.change("title", value)}
          error={model.validation.errors.title}
        />
        <NarrativeField
          name="account"
          label={copyPt.description}
          labelIcon={<MessageSquare aria-hidden="true" className="size-3.5" />}
          placeholder={copyPt.describeTheEventOrTheStatusAndWhatHappened}
          value={model.values.account}
          onChange={(value) => model.change("account", value)}
          error={model.validation.errors.account}
          rows={4}
        />
        <NarrativeField
          name="initialResponse"
          label={copyPt.immediateActionOptional}
          labelIcon={<Zap aria-hidden="true" className="size-3.5" />}
          placeholder={copyPt.iTalkedStudentArrangedHowFollow}
          value={model.values.initialResponse}
          onChange={(value) => model.change("initialResponse", value)}
          error={model.validation.errors.initialResponse}
          rows={2}
        />
      </FormSection>
    </div>
  );
}
