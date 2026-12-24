"use client";

import { useEffect } from "react";
import { clearDrafts } from "./drafts";

/** On the login page after a log out that worked: what was typed in and not saved leaves this browser. */
export function ForgetWords() {
  useEffect(clearDrafts, []);
  return null;
}
