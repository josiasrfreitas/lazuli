import copyPt from "../../i18n/pt";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";

import { auth } from "@lazuli/auth/server";
import { Button } from "@lazuli/ui";

import { SessionSync } from "~/components/app-shell/session-sync";
import { StatusScreen } from "~/components/status-screen/status-screen";

import { SignOutButton } from "./sign-out-button";

export const metadata: Metadata = {
  title: copyPt.restrictedAccess,
};

/**
 * Where a signed-in person lands when their role does not reach a page. It sits
 * outside the `(app)` route group on purpose: guarding the page that explains a
 * failed guard would send people round in a circle.
 */
export default async function ForbiddenPage(): Promise<ReactNode> {
  const session = await auth.getSession({ headers: await headers() });

  return (
    <StatusScreen
      actions={
        <>
          <Button nativeButton={false} render={<Link href="/" />} size="lg">
            {copyPt.backToTop}
          </Button>
          {session === null ? null : <SignOutButton />}
        </>
      }
      before={
        session === null ? null : (
          <SessionSync personId={session.user.id} renderedEmail={session.user.email} />
        )
      }
      code="Erro 403"
      title={copyPt.thisAreaIsRestricted}
    >
      {copyPt.ifSeemsLikeMistakeTalkSchoolOffice}
    </StatusScreen>
  );
}
