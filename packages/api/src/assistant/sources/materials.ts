import { MaterialPayment, MaterialPriceCategory } from "@lazuli/db/prisma";
import {
  materialSaleParties,
  materialSalePartiesSelect,
  purchasedBooks,
  studentMaterialSaleWhere,
} from "@lazuli/db/material-purchases";
import { saoPauloDateOnly } from "@lazuli/domain";
import { catalogLabels } from "./labels.js";
import {
  category,
  field,
  label,
  limit,
  person,
  quantity,
  reference,
  stage,
  type Source,
} from "./contract.js";
import { calendarDate, calendarFields, cents, complete, instantRange } from "./events.js";

export const materials: Source = {
  subject: "pedidos de material",
  key: "lista_materiais",
  example: "metodo=CASH",
  meaning:
    "Pedido de material por data de aquisição, quantidade de livros e valor cobrado. Títulos pelos códigos dos estágios no catálogo. Não há registro de estoque ou entrega.",
  date: { column: "data", basis: "event", meaning: "Data de aquisição do material." },
  paths: ["finance.studentMaterials"],
  capabilities: ["contracts-receivables", "revenue-totals"],
  columns: {
    ...calendarFields,
    pedido: field("Pedido", reference),
    contrato: field("Contrato", reference),
    pagador: field("Pagador", person),
    aluno: field("Aluno", person),
    categoria: field(
      "Categoria",
      category(Object.values(MaterialPriceCategory), { CHILD: "Infantil", ADULT: "Adulto" }),
    ),
    metodo: field(
      "Pagamento",
      category(Object.values(MaterialPayment), { CASH: "À vista", INSTALLMENTS: "Parcelado" }),
    ),
    livros: field("Livros", quantity("count")),
    estagio: field("Estágio", stage),
    valor_reais: field("Valor cobrado", quantity("reais")),
    titulos: field("Códigos dos livros", label),
  },
  async query(context) {
    const { tx, references, personIds } = context;
    const ids = personIds?.get("aluno");
    const payers = personIds?.get("pagador");
    const students = await tx.student.findMany({
      where: { deletedAt: null, ...(ids && { id: { in: [...ids] } }) },
      select: { id: true },
    });
    const rows = await tx.materialOrder.findMany({
      where: {
        AND: [
          studentMaterialSaleWhere(students.map((row) => row.id)),
          {
            order: {
              createdAt: instantRange(context),
              ...(payers && {
                OR: [
                  { contract: { payerId: { in: [...payers] } } },
                  { payerId: { in: [...payers] } },
                ],
              }),
            },
          },
        ],
      },
      select: {
        stageId: true,
        category: true,
        payment: true,
        chargedAmountCents: true,
        items: { select: { stageId: true }, orderBy: { position: "asc" } },
        order: {
          select: {
            id: true,
            createdAt: true,
            contractId: true,
            ...materialSalePartiesSelect,
          },
        },
      },
      take: limit + 1,
    });
    const labels = await catalogLabels(context);
    return complete(rows).map((row) => {
      const books = purchasedBooks(row.items, { stageId: row.stageId });
      const codes = books.map((book) => labels.stage(book.stageId));
      const { order } = row;
      const { studentId, payerId } = materialSaleParties(order);
      return {
        ...calendarDate(saoPauloDateOnly(order.createdAt)),
        pedido: references.token(order.id),
        contrato: order.contractId ? references.token(order.contractId) : null,
        pagador: payerId ? references.token(payerId) : null,
        aluno: studentId ? references.token(studentId) : null,
        categoria: row.category,
        metodo: row.payment,
        livros: books.length,
        estagio: books.length === 1 ? (codes[0] ?? null) : null,
        valor_reais: (row.chargedAmountCents ?? 0) / cents,
        titulos: codes.join(", ") || null,
      };
    });
  },
};
