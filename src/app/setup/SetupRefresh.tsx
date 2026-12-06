"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reads the status again every few seconds, so a step turns done as it is finished. */
export default function SetupRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
