"use client";

import type { ReactElement } from "react";

import { useActiveStudentsBlock } from "./active-students-block";
import { BlockGrid } from "./block";
import { useClassroomRecords, useUnmarkedLessonsBlock } from "./classroom-blocks";
import { useExitReasonsBlock } from "./exit-reasons-block";
import { useOpenClassesBlock } from "./classes-block";
import { useLeadsBlock } from "./leads-block";
import { useRetentionBlock } from "./retention-block";
import { useAgesBlock, usePlacesBlock, useReenrollmentBlock } from "./school-blocks";

/* The sections of Analytics about people and classes. Counts only, so every profile reads them. */

const ALL = 40;
const CLASS_ROWS = 16;

export function StudentsSection(): ReactElement {
  const retention = useRetentionBlock();
  const reasons = useExitReasonsBlock();
  const active = useActiveStudentsBlock();
  const ages = useAgesBlock();
  const reenrollment = useReenrollmentBlock({ limit: ALL });
  return (
    <BlockGrid
      rows={[
        { blocks: [retention] },
        { blocks: [reasons] },
        { blocks: [reenrollment] },
        { weight: "lead", blocks: [active, ages] },
      ]}
    />
  );
}

export function PlacesSection(): ReactElement {
  const places = usePlacesBlock({ limit: ALL });
  const classes = useOpenClassesBlock({ limit: CLASS_ROWS });
  return <BlockGrid rows={[{ blocks: [places] }, { blocks: [classes] }]} />;
}

export function LeadsSection(): ReactElement {
  return <BlockGrid rows={[{ blocks: [useLeadsBlock({ limit: ALL })] }]} />;
}

export function ClassroomSection({ today }: { today: string }): ReactElement {
  const lessons = useUnmarkedLessonsBlock(today);
  const { presence, grades } = useClassroomRecords();
  return (
    <BlockGrid rows={[{ blocks: [lessons] }, { weight: "lead", blocks: [presence, grades] }]} />
  );
}
