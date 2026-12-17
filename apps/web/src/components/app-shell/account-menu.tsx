"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, GraduationCap, LogOut, Settings, Shield } from "lucide-react";
import type { StaffIdentity, StaffRole } from "@lazuli/auth/server";
import { Avatar, Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@lazuli/ui";
import { activateExperience, experienceHome } from "~/lib/staff-experience";
import { useSignOut } from "~/lib/use-sign-out";
import { ROLE_LABELS } from "~/features/teachers/employee-labels";
import styles from "./account-menu.module.css";

/** Both full administrative roles enter the same "Administração" experience. */
function experienceLabel(role: StaffRole): string {
  return role === "SYSTEM_ADMIN" ? copyPt.administration : ROLE_LABELS[role];
}

export function AccountMenu({ identity }: { identity: StaffIdentity }): ReactJSX.Element {
  const { pending, failed, signOut } = useSignOut();
  const [open, setOpen] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [selectedRole, setSelectedRole] = useState(identity.role);
  const destination = useRef<StaffRole | null>(null);
  const roles = identity.roles ?? [identity.role];
  const switching = selectedRole !== identity.role;

  function selectRole(role: StaffRole): void {
    if (role === identity.role || switching) return;
    destination.current = role;
    setSelectedRole(role);
    setOpen(false);
  }

  function finishClose(isOpen: boolean): void {
    if (!isOpen && destination.current) {
      const role = destination.current;
      destination.current = null;
      activateExperience(role, experienceHome(role));
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen, details) => {
        if (switching) return;
        if (details.reason === "escape-key") setKeyboard(true);
        setOpen(nextOpen);
      }}
      onOpenChangeComplete={finishClose}
    >
      <AccountTrigger identity={identity} keyboard={keyboard} setKeyboard={setKeyboard} />
      <AccountMenuPanel
        {...{
          identity,
          keyboard,
          setKeyboard,
          roles,
          selectedRole,
          switching,
          selectRole,
          pending,
          failed,
          signOut,
          close: () => setOpen(false),
        }}
      />
    </Popover>
  );
}

function AccountTrigger({
  identity,
  keyboard,
  setKeyboard,
}: {
  identity: StaffIdentity;
  keyboard: boolean;
  setKeyboard: (keyboard: boolean) => void;
}): ReactJSX.Element {
  return (
    <PopoverTrigger
      aria-label={formatMessage(
        copyPt.formatAccountFor,
        identity.name,
        experienceLabel(identity.role),
      )}
      title={copyPt.accountAndProfiles}
      data-keyboard={keyboard}
      data-account-trigger
      className="cursor-pointer"
      onPointerDown={() => setKeyboard(false)}
      onKeyDown={() => setKeyboard(true)}
      render={<Button variant="ghost" size="icon-compact-responsive" />}
    >
      <span className={styles.avatar}>
        <Avatar className="bg-navigation-active text-navigation-foreground" name={identity.name} />
        <span className={styles.chevron} aria-hidden="true">
          <ChevronDown className="size-3" />
        </span>
      </span>
    </PopoverTrigger>
  );
}

type AccountMenuPanelProps = {
  identity: StaffIdentity;
  keyboard: boolean;
  setKeyboard: (keyboard: boolean) => void;
  roles: StaffRole[];
  selectedRole: StaffRole;
  switching: boolean;
  selectRole: (role: StaffRole) => void;
  pending: boolean;
  failed: boolean;
  signOut: () => Promise<void>;
  close: () => void;
};

function AccountMenuPanel(props: AccountMenuPanelProps): ReactJSX.Element {
  const { identity, keyboard, setKeyboard } = props;
  return (
    <PopoverContent
      align="end"
      positionMethod="fixed"
      size="menu"
      motion={keyboard ? "instant" : "unfold"}
      className="w-62"
      data-account-menu
      data-keyboard={keyboard}
      aria-label={copyPt.accountAndProfiles}
      onKeyDown={() => setKeyboard(true)}
    >
      <div className={styles.identity} data-menu-item>
        <PopoverTitle>{identity.name}</PopoverTitle>
        <p className={styles.email}>{identity.email}</p>
      </div>
      <AccountRoles {...props} />
      <AccountFooter {...props} />
    </PopoverContent>
  );
}

function AccountRoles({
  roles,
  selectedRole,
  switching,
  selectRole,
}: AccountMenuPanelProps): ReactJSX.Element {
  return (
    <div className={styles.roles} aria-label={copyPt.chooseProfile} aria-busy={switching}>
      <span
        className={styles.selection}
        data-two={roles.length > 1}
        data-second={roles.indexOf(selectedRole) === 1}
        aria-hidden="true"
      />
      {roles.map((role) => (
        <Button
          key={role}
          variant="ghost"
          size="md"
          className="w-full cursor-pointer justify-start"
          data-account-choice
          data-menu-item
          aria-pressed={role === selectedRole}
          disabled={switching}
          onClick={() => selectRole(role)}
        >
          {role === "TEACHER" ? (
            <GraduationCap aria-hidden="true" />
          ) : (
            <Shield aria-hidden="true" />
          )}
          {experienceLabel(role)}
          <Check className={styles.check} aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

function AccountFooter({
  pending,
  failed,
  switching,
  signOut,
  close,
}: AccountMenuPanelProps): ReactJSX.Element {
  return (
    <div className={styles.footer} data-menu-item>
      <Button
        variant="ghost"
        className="w-full cursor-pointer justify-start"
        disabled={switching}
        nativeButton={false}
        onClick={close}
        render={<Link href="/ajustes" />}
      >
        <Settings aria-hidden="true" />
        {copyPt.settings}
      </Button>
      <Button
        variant="ghost"
        className="w-full cursor-pointer justify-start"
        loading={pending}
        disabled={switching}
        onClick={() => void signOut()}
      >
        <LogOut aria-hidden="true" />
        {copyPt.signOut}
      </Button>
      {failed && (
        <p role="alert" className="text-caption text-destructive">
          {copyPt.couldNotGetOutTryAgain}
        </p>
      )}
    </div>
  );
}
