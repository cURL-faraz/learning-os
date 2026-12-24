"use client";

import { useEffect } from "react";
import { forgetKeepers } from "../notes/keepers";
import { clearDrafts } from "./drafts";

/** On the login page after a log out that worked: what was typed in and not saved leaves this browser. */
export function ForgetWords() {
  useEffect(() => {
    forgetKeepers();
    clearDrafts();
  }, []);
  return null;
}
