"use client";
import { useRef, type ReactElement } from "react";
import { Undo2 } from "lucide-react";
import { Badge, Button, InlineSkeleton, toastManager } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { saoPauloDateOnly } from "@lazuli/domain";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import styles from "./contract-history.module.css";

type Entry = RouterOutputs["finance"]["contractRestructureHistory"][number];

/** Every change made to the contract, newest first, each one reversible while nothing rests on it. */
export function ContractHistory({
  contractId,
  onUndone,
}: {
  contractId: string;
  onUndone: () => Promise<void>;
}): ReactElement {
  const utils = trpc.useUtils();
  const history = trpc.finance.contractRestructureHistory.useQuery(
    { contractId },
    { staleTime: 0, refetchOnWindowFocus: false },
  );
  /** One identity per record, so a retry never undoes twice. */
  const commands = useRef(new Map<string, string>());
  const undo = trpc.finance.undoContractRestructure.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.finance.invalidate(),
        utils.students.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      toastManager.add({ title: copyPt.contractChangeUndone, type: "success" });
      await onUndone();
    },
    // What was on screen is out of date: the list says what can still be undone.
    onError: () => void history.refetch(),
  });
  function run(restructureId: string): void {
    const commandId = commands.current.get(restructureId) ?? crypto.randomUUID();
    commands.current.set(restructureId, commandId);
    undo.mutate({ contractId, restructureId, commandId });
  }
  if (history.isPending) return <InlineSkeleton shape="block" className="h-24 w-full" />;
  if (history.isError)
    return (
      <p role="alert">
        {history.error.message}{" "}
        <Button type="button" variant="link" size="inline" onClick={() => void history.refetch()}>
          {copyPt.tryAgain2}
        </Button>
      </p>
    );
  if (history.data.length === 0)
    return <p className={styles.empty}>{copyPt.contractHistoryEmpty}</p>;
  return (
    <>
      {undo.error && (
        <p role="alert" className={styles.error}>
          {undo.error.message}
        </p>
      )}
      <ol className={styles.history} aria-label={copyPt.changeHistory}>
        {history.data.map((entry) => (
          <HistoryEntry
            key={entry.id}
            entry={entry}
            pending={undo.isPending && undo.variables.restructureId === entry.id}
            disabled={undo.isPending}
            onUndo={() => run(entry.id)}
          />
        ))}
      </ol>
    </>
  );
}

function HistoryEntry({
  entry,
  pending,
  disabled,
  onUndo,
}: {
  entry: Entry;
  pending: boolean;
  disabled: boolean;
  onUndo: () => void;
}): ReactElement {
  const { reason, changes, undone, undoBlockedBy, kind } = entry;
  const lines = changes?.split("; ") ?? [];
  const made = formatDateOnlyBR(saoPauloDateOnly(entry.createdAt));
  return (
    <li className={styles.entry} data-undone={undone || undefined}>
      <div className={styles.facts}>
        <p className={styles.reason}>{reason}</p>
        <p className={styles.author}>
          {entry.actorName} · {made}
        </p>
        {lines.length > 0 && (
          <details>
            <summary>{formatMessage(copyPt.formatContractHistoryChanges, lines.length)}</summary>
            <ul>
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        )}
        {undoBlockedBy && !undone && kind !== "UNDO" && (
          <p className={styles.author}>{undoBlockedBy}</p>
        )}
      </div>
      {undone && <Badge variant="neutral">{copyPt.contractHistoryUndone}</Badge>}
      {!undoBlockedBy && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          aria-label={formatMessage(copyPt.formatContractHistoryUndo, reason)}
          loading={pending}
          disabled={disabled}
          onClick={onUndo}
        >
          <Undo2 aria-hidden="true" /> {copyPt.undo}
        </Button>
      )}
    </li>
  );
}
