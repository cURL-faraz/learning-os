"use server";

import { requireLearner } from "@/auth";

export async function safe() {
  await requireLearner();
}

export async function open() {
  return Promise.resolve("private");
}
