import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@lazuli/ui";

import { StatusScreen } from "~/components/status-screen/status-screen";

export const metadata: Metadata = {
  title: "Página não encontrada",
};

/**
 * Any address the app does not know, and any `notFound()` without a closer
 * boundary. It renders in the root layout, outside the shell, like `/403`, so
 * it reads the same whether or not the visitor is signed in; "/" then sends a
 * visitor without a session to the login.
 */
export default function NotFound(): ReactNode {
  return (
    <StatusScreen
      actions={
        <Button nativeButton={false} render={<Link href="/" />} size="lg">
          Voltar ao início
        </Button>
      }
      code="Erro 404"
      title="Página não encontrada"
    >
      O endereço pode estar incorreto ou a página pode ter sido removida.
    </StatusScreen>
  );
}
