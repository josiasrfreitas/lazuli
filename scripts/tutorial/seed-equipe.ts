/**
 * Equipe fictícia do tutorial: uma secretária e uma coordenadora (ADMIN) e um professor (TEACHER).
 *
 *   node --import tsx scripts/tutorial/seed-equipe.ts
 *
 * Reexecutável: atualiza nome e papel se o e-mail já existir. Não envia e-mail; a sessão do
 * navegador é obtida por `scripts/tutorial/login-link.ts`.
 */
import {
  stagingDatabase,
  TUTORIAL_ADMIN,
  TUTORIAL_COORDINATION,
  TUTORIAL_TEACHER,
} from "./staging-guard.js";

const database = stagingDatabase();

const admin = await database.user.upsert({
  where: { email: TUTORIAL_ADMIN.email },
  create: {
    ...TUTORIAL_ADMIN,
    role: "ADMIN",
    emailVerified: true,
    employeeProfile: { create: { area: "SECRETARIAT", jobTitle: "Secretária" } },
  },
  update: { name: TUTORIAL_ADMIN.name, role: "ADMIN", isEnabled: true },
  select: { id: true },
});

const coordination = await database.user.upsert({
  where: { email: TUTORIAL_COORDINATION.email },
  create: {
    ...TUTORIAL_COORDINATION,
    role: "ADMIN",
    emailVerified: true,
    employeeProfile: { create: { area: "PEDAGOGY", jobTitle: "Coordenadora pedagógica" } },
  },
  update: { name: TUTORIAL_COORDINATION.name, role: "ADMIN", isEnabled: true },
  select: { id: true },
});

const teacher = await database.user.upsert({
  where: { email: TUTORIAL_TEACHER.email },
  create: {
    ...TUTORIAL_TEACHER,
    role: "TEACHER",
    emailVerified: true,
    employeeProfile: { create: { area: "PEDAGOGY", jobTitle: "Professor" } },
    teacherProfile: { create: { weeklyHours: 20 } },
  },
  update: { name: TUTORIAL_TEACHER.name, role: "TEACHER", isEnabled: true },
  select: { id: true },
});

console.log(
  JSON.stringify({ admin: admin.id, coordination: coordination.id, teacher: teacher.id }),
);
await database.$disconnect();
