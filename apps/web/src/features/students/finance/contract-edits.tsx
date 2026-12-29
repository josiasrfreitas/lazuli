"use client";
import { useRef, type ReactElement } from "react";
import { toastManager } from "@lazuli/ui";
import type { StudentLedger } from "@lazuli/validators";
import { saoPauloDateOnly } from "@lazuli/domain";
import { formatDateOnlyBR } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { withReason } from "./reason";
import { useLedger, useStore } from "./store";
import { enrollmentTitle } from "./texts";
import type { Ledger } from "./use-ledger-saving";
import styles from "./panel.module.css";

export type ContractEdit = NonNullable<StudentLedger["details"]["contractEdits"]>[number];

/** Newest first; one that only took another back is told by the one it took back. */
export const contractEditsOf = ({ details }: Pick<Ledger, "details">): ContractEdit[] =>
  (details.contractEdits ?? []).filter(({ isUndo }) => !isUndo).toReversed();

export function contractEditWords(
  ledger: Ledger,
  { enrollmentId, reason, changes }: ContractEdit,
): string {
  const enrollment = ledger.enrollments.find(({ id }) => id === enrollmentId);
  const title = enrollment ? enrollmentTitle(enrollment, ledger) : copyPt.contract;
  const did = formatMessage(copyPt.ledgerContractEdited, title);
  // With nothing typed the contract keeps the changes themselves, which are told below.
  return changes?.startsWith(reason) ? did : withReason(did, reason);
}

/** Made in Editar contrato: no change of this list, so each is undone by the contract. */
export function ContractEdits({ rows }: { rows: ContractEdit[] }): ReactElement {
  return (
    <>
      {rows.map((edit) => (
        <Edit edit={edit} key={edit.id} />
      ))}
    </>
  );
}

function Edit({ edit }: { edit: ContractEdit }): ReactElement {
  const ledger = useLedger();
  const { id, contractId, changes, undone } = edit;
  const lines = changes ? changes.split("; ") : [];
  return (
    <div className={styles.entry} data-undone={undone || undefined}>
      <p>{contractEditWords(ledger, edit)}</p>
      <MadeBy contractId={contractId} id={id} />
      {lines.length > 0 ? (
        <ul className={styles.values}>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {undone ? (
        <p className={styles.quiet}>{copyPt.ledgerContractEditUndone}</p>
      ) : (
        <UndoEdit contractId={contractId} restructureId={id} />
      )}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
const useHistory = (contractId: string) =>
  trpc.finance.contractRestructureHistory.useQuery(
    { contractId },
    { staleTime: 0, refetchOnWindowFocus: false },
  );

/** Who changed it and when, which the contract keeps. */
function MadeBy({ contractId, id }: Pick<ContractEdit, "contractId" | "id">): ReactElement | null {
  const entry = useHistory(contractId).data?.find((row) => row.id === id);
  if (!entry) return null;
  return (
    <p className={styles.quiet}>
      {formatMessage(
        copyPt.contractSheetChangedBy,
        entry.actorName,
        formatDateOnlyBR(saoPauloDateOnly(entry.createdAt)),
      )}
    </p>
  );
}

/** The contract says whether it can still go back, and what stands in the way when it cannot. */
function UndoEdit({
  contractId,
  restructureId,
}: {
  contractId: string;
  restructureId: string;
}): ReactElement | null {
  const { saving } = useStore();
  const utils = trpc.useUtils();
  const history = useHistory(contractId);
  /** One identity, so a retry never undoes twice. */
  const commandId = useRef<string>(undefined);
  const undo = trpc.finance.undoContractRestructure.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.finance.invalidate(),
        utils.students.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      toastManager.add({ title: copyPt.contractChangeUndone, type: "success" });
    },
    onError: () => void history.refetch(),
  });
  if (history.isError)
    return (
      <div className={styles.back}>
        <span role="alert">{history.error.message}</span>
        <button className={styles.link} onClick={() => void history.refetch()} type="button">
          {copyPt.tryAgain2}
        </button>
      </div>
    );
  const entry = history.data?.find(({ id }) => id === restructureId);
  if (entry?.undoBlockedBy) return <p className={styles.quiet}>{entry.undoBlockedBy}</p>;
  return (
    <div className={styles.back}>
      <button
        className={styles.link}
        disabled={saving || !entry || undo.isPending}
        onClick={() => {
          commandId.current ??= crypto.randomUUID();
          undo.mutate({ contractId, restructureId, commandId: commandId.current });
        }}
        type="button"
      >
        {undo.isPending ? copyPt.undoTerminationPending : copyPt.undo}
      </button>
      {undo.error ? <span role="alert">{undo.error.message}</span> : null}
    </div>
  );
}
