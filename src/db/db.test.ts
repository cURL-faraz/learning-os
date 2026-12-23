import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import { learner, openDatabase } from "./index";

const row = { id: "l1", name: "Learner", email: "learner@example.test" };

test("in memory: migrated and ready to use", async () => {
  const { db, close } = await openDatabase("pglite:memory");
  await db.insert(learner).values(row);
  expect(await db.select().from(learner)).toMatchObject([row]);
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
  const socket = new PGLiteSocketServer({ db: server, port: 0 });
  await socket.start();
  const { db, close } = await openDatabase(`postgres://postgres@${socket.getServerConn()}/postgres`);

  await expect(
    db.transaction(async (tx) => {
      await tx.insert(learner).values(row);
      throw new Error("stop");
    }),
  ).rejects.toThrow("stop");
  expect(await db.select().from(learner)).toEqual([]);
  expect(await db.execute(sql`select 1 as one`)).toMatchObject({ rows: [{ one: 1 }] });

  await close();
  await socket.stop();
  await server.close();
});
