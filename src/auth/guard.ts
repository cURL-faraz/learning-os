import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getAuth, ownsAllowedAccount } from "./better-auth";

export interface Learner {
  id: string;
  name: string;
}

/** The logged-in learner, or null. To protect something, use `requireLearner` or `withLearner`. */
export const getLearner = cache(async (): Promise<Learner | null> => {
  const auth = await getAuth();
  const login = await auth.api.getSession({ headers: await headers() });
  if (!login || !(await ownsAllowedAccount(login.user.id))) return null;
  return { id: login.user.id, name: login.user.name };
});

export const LOGGED_OUT_COOKIE = "logged-out";

/** The learner logged out a moment ago. False when their login only ran out, or when the log out failed. */
export async function hasJustLoggedOut(): Promise<boolean> {
  return (await cookies()).get(LOGGED_OUT_COOKIE) !== undefined && !(await getLearner());
}

/** First line of every page, layout and server action: anyone else goes to the login page. */
export async function requireLearner(): Promise<Learner> {
  return (await getLearner()) ?? redirect("/login");
}

/** Wraps every API route handler: anyone else gets a 401. */
export function withLearner<Params>(
  handler: (request: Request, context: { params: Promise<Params>; learner: Learner }) => Promise<Response>,
) {
  return async (request: Request, context: { params: Promise<Params> }): Promise<Response> => {
    const learner = await getLearner();
    if (!learner) return Response.json({ error: "Log in first." }, { status: 401 });
    return handler(request, { params: context.params, learner });
  };
}
