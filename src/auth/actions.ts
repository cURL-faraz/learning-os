"use server";

import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, loginSession } from "@/db";
import { getAuth } from "./better-auth";
import { LOGGED_OUT_COOKIE } from "./guard";

export async function logIn(): Promise<never> {
  const auth = await getAuth();
  const { url } = await auth.api.signInSocial({
    body: { provider: "github", callbackURL: "/", errorCallbackURL: "/login/refused" },
    headers: await headers(),
  });
  redirect(url ?? "/login/refused");
}

export async function logOut(): Promise<never> {
  const auth = await getAuth();
  const request = { headers: await headers() };
  // Better Auth clears the cookie even when it could not delete the login session, which would then
  // live on unseen. So delete it first: a failure here throws and leaves the cookie for another try.
  const login = await auth.api.getSession(request);
  if (login) await (await getDb()).delete(loginSession).where(eq(loginSession.id, login.session.id));
  await auth.api.signOut(request);
  // For the login page, which comes next.
  (await cookies()).set(LOGGED_OUT_COOKIE, "1", { path: "/", maxAge: 60, httpOnly: true, sameSite: "lax" });
  redirect("/login");
}
