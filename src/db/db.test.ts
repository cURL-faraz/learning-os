import { mkdtemp, rm } from "node:fs/promises";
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
