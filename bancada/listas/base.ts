import type { TransactionClient } from "../../packages/db/src/index.js";
import type { Gate } from "../chat/gate.js";
import type { Row } from "../chat/contract.js";
import { today } from "../chat/fixture.js";
export type Context = {
  tx: TransactionClient;
  id: (key?: string | null) => string | null;
  de?: string;
  ate?: string;
  range: { gte?: Date; lte?: Date };
  g: Gate;
};
export function lista(paths: string, meaning: string, read: (c: Context) => Promise<Row[]>) {
  return { paths: paths.split(" "), meaning, read };
}
export function iso(d: Date | string) {
  return typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
}
export function data(d: Date | string) {
  const dia = iso(d);
  return {
    data: dia,
    mes: dia.slice(0, 7),
    dia_semana: ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][
      new Date(dia).getUTCDay()
    ],
  };
}
export function hora(d: Date | string) {
  const hora = typeof d === "string" ? d.slice(0, 5) : d.toISOString().slice(11, 16);
  return { hora, turno: hora < "12:00" ? "manhã" : hora < "18:00" ? "tarde" : "noite" };
}
export function idade(d: Date | null) {
  if (!d) return null;
  const s = iso(d);
  return Number(today.slice(0, 4)) - Number(s.slice(0, 4)) - Number(today.slice(5) < s.slice(5));
}
