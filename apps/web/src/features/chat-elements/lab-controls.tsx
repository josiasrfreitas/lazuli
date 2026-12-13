"use client";

import type { ChatViewAsProfile } from "@lazuli/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lazuli/ui/components/select";
import { Switch } from "@lazuli/ui/components/switch";
import { useId, type ReactElement } from "react";

import { elementsCopy } from "./copy";
import { isViewAsProfile } from "./session-store";

const VIEW_AS_ITEMS = Object.entries(elementsCopy.viewAsProfiles).map(([value, label]) => ({
  label,
  value,
}));

/**
 * Lab-only switches in the page header: the simulated profile and the tool failure. Neither is
 * product UI; the server honours the profile only for a SYSTEM_ADMIN and only to reduce access.
 */
export function LabControls({
  onSimulateFailureChange,
  onViewAsChange,
  simulateFailure,
  viewAs,
}: {
  onSimulateFailureChange: (simulate: boolean) => void;
  onViewAsChange: (viewAs: ChatViewAsProfile) => void;
  simulateFailure: boolean;
  viewAs: ChatViewAsProfile;
}): ReactElement {
  const failureId = useId();
  const viewAsId = useId();
  return (
    <div
      aria-label={elementsCopy.labControls}
      className="flex items-center gap-x-4 gap-y-2"
      role="group"
    >
      <div className="flex items-center gap-2">
        <span className="text-caption text-muted-foreground" id={viewAsId}>
          {elementsCopy.viewAs}
        </span>
        <div className="w-36">
          <Select<string>
            items={VIEW_AS_ITEMS}
            onValueChange={(next) => {
              if (next !== null && isViewAsProfile(next)) onViewAsChange(next);
            }}
            value={viewAs}
          >
            <SelectTrigger aria-labelledby={viewAsId} size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VIEW_AS_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <label
        className="flex items-center gap-2 text-caption text-muted-foreground"
        htmlFor={failureId}
      >
        <Switch
          checked={simulateFailure}
          id={failureId}
          onCheckedChange={onSimulateFailureChange}
        />
        {elementsCopy.simulateFailure}
      </label>
    </div>
  );
}
