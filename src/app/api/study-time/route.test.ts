import { beforeEach, expect, test, vi } from "vitest";
import { logIn } from "../../../../tests/support/log-in";
import { browserCookies } from "../../../../tests/support/next-headers";

vi.mock("next/headers", () => import("../../../../tests/support/next-headers"));

beforeEach(async () => {
  browserCookies.clear();
  await logIn({});
});

const send = async (body: string) => {
  const { POST } = await import("./route");
  return (await POST(new Request("http://localhost:3000/api/study-time", { method: "POST", body }), { params: Promise.resolve({}) })).status;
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
