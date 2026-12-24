import "server-only";
import { getAuth } from "./better-auth";

export { findLearnerId } from "./better-auth";
export { logIn, logOut } from "./actions";
export { getLearner, hasJustLoggedOut, requireLearner, withLearner, type Learner } from "./guard";

/** Handles GitHub sending the browser back after a login. */
export async function finishLogIn(request: Request): Promise<Response> {
  return (await getAuth()).handler(request);
}
