"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { localDay, TIME_ZONE_COOKIE } from "./time-zone";

const YEAR = 60 * 60 * 24 * 365;

/**
 * Tells the server which time zone the learner is in, and shows the screen again when it was made for
 * another day: on a first visit, after travelling, or in a tab left open overnight.
 */
export function DayKeeper({ day }: { day: string }) {
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
      document.cookie = `${TIME_ZONE_COOKIE}=${timeZone}; path=/; max-age=${YEAR}; samesite=lax`;
      if (localDay(new Date(), timeZone) !== day) router.refresh();
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
    };
  }, [day, router]);
  return null;
}
