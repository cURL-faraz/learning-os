import { beforeEach, expect, test, vi } from "vitest";
import { logIn } from "../../../../tests/support/log-in";
import { browserCookies } from "../../../../tests/support/next-headers";

vi.mock("next/headers", () => import("../../../../tests/support/next-headers"));

beforeEach(async () => {
  browserCookies.clear();
  await logIn({});
});

const app = "http://localhost:3000";
const send = async (body: BodyInit, origin: string | null = app) => {
  const { POST } = await import("./route");
  const request = new Request(`${app}/api/study-time`, { method: "POST", body, headers: origin === null ? {} : { origin }, duplex: "half" } as RequestInit);
  return (await POST(request, { params: Promise.resolve({}) })).status;
};
const minutes = async () => (await (await import("@/studytime")).getStudyTime("me")).map(({ kind, minutes }) => [kind, minutes]);
const id = "00000000-0000-4000-8000-000000000001";

test("a full minute counts for its kind", async () => {
  expect(await send(JSON.stringify({ id, kind: "review" }))).toBe(204);
  expect(await minutes()).toEqual([["review", 1]]);
});

test.each([
  ["an amount", JSON.stringify({ id, kind: "review", minutes: 500 })],
  ["another kind", JSON.stringify({ id, kind: "sleep" })],
  ["no id", JSON.stringify({ kind: "review" })],
  ["no JSON", "minutes"],
])("a message with %s is refused", async (_, body) => {
  expect(await send(body)).toBe(400);
  expect(await minutes()).toEqual([]);
});

test.each(["https://other.example.test", "http://localhost:3001", "null", null])("a message from %s is refused", async (origin) => {
  expect(await send(JSON.stringify({ id, kind: "review" }), origin)).toBe(403);
  expect(await minutes()).toEqual([]);
});

test("a message over 1 KB is refused, and the rest of it is not read", async () => {
  let given = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      given++;
      if (given > 100) controller.error(new Error("Read too far."));
      else controller.enqueue(new TextEncoder().encode(" ".repeat(500)));
    },
  });
  expect(await send(endless)).toBe(413);
  expect(given).toBeLessThan(10);
  expect(await send(JSON.stringify({ id, kind: "review" }).padEnd(1024))).toBe(204);
  expect(await send(JSON.stringify({ id, kind: "review" }).padEnd(1025))).toBe(413);
});
