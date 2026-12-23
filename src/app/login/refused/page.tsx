import type { Metadata } from "next";
import { logIn } from "@/auth";
import { PrimaryButton } from "@/ui";

export const metadata: Metadata = { title: "Not logged in" };

// Errors that mean "GitHub worked, but this is someone else".
const wrongAccount = new Set(["not_the_learner", "account_not_linked"]);

interface Props {
  searchParams: Promise<{ error?: string | string[] }>;
}

export default async function RefusedPage({ searchParams }: Props) {
  const { error } = await searchParams;
  const isWrongAccount = typeof error === "string" && wrongAccount.has(error);
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center px-5 py-10 sm:px-8">
      <h1>{isWrongAccount ? "This GitHub account can’t log in" : "Login did not finish"}</h1>
      <p className="text-muted mt-5 mb-8 max-w-[46ch] text-xl leading-normal">
        {isWrongAccount
          ? "Learning OS is private and opens for one GitHub account only. Nothing about this account was saved."
          : "GitHub did not confirm the login, or it took too long. You are not logged in."}
      </p>
      <form action={logIn}>
        <PrimaryButton>{isWrongAccount ? "Use another account" : "Log in with GitHub"}</PrimaryButton>
      </form>
    </main>
  );
}
