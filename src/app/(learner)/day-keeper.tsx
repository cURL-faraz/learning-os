"use client";

import { useEffect } from "react";
import { showFresh } from "./show-fresh";
import { localDay, TIME_ZONE_COOKIE } from "./time-zone";

const YEAR = 60 * 60 * 24 * 365;

/**
 * Tells the server which time zone the learner is in, and shows the screen again when it was made for
 * another day: on a first visit, after travelling, or in a tab left open overnight. When that does not get
 * through, the screen stays, and it is tried again when the learner comes back or the connection does.
 */
export function DayKeeper({ day }: { day: string }) {
  useEffect(() => {
    let isAsking = false;
    const check = () => {
      if (isAsking || document.visibilityState !== "visible") return;
      const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
      document.cookie = `${TIME_ZONE_COOKIE}=${timeZone}; path=/; max-age=${YEAR}; samesite=lax`;
      if (localDay(new Date(), timeZone) === day) return;
      isAsking = true;
      void showFresh().finally(() => { isAsking = false; });
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, [day]);
  return null;
}
