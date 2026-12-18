"use client";
import { useRef, useEffect } from "react";
export function useLeaveGuard(dirty: boolean, message: string) {
  const saved = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const leave = (e: BeforeUnloadEvent) => {
      if (!saved.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const click = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (
        !saved.current &&
        link?.href &&
        link.target !== "_blank" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        link.href !== location.href &&
        !confirm(message)
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // The App Router handles same-document Back without a beforeunload event.
    if (!history.state?.playbookGuard)
      history.pushState({ ...history.state, playbookGuard: true }, "", location.href);
    const pop = (e: PopStateEvent) => {
      if (saved.current) return;
      e.stopImmediatePropagation();
      if (confirm(message)) {
        saved.current = true;
        history.back();
      } else history.pushState({ ...history.state, playbookGuard: true }, "", location.href);
    };
    window.addEventListener("beforeunload", leave);
    window.addEventListener("popstate", pop, true);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("popstate", pop, true);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, message]);
  return saved;
}
