import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import type { OrganizationBoard } from "~/features/class-formation/shared";
import type { PanelPerson } from "./use-formation-navigation";
import styles from "./formation.module.css";

export function LeadItem({
  lead,
  onSelect,
}: {
  lead: OrganizationBoard["waitingLeads"][number];
  onSelect: (person: PanelPerson, origin: HTMLElement) => void;
}): ReactElement {
  return (
    <button
      type="button"
      className={styles.item}
      data-formation-focus={`lead-${lead.id}`}
      onClick={(event) => onSelect({ kind: "lead", id: lead.id }, event.currentTarget)}
    >
      <span>
        <strong>{lead.fullName}</strong>
        <small>
          {copyPt.lead} {lead.stage?.internalCode ?? copyPt.stageTbd}
          {lead.allocationPlanId ? " " + copyPt.bulletProposedClass : ""}
        </small>
      </span>
      <ChevronRight size={14} />
    </button>
  );
}
