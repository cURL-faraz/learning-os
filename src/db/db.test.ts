import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import { learner, openDatabase, type Db } from "./index";

const row = { id: "l1", name: "Learner", email: "learner@example.test" };

/** Repeats an existing row; Postgres itself quotes the repeated value in its error. */
async function expectNoValuesInErrors(db: Db) {
  const repeat = { ...row, id: "l2" };
  for (const attempt of [
    () => db.insert(learner).values(repeat),
    () => db.transaction((tx) => tx.insert(learner).values(repeat)),
    () => db.execute(sql`insert into learner (id, name, email) values ('l2', 'x', ${row.email})`),
    () => db.execute(sql`select ${row.email}::int`),
  ]) {
    const error: unknown = await attempt().then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    expect(inspect(error, { depth: null, showHidden: true })).not.toContain(row.email);
    expect(error).toMatchObject({ cause: { code: expect.stringMatching(/^(23505|22P02)$/) as string } });
  }
}

test("in memory: migrated and ready to use", async () => {
  const { db, close } = await openDatabase("pglite:memory");
  await db.insert(learner).values(row);
  expect(await db.select().from(learner)).toMatchObject([row]);
  await expectNoValuesInErrors(db);
  await close();
});

test("in a folder: rows survive reopening", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "learning-os-"));
  const first = await openDatabase(`pglite:${folder}/db`);
  await first.db.insert(learner).values(row);
  await first.close();
  const second = await openDatabase(`pglite:${folder}/db`);
  expect(await second.db.select().from(learner)).toHaveLength(1);
  await second.close();
  await rm(folder, { recursive: true });
});

test("postgres:// uses the network driver, with transactions that roll back", async () => {
  const server = await PGlite.create();
  await migrate(drizzle(server), { migrationsFolder: "drizzle" });
  const socket = new PGLiteSocketServer({ db: server, port: 0, maxConnections: 5 });
  await socket.start();
  const { db, close } = await openDatabase(`postgres://postgres@${socket.getServerConn()}/postgres`);

  await expect(
    db.transaction(async (tx) => {
      await tx.insert(learner).values(row);
      throw new Error("stop");
    }),
  ).rejects.toThrow("stop");
  expect(await db.select().from(learner)).toEqual([]);
  await db.insert(learner).values(row);
  await expectNoValuesInErrors(db);
  expect(await db.execute(sql`select 1 as one`)).toMatchObject({ rows: [{ one: 1 }] });

  await close();
  await socket.stop();
  await server.close();
});

/** The migrations up to this one, in a folder of their own. */
async function migrationsUntil(last: number): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), "learning-os-"));
  await cp("drizzle", folder, { recursive: true });
  const journal = path.join(folder, "meta/_journal.json");
  const all = JSON.parse(await readFile(journal, "utf8")) as { entries: { idx: number }[] };
  await writeFile(journal, JSON.stringify({ ...all, entries: all.entries.filter(({ idx }) => idx <= last) }));
  return folder;
}

test("later migrations come to a database with progress, change no row, and the version from before still writes", async () => {
  const client = await PGlite.create();
  const db = drizzle(client);
  const before = await migrationsUntil(2);
  await migrate(db, { migrationsFolder: before });
  await client.exec(`
    insert into learner (id, name, email) values ('l1', 'Learner', 'learner@example.test');
    insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) values ('l1', 'old', '{a,b}', '{a,b}', '2026-01-01Z'), ('l1', 'open', '{a}', null, null);
    insert into exercise_attempt (learner_id, lesson_id, exercise_id, passed, duration_ms) values ('l1', 'old', 'x', false, 5);
    insert into opened_solution (learner_id, lesson_id, exercise_id, before_passing) values ('l1', 'old', 'x', true);
    insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result) values ('l1', 'old', 'q', '{n}', '["A"]', 'not-yet');
    insert into learner_choice (learner_id, minutes, minutes_day, depth) values ('l1', 25, '2026-01-01', 'deep');
  `);
  const tables = ["learner", "lesson_progress", "exercise_attempt", "opened_solution", "question_answer", "learner_choice"];
  const read = () => Promise.all(tables.map(async (table) => (await client.query(`select * from ${table}`)).rows));
  const rows = await read();
  expect(rows.map(({ length }) => length)).toEqual([1, 2, 1, 1, 1, 1]);

  await migrate(db, { migrationsFolder: "drizzle" });
  // New columns may have come; what was there is the same.
  expect(await read()).toMatchObject(rows);
  await client.exec("insert into exercise_attempt (learner_id, lesson_id, exercise_id, passed, duration_ms) values ('l1', 'old', 'x', true, 5)");
  await client.exec("insert into skipped_exercise (learner_id, lesson_id, exercise_id) values ('l1', 'old', 'x')");
  await client.close();
  await rm(before, { recursive: true });
});
