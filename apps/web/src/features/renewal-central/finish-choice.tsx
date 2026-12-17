import { useState, type ReactElement } from "react";

import { GraduationCap } from "lucide-react";

import {
  Button,
  InlineSkeleton,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { useDecide } from "./commands";
import type { Person, PersonDetail } from "./model";

type Stage = PersonDetail["stages"][number];

/** The first stage of every other track: where someone who goes on would start. */
function otherTracks(stages: readonly Stage[], trackId: string | null): Stage[] {
  const firsts = new Map<string, Stage>();
  for (const stage of stages)
    if (stage.trackId !== trackId && !firsts.has(stage.trackId)) firsts.set(stage.trackId, stage);
  return [...firsts.values()];
}

/** The two ways out of the last stage: the course ends, or it goes on in another track. */
export function FinishChoice({
  person,
  semesterId,
  compact = false,
}: {
  person: Person;
  semesterId: string;
  compact?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { run, busy } = useDecide(semesterId);
  const detail = trpc.semesterOrganization.central.person.useQuery(
    { semesterId, id: person.id },
    { enabled: open },
  );
  const selection = [{ id: person.id, version: person.version }];
  const tracks = detail.data ? otherTracks(detail.data.stages, person.trackId) : undefined;
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        aria-label={formatMessage(copyPt.renewalChoose, person.name)}
        render={
          <Button size={compact ? "icon-sm" : "sm"} variant={compact ? "secondary" : "primary"} />
        }
      >
        {compact ? <GraduationCap aria-hidden="true" /> : copyPt.renewalDecide}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid grid-cols-[minmax(0,1fr)] gap-2" size="sm">
        <PopoverTitle>{copyPt.endOfTrail}</PopoverTitle>
        <Button
          disabled={busy}
          onClick={() => {
            setOpen(false);
            void run({ action: "finish", selection }, copyPt.renewalActFinished);
          }}
          size="sm"
        >
          {copyPt.renewalFinishesCourse}
        </Button>
        <p className="pt-1 text-caption text-muted-foreground">{copyPt.renewalGoesOnIn}</p>
        {tracks === undefined && <InlineSkeleton className="h-8" shape="block" />}
        {tracks?.map((stage) => (
          <Button
            key={stage.id}
            disabled={busy}
            onClick={() => {
              setOpen(false);
              void run(
                { action: "changeTrack", stageId: stage.id, selection },
                formatMessage(copyPt.renewalTrackChanged, stage.name),
              );
            }}
            size="sm"
            title={stage.track.name}
            variant="secondary"
          >
            <span className="truncate">{stage.name}</span>
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
