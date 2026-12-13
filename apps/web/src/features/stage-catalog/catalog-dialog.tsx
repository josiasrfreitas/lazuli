"use client";
import copyPt from "../../i18n/pt";
import { useState } from "react";
import type { RouterInputs } from "@lazuli/api";
import { FormRow, FormSection } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { Choice, EditorForm, TextField, formText } from "./editor-form";
import styles from "./workspace.module.css";

type BookParent = { stageId: string; lessonId: string; context: string };
export type BookDialogState =
  | { action: "lesson"; stageId: string; lesson?: { id: string; title: string } }
  | (BookParent & { action: "part"; part?: { id: string; title: string } })
  | (BookParent & { action: "page"; partId?: string; page?: { id: string; number: number } })
  | (BookParent & {
      action: "pageActivity";
      partId?: string;
      pageId: string;
      activity?: { id: string; title: string };
    });

export type CatalogDialogState =
  | { action: "createTrack" }
  | { action: "createStage"; trackId: string; trackName: string }
  | { action: "editStage"; id: string; name: string; internalCode: string }
  | BookDialogState
  | { action: "legacy"; target: "track" | "stage"; id: string; name: string };
type CatalogInput = RouterInputs["teachingPrograms"]["editCatalog"];
export function CatalogDialog({
  item,
  stageLabel,
  onClose,
  afterSave,
}: {
  item: CatalogDialogState;
  stageLabel?: string;
  onClose: () => void;
  afterSave?: (id: string) => void;
}): React.JSX.Element {
  const utils = trpc.useUtils();
  const mutation = trpc.teachingPrograms.editCatalog.useMutation();
  return (
    <EditorForm
      title={dialogHeading(item)}
      description={[stageLabel, "context" in item && item.context].filter(Boolean).join(" · ")}
      saveLabel={item.action === "legacy" ? copyPt.markAsLegacy : copyPt.save}
      onClose={onClose}
      onSave={async (data) => {
        const result = await mutation.mutateAsync(catalogInput(item, data));
        if ("stageId" in item) {
          await utils.teachingPrograms.detail.invalidate({ id: item.stageId });
          if (item.action === "lesson")
            await Promise.all([
              utils.teachingPrograms.catalog.invalidate(),
              utils.teachingPrograms.directory.invalidate(),
            ]);
        } else {
          await Promise.all([utils.teachingPrograms.invalidate(), utils.classes.invalidate()]);
        }
        afterSave?.(result.id);
      }}
    >
      <CatalogFields item={item} />
    </EditorForm>
  );
}

function catalogInput(item: CatalogDialogState, data: FormData): CatalogInput {
  switch (item.action) {
    case "createTrack": {
      return {
        action: item.action,
        name: formText(data, "name"),
        ageGroup: formText(data, "age") === "CHILD" ? "CHILD" : "ADULT",
      };
    }
    case "createStage": {
      return {
        action: item.action,
        trackId: item.trackId,
        name: formText(data, "name"),
        internalCode: formText(data, "code"),
      };
    }
    case "editStage": {
      return {
        action: item.action,
        id: item.id,
        name: formText(data, "name"),
        internalCode: formText(data, "code"),
      };
    }
    case "legacy": {
      return { action: item.action, target: item.target, id: item.id };
    }
    default: {
      return bookInput(item, data);
    }
  }
}
export function CatalogFields({ item }: { item: CatalogDialogState }): React.JSX.Element {
  switch (item.action) {
    case "createTrack": {
      return <TrackFields />;
    }
    case "createStage":
    case "editStage": {
      return <StageIdentification item={item} />;
    }
    case "legacy": {
      return (
        <p>
          <strong>{item.name}</strong>
          {item.target === "track"
            ? " " + copyPt.andAllStagesTrackWillComeOptionsNewClasses
            : " " + copyPt.willNoLongerBeAvailableForNewClasses}{" "}
          {copyPt.classesProgressContinueHaveAccessMaterial}
        </p>
      );
    }
    default: {
      return <BookFields item={item} />;
    }
  }
}

