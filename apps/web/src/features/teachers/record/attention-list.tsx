"use client";
import { useState, type ReactElement } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import motion from "~/features/catalog-blocks/motion.module.css";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { attentionItems, type AttentionItem, type AttentionTarget } from "./attention";
import type { Read, TeacherRecord } from "./format";
import { PanelError, RecordPanel } from "./panel";
import styles from "./panel.module.css";

const ICONS = { warning: TriangleAlert, danger: CircleAlert, info: Info };
const SHOWN = 4;
const LOADING_ROWS = ["first", "second", "third"];
type Go = (target: AttentionTarget) => void;

/** "Para resolver": each line is a fact and the way to resolve it. */
export function AttentionList({
  read,
  back,
  onGo,
}: {
  read: Read<TeacherRecord>;
  /** Where a class returns to. */
  back: string;
  onGo: Go;
}): ReactElement {
  const items = read.data && attentionItems(read.data, back);
  return (
    <RecordPanel
      title={copyPt.toResolve}
      busy={!items && !read.isError}
      aside={items && items.length > 0 && <span>{countLabel(items.length)}</span>}
    >
      <AttentionBody items={items} read={read} onGo={onGo} />
    </RecordPanel>
  );
}

function countLabel(count: number): string {
  return formatMessage(count === 1 ? copyPt.formatItemCount : copyPt.formatItemsCount, count);
}

function AttentionBody({
  items,
  read,
  onGo,
}: {
  items: AttentionItem[] | undefined;
  read: Read<TeacherRecord>;
  onGo: Go;
}): ReactElement {
  const [all, setAll] = useState(false);
  if (!items)
    return read.isError ? (
      <PanelError message={copyPt.couldNotLoadWhatIsPending} retry={read.refetch} />
    ) : (
      <AttentionLoading />
    );
  if (items.length === 0 && read.data?.classes.length === 0)
    return <p className={cn(styles.quiet, motion.enter)}>{copyPt.noCurrentClassToFollow}</p>;
  if (items.length === 0)
    return (
      <p className={cn(styles.quiet, motion.enter)}>
        <CircleCheck aria-hidden="true" /> {copyPt.nothingWaitingForTheTeacher}
      </p>
    );
  return (
    <>
      <ul className={cn(styles.list, styles.tasks, motion.stagger)}>
        {(all ? items : items.slice(0, SHOWN)).map((item) => (
          <AttentionRow key={item.id} item={item} onGo={onGo} />
        ))}
      </ul>
      {items.length > SHOWN && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all
            ? copyPt.showFewerRecords
            : formatMessage(copyPt.formatViewMore, items.length - SHOWN)}
        </Button>
      )}
    </>
  );
}

function AttentionRow({ item, onGo }: { item: AttentionItem; onGo: Go }): ReactElement {
  const Icon = ICONS[item.tone];
  const { action } = item;
  return (
    <li data-tone={item.tone}>
      <Icon aria-hidden="true" />
      <p>
        <strong>{item.title}</strong>
        <small>{item.detail}</small>
      </p>
      {"href" in action ? (
        <Button
          size="sm"
          variant="secondary"
          nativeButton={false}
          render={<Link href={action.href} />}
        >
          {action.label}
        </Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => onGo(action.target)}>
          {action.label}
        </Button>
      )}
    </li>
  );
}

/** The same line boxes as a row, so the facts only take the place of the bars. */
function AttentionLoading(): ReactElement {
  return (
    <ul className={cn(styles.list, styles.tasks)} aria-label={copyPt.loadingToDos}>
      {LOADING_ROWS.map((key) => (
        <li key={key}>
          <InlineSkeleton className="size-4" />
          <p>
            <strong>
              <InlineSkeleton className="w-56 max-w-full" />
            </strong>
            <small>
              <InlineSkeleton className="w-72 max-w-full" />
            </small>
          </p>
          <InlineSkeleton shape="block" className="h-8 w-24" />
        </li>
      ))}
    </ul>
  );
}
