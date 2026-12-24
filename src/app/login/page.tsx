import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLearner, hasJustLoggedOut, logIn } from "@/auth";
import { PathAhead, PrimaryButton } from "@/ui";
import { ForgetWords } from "../(learner)/parked/forget-words";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage() {
  if (await getLearner()) redirect("/");
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center items-center gap-x-12 gap-y-8 px-5 py-10 sm:px-8 md:grid-cols-[1fr_1.1fr]">
      {(await hasJustLoggedOut()) && <ForgetWords />}
      <div>
        <h1>Learning OS</h1>
        <p className="text-muted mt-5 mb-8 max-w-[34ch] text-xl leading-normal">
          Short lessons, one at a time. This is a private app for one learner.
        </p>
        <form action={logIn}>
          <PrimaryButton>Log in with GitHub</PrimaryButton>
        </form>
      </div>
      <PathAhead className="w-full max-w-56 md:max-w-sm md:justify-self-center" />
    </main>
  );
}
