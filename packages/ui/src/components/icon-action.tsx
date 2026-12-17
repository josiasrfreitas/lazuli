import type { ReactElement, ReactNode } from "react";

import { cn } from "../lib/utils";
import { Button, type ButtonProps } from "./button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

export type IconActionProps = Omit<ButtonProps, "aria-label" | "children" | "size" | "title"> & {
  /** The whole action, with its object: "Editar anotação". */
  label: string;
  /** What shows on hover and focus, when fewer words are enough. */
  hint?: ReactNode;
  icon: ReactNode;
  size?: "icon-sm" | "icon-md" | "icon-lg";
};

/** A button with only an icon, for actions repeated in a list. It always says what it does. */
export function IconAction({
  label,
  hint = label,
  icon,
  size = "icon-sm",
  variant = "ghost",
  className,
  ...props
}: IconActionProps): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={label}
        render={
          <Button
            {...props}
            className={cn("aria-pressed:bg-accent aria-pressed:text-accent-foreground", className)}
            size={size}
            variant={variant}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
