import { formatDateOnlyBR } from "~/lib/format";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";

/** One open risk on a proposal; without an id, no registration is certain yet. */
export type OpenRisk = { id: string | null; start: string | null; end: string | null };
/** Names a risk in a list of choices. */
export const riskKey = ({ id }: OpenRisk): string => id ?? "proposal";

/** Of which period the risk is, so nobody closes one they did not mean to. */
export const riskName = ({ start, end }: OpenRisk): string =>
  start && end
    ? formatMessage(copyPt.renewalRiskPeriod, formatDateOnlyBR(start), formatDateOnlyBR(end))
    : copyPt.renewalRiskOfProposal;
