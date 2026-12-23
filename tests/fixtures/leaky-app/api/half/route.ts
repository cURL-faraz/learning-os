import { withLearner } from "@/auth";

export const GET = withLearner(() => Promise.resolve(Response.json("private")));

export function POST() {
  return Response.json("private");
}
