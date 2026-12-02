"use client";
import { useState, type ReactElement } from "react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import {
  SupplierProofDialog,
  supplierProofPath,
  type SupplierProofTarget,
} from "./supplier-payment-proof";
import type { Payable } from "./supplier-payment-dialog";

export function SupplierPaymentHistory({ row }: { row: Payable }): ReactElement {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<SupplierProofTarget | null>(null);
  const history = trpc.finance.supplierPaymentHistory.useQuery(
    { installmentId: row.id },
    { enabled: open },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="link" />}>Histórico</DialogTrigger>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Histórico de pagamentos</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="grid gap-3 break-words">
              <p>
                {row.supplier} · {row.reason} · {formatDateOnlyBR(row.dueDate)}
              </p>
              {history.isLoading && <p role="status">Carregando pagamentos…</p>}
              {history.isError && (
                <Button variant="secondary" onClick={() => void history.refetch()}>
                  Falha ao carregar. Tentar de novo
                </Button>
              )}
              {history.data?.length === 0 && <p>Nenhum pagamento registrado.</p>}
              {history.data?.map((p) => (
                <section className="border-t border-border pt-2 text-caption" key={p.id}>
                  <h3 className="font-semibold">
                    {formatDateOnlyBR(p.paidOn)} · {p.method} · {money(p.totalCents)}
                  </h3>
                  <p>Registrado por {p.author}</p>
                  <ul className="mt-2 grid gap-1">
                    {p.allocations.map((a) => (
                      <li className="flex justify-between gap-2" key={a.installmentId}>
                        <span>
                          {a.reason} · {formatDateOnlyBR(a.dueDate)}
                          {a.installmentId === row.id && " (esta parcela)"}
                        </span>
                        <span className="shrink-0 font-numeric">{money(a.amountCents)}</span>
                      </li>
                    ))}
                  </ul>
                  {p.proof ? (
                    <SupplierProofLink id={p.id} fileName={p.proof.fileName} />
                  ) : (
                    <Button
                      size="sm"
                      variant="link"
                      onClick={() =>
                        setTarget({
                          id: p.id,
                          supplier: row.supplier,
                          description: `${formatDateOnlyBR(p.paidOn)} · ${p.method} · ${money(p.totalCents)}`,
                        })
                      }
                    >
                      Anexar comprovante
                    </Button>
                  )}
                </section>
              ))}
            </div>
          </DialogBody>
          {target && <SupplierProofDialog target={target} close={() => setTarget(null)} />}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function SupplierProofLink({ id, fileName }: { id: string; fileName: string }): ReactElement {
  return (
    <a
      className="text-interactive underline"
      href={supplierProofPath(id)}
      target="_blank"
      rel="noopener noreferrer"
    >
      Abrir comprovante · {fileName}
    </a>
  );
}
