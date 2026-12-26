import { useEffect } from "react";

/** Moves a soft highlight across the glass card under the pointer and drifts the
    backdrop slightly. Skipped for touch and for people who prefer less motion. */
export function usePointerLight(): void {
  useEffect(() => {
    const allowed = window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)");
    if (!allowed.matches) {
      return;
    }
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const card = (event.target as Element | null)?.closest?.<HTMLElement>(".card");
        if (card) {
          const box = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${event.clientX - box.left}px`);
          card.style.setProperty("--my", `${event.clientY - box.top}px`);
        }
        const stage = document.querySelector<HTMLElement>(".stage");
        stage?.style.setProperty("--px", `${(0.5 - event.clientX / innerWidth) * 24}px`);
        stage?.style.setProperty("--py", `${(0.5 - event.clientY / innerHeight) * 24}px`);
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);
}
