// Student, contract and class writes also link the registration, which holds them by foreign keys.
// The application never erases those rows, but the clean-up of the tests does: here, and only in
// the test database, erasing one takes its registrations along.
if (process.argv.some((argument) => /\.(?:integration|transport)\.test\./u.test(argument))) {
  const { db } = await import("@lazuli/db");
  const [installed] = await db.$queryRaw`
    SELECT 1 FROM pg_trigger WHERE tgname = 'test_forget_registrations'`;
  if (!installed) {
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_forget_registrations() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_TABLE_NAME = 'Enrollment' THEN
          DELETE FROM registration_enrollments WHERE enrollment_id = OLD.id;
          RETURN OLD;
        END IF;
        DELETE FROM registration_enrollments WHERE registration_id IN
          (SELECT id FROM registrations WHERE student_id = OLD.id);
        UPDATE "Contract" SET registration_id = NULL WHERE registration_id IN
          (SELECT id FROM registrations WHERE student_id = OLD.id);
        UPDATE registrations SET renewed_from_id = NULL WHERE student_id = OLD.id;
        DELETE FROM registrations WHERE student_id = OLD.id;
        RETURN OLD;
      END $$`);
    await db.$executeRawUnsafe(`CREATE OR REPLACE TRIGGER test_forget_links BEFORE DELETE
      ON "Enrollment" FOR EACH ROW EXECUTE FUNCTION test_forget_registrations()`);
    await db.$executeRawUnsafe(`CREATE OR REPLACE TRIGGER test_forget_registrations BEFORE DELETE
      ON "Student" FOR EACH ROW EXECUTE FUNCTION test_forget_registrations()`);
  }
  await db.$disconnect();
}
