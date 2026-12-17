import type { StaffRole } from "@lazuli/auth/roles";
import type { ReactNode } from "react";

import type { GroupEditing } from "../pending-groups";
import type { PendingState } from "../pending-panel";
import type { PinnableView } from "./pinnable";
import type { PinContext } from "./pinned-card";
import type { PreferencesHandle } from "./preferences-store";

/** What every part of the Início works with. */
export type HomeKit = {
  role: StaffRole;
  handle: PreferencesHandle;
  offered: readonly PinnableView[];
  pinContext: PinContext;
  pending: PendingState;
  editing: boolean;
  groupEditing: GroupEditing | null;
  /** The personalization bar while editing; null otherwise. */
  bar: ReactNode;
};
