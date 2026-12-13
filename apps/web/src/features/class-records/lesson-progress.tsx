"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { Button, Checkbox } from "@lazuli/ui";
import { RotateCcw, X } from "lucide-react";
import { recordedActivities } from "@lazuli/domain";
import { trpc } from "~/lib/trpc";
import { QueryLoading } from "~/components/query-loading";
import { SelectControl } from "~/features/classes/form-controls";
import { PlanningBand } from "~/features/stage-planning/planning-band";
import type { Planning } from "~/features/stage-planning/shared";
import { formatDateOnlyBR } from "~/lib/format";
import type { ContentDraft } from "./content-fields";
export type LessonPlanningScope = {
  classId: string;
  progressId?: string;
  date: string;
  startTime: string;
};
type Props = {
  scope: LessonPlanningScope;
  prefix: string;
  value: ContentDraft;
  change: (value: ContentDraft) => void;
};
type Step = NonNullable<Planning["plan"]>["items"][number];
export function LessonProgress(props: Props): ReactElement | null {
  const query = trpc.planning.detail.useQuery({
    classId: props.scope.classId,
    ...(props.scope.progressId ? { progressId: props.scope.progressId } : {}),
  });
  if (query.isPending) return <QueryLoading label={copyPt.consultingPlanning} />;
  if (query.error)
    return (
      <div className="text-caption text-muted-foreground">
        {copyPt.planningIsUnavailableYouCanRegisterTheLesson}
        <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
          <RotateCcw aria-hidden />
          {copyPt.tryAgain2}
        </Button>
      </div>
    );
  if (!query.data) return null;
  const items = query.data.plan?.items ?? [];
  if (items.length === 0)
    return (
      <p className="text-caption text-muted-foreground">
        {copyPt.theAccountPagesRecordProgressLesson}
      </p>
    );
  return <LessonSelection {...props} data={query.data} items={items} />;
}

function LessonSelection({
  scope,
  prefix,
  value,
  change,
  data,
  items,
}: Props & { data: Planning; items: Step[] }): ReactElement {
  const selected = recordedActivities(value);
  const previous = data.records.find(
    (record) =>
      (record.date < scope.date || (record.date === scope.date && record.time < scope.startTime)) &&
      recordedActivities(record.content).length > 0,
  );
  const update = (next: typeof selected): void => {
    const planItems = next.map((item) => ({
      ...item,
      status: item.status ?? ("PARTIAL" as const),
    }));
    const last = planItems.at(-1);
    change({
      ...value,
      planItems,
      planItemId: last?.id ?? null,
      planItemStatus: last?.status ?? "PARTIAL",
      planItemTitle: last?.title,
    });
  };
  return (
    <div className="grid min-w-0 gap-2">
      <PlanningBand
        items={items}
        date={scope.date}
        actualId={selected.at(-1)?.id ?? previous?.content.planItemId}
        draft={selected.length > 0}
      />
      <SelectControl
        name={`${prefix}-plan-step`}
        label={copyPt.addWorkedContentOptional}
        value="none"
        choices={[
          { value: "none", label: copyPt.selectAnActivityEllipsis },
          ...items
            .filter((item) => !selected.some((selection) => selection.id === item.id))
            .map((item) => ({
              value: item.id,
              label: `${formatDateOnlyBR(item.plannedOn)} · ${item.title}`,
            })),
        ]}
        onChange={(id) => {
          const item = items.find((row) => row.id === id);
          if (item) update([...selected, { id, status: "PARTIAL", title: item.title }]);
        }}
      />
      <SelectedActivities selected={selected} items={items} update={update} />
    </div>
  );
}

function SelectedActivities({
  selected,
  items,
  update,
}: {
  selected: ReturnType<typeof recordedActivities>;
  items: Step[];
  update: (next: ReturnType<typeof recordedActivities>) => void;
}): ReactElement {
  return (
    <>
      {selected.length > 0 && (
        <p className="text-caption text-muted-foreground">
          {copyPt.markWhatHasBeenCompletedOtherContentsProgress}
        </p>
      )}
      {selected.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-caption">
            <Checkbox
              checked={item.status === "COMPLETED"}
              onCheckedChange={(checked) =>
                update(
                  selected.map((selection) =>
                    selection.id === item.id
                      ? { ...selection, status: checked ? "COMPLETED" : "PARTIAL" }
                      : selection,
                  ),
                )
              }
            />
            {items.find((selection) => selection.id === item.id)?.title ??
              item.title ??
              copyPt.contentPreviouslyRegistered}
          </label>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={formatMessage(
              copyPt.formatRemoveFromThisRecord,
              item.title ?? copyPt.content2,
            )}
            onClick={() => update(selected.filter((selection) => selection.id !== item.id))}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ))}
    </>
  );
}
