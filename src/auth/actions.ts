"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./better-auth";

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
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
