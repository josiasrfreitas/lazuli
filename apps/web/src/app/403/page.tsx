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
  title: "Acesso restrito",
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
            Voltar ao início
          </Button>
          {session === null ? null : <SignOutButton />}
        </>
      }
      before={session === null ? null : <SessionSync renderedEmail={session.user.email} />}
      code="Erro 403"
      title="Esta área é restrita"
    >
      Você não tem permissão para abrir esta página. Se isso parece um engano, fale com a
      secretaria.
    </StatusScreen>
  );
}
