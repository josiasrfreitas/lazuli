import { readFormationAcademics } from "@lazuli/db/formation";
import { z } from "@lazuli/validators";
import type { Prisma } from "@lazuli/db";
import { notFound } from "../../trpc/errors.js";
import { scope } from "./contracts.js";
import { readCentral } from "./read.js";
import { app, transaction } from "./transaction.js";
function historyEntry<T extends { action: string; snapshot: Prisma.JsonValue }>({
  snapshot: before,
  ...revision
}: T): Omit<T, "snapshot"> & { placed: boolean; changeTrack: boolean } {
  const state = snapshotFields(before);
  return {
    ...revision,
    /** Being in the proposal is not being in a class yet. */
    placed: Boolean(state.planId),
    changeTrack:
      revision.action === "CENTRAL_changeTrack" ||
      (revision.action === "CONTINUITY" && state.finishingDecision === "CHANGE_TRACK"),
  };
}

const snapshotFields = (snapshot: Prisma.JsonValue): Prisma.JsonObject =>
  snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : {};

export const personDetail = app
  .input(scope.extend({ id: z.string().uuid() }))
  .query(({ ctx, input }) =>
    transaction(ctx, {
      read: true,
      run: async (context) => {
        const board = await readCentral(context, input.semesterId);
        const person = board.people.find((candidate) => candidate.id === input.id);
        if (!person) throw notFound("Proposta não encontrada.");
        const { continuityReason } = await context.database.semesterPlacement.findUniqueOrThrow({
          where: { id: input.id },
          select: { continuityReason: true },
        });
        const history = await context.database.semesterPlacementRevision.findMany({
          where: { placementId: input.id },
          select: {
            action: true,
            snapshot: true,
            version: true,
            createdAt: true,
            recordedBy: { select: { name: true } },
          },
          orderBy: { version: "desc" },
        });
        const stages = await context.database.stage.findMany({
          where: {
            status: "ACTIVE",
            deletedAt: null,
            track: { status: "ACTIVE", deletedAt: null },
          },
          select: {
            id: true,
            name: true,
            trackId: true,
            sequence: true,
            track: { select: { name: true } },
          },
          orderBy: [{ trackId: "asc" }, { sequence: "asc" }],
        });
        const progress = await context.database.pedagogicalProgress.findMany({
          where: { enrollment: { studentId: person.studentId, deletedAt: null } },
          select: {
            id: true,
            startDate: true,
            endDate: true,
            stage: { select: { name: true } },
            enrollment: {
              select: {
                class: { select: { portalClassName: true, semester: { select: { name: true } } } },
              },
            },
          },
          orderBy: { startDate: "desc" },
        });
        const academics = await readFormationAcademics(context.database, {
          progressIds: progress.map((record) => record.id),
          now: context.now,
        });
        return {
          person,
          awaitingSchoolResponse:
            !person.entry &&
            !person.exit &&
            person.finishing !== "done" &&
            !person.confirmation &&
            !continuityReason &&
            !person.publishedAt,
          history: history.map((revision) => historyEntry(revision)),
          stages,
          progress: progress.map((record) => ({
            ...record,
            academics: academics.get(record.id) ?? null,
          })),
          settings: board.settings,
        };
      },
    }),
  );