function TrackFields(): React.JSX.Element {
  const [age, setAge] = useState("ADULT");
  return (
    <>
      <TextField
        name="name"
        label={copyPt.trackName}
        placeholder={copyPt.eGEnglishMain}
        required
        maxLength={180}
      />
      <Choice
        name="age"
        label={copyPt.public}
        options={[
          { value: "ADULT", label: "Adulto/adolescente" },
          { value: "CHILD", label: copyPt.childrensProgram },
        ]}
        value={age}
        onChange={setAge}
      />
    </>
  );
}

function StageIdentification({
  item,
}: {
  item: Extract<CatalogDialogState, { action: "createStage" | "editStage" }>;
}): React.JSX.Element {
  return (
    <FormSection title={item.action === "createStage" ? item.trackName : copyPt.identification}>
      <div className={styles.identification}>
        <FormRow>
          <TextField
            name="name"
            label={copyPt.nameOfTheTrainee}
            placeholder={copyPt.eGEssentials1}
            required
            maxLength={180}
            defaultValue={item.action === "editStage" ? item.name : ""}
          />
          <TextField
            name="code"
            label={copyPt.code}
            placeholder={copyPt.eGE1}
            required
            maxLength={40}
            defaultValue={item.action === "editStage" ? item.internalCode : ""}
          />
        </FormRow>
      </div>
    </FormSection>
  );
}

function dialogHeading(item: CatalogDialogState): string {
  const headings = {
    createTrack: copyPt.newTrack,
    createStage: copyPt.addStage,
    editStage: copyPt.editStage,
    lesson: item.action === "lesson" && item.lesson ? copyPt.editLesson : copyPt.addLesson,
    part: item.action === "part" && item.part ? copyPt.editPart : copyPt.addPart,
    page: item.action === "page" && item.page ? copyPt.editPage : copyPt.addPage,
    pageActivity:
      item.action === "pageActivity" && item.activity
        ? copyPt.editPageActivity
        : copyPt.addActivityToPage,
    legacy: copyPt.markAsLegacyQuestion,
  };
  return headings[item.action];
}

function bookInput(item: BookDialogState, data: FormData): CatalogInput {
  switch (item.action) {
    case "lesson": {
      return {
        action: item.action,
        stageId: item.stageId,
        lessonId: item.lesson?.id,
        title: formText(data, "title"),
      };
    }
    case "part": {
      return {
        action: item.action,
        stageId: item.stageId,
        lessonId: item.lessonId,
        partId: item.part?.id,
        title: formText(data, "title"),
      };
    }
    case "page": {
      return {
        action: item.action,
        stageId: item.stageId,
        lessonId: item.lessonId,
        partId: item.partId,
        pageId: item.page?.id,
        number: Number(formText(data, "number")),
      };
    }
    case "pageActivity": {
      return {
        action: item.action,
        stageId: item.stageId,
        lessonId: item.lessonId,
        partId: item.partId,
        pageId: item.pageId,
        pageActivityId: item.activity?.id,
        title: formText(data, "title"),
      };
    }
  }
}

function BookFields({ item }: { item: BookDialogState }): React.JSX.Element {
  switch (item.action) {
    case "lesson": {
      return (
        <TextField
          name="title"
          label={copyPt.lessonTitle}
          placeholder={copyPt.eGLesson1Greetings}
          required
          maxLength={180}
          defaultValue={item.lesson?.title}
        />
      );
    }
    case "part": {
      return (
        <TextField
          label={copyPt.partName}
          name="title"
          placeholder={copyPt.eGPartA}
          defaultValue={item.part?.title}
          maxLength={80}
          required
        />
      );
    }
    case "page": {
      return (
        <div className={styles.pageNumberField}>
          <TextField
            label={copyPt.pageNumber}
            name="number"
            type="number"
            inputMode="numeric"
            min={1}
            max={2_147_483_647}
            placeholder={copyPt.example18}
            defaultValue={item.page?.number}
            required
          />
        </div>
      );
    }
    case "pageActivity": {
      return (
        <TextField
          label={copyPt.titleOfActivity}
          name="title"
          placeholder={copyPt.exampleExercise2}
          defaultValue={item.activity?.title}
          maxLength={180}
          required
        />
      );
    }
  }
}
