import { useEffect, useRef } from "react";

/** Calls it whenever the learner or the connection comes back to the page, as long as it is on. */
export function useComingBack(look: () => unknown, isOn: boolean) {
  const latest = useRef(look);
  useEffect(() => { latest.current = look; });
  useEffect(() => {
    if (!isOn) return;
    const comeBack = () => { if (document.visibilityState === "visible") latest.current(); };
    document.addEventListener("visibilitychange", comeBack);
    window.addEventListener("focus", comeBack);
    window.addEventListener("online", comeBack);
    return () => {
      document.removeEventListener("visibilitychange", comeBack);
      window.removeEventListener("focus", comeBack);
      window.removeEventListener("online", comeBack);
    };
  }, [isOn]);
}
