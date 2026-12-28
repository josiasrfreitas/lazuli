import type { ReactElement } from "react";
import { CONTRACT_PENDING } from "@lazuli/domain";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../../i18n/pt";
import type { FinanceContract } from "./contract-conditions";
import styles from "./contract-file.module.css";

/** Where the enrollment of a contract completes what its file lacks. */
export type ContractPlace = "class" | "book" | "enrollment";

const DEED: Record<ContractPlace, string> = {
  class: copyPt.chooseClass,
  book: copyPt.sellBook,
  enrollment: copyPt.openEnrollment,
};
const PLACES: Partial<Record<string, ContractPlace>> = {
  [CONTRACT_PENDING.classLabel]: "class",
  [CONTRACT_PENDING.tuition]: "enrollment",
  [CONTRACT_PENDING.firstDueDate]: "enrollment",
  [CONTRACT_PENDING.nominal]: "enrollment",
  [CONTRACT_PENDING.onTime]: "enrollment",
};
const OF_BOOKS = new Set<string>([CONTRACT_PENDING.stages, CONTRACT_PENDING.material]);

type Pending = { text: string; place?: ContractPlace | undefined };

/**
 * The stages and the installments of the material both come from the books of the contract. A
 * charge that came without saying which book it is cannot be told so afterwards.
 */
function pendingOf(issues: string[], { schedules }: FinanceContract): Pending[] {
  const rest = issues
    .filter((issue) => !OF_BOOKS.has(issue))
    .map((text) => ({ text, place: PLACES[text] }));
  if (rest.length === issues.length) return rest;
  const sales = schedules.filter(({ kind }) => kind === "MATERIAL");
  if (sales.some(({ material }) => !material))
    return [...rest, { text: copyPt.contractBookUnnamed }];
  return [
    ...rest,
    sales.length > 0
      ? { text: copyPt.contractBookMismatch, place: "enrollment" }
      : { text: copyPt.book, place: "book" },
  ];
}

/** What still stops the file, each with the way to the place that completes it. */
export function ContractFilePending({
  issues,
  contract,
  onPlace,
}: {
  issues: string[];
  contract: FinanceContract;
  onPlace: (place: ContractPlace) => void;
}): ReactElement {
  return (
    <div className={`${styles.pending} ${motion.fade}`} role="alert">
      <p>{copyPt.contractFileLacks}</p>
      <ul>
        {pendingOf(issues, contract).map(({ text, place }) => (
          <li key={text}>
            {text}
            {place ? (
              <button onClick={() => onPlace(place)} type="button">
                {DEED[place]}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
