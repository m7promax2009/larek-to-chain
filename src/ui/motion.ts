import { useRef, type RefObject } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

export const reducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * Tween a number shown in `ref` from its previous value to `value`, formatting every frame.
 * Runs only when the value changes, never on the live-day tick.
 */
export function useCountUp<T extends HTMLElement>(
  value: number,
  format: (n: number) => string,
) {
  const ref = useRef<T>(null);
  const shown = useRef(value);
  useGSAP(
    () => {
      const el = ref.current;
      if (!el) return;
      const from = shown.current;
      shown.current = value;
      if (from === value || reducedMotion()) {
        el.textContent = format(value);
        return;
      }
      const box = { n: from };
      gsap.to(box, {
        n: value,
        duration: 0.9,
        ease: "power2.out",
        onUpdate: () => {
          el.textContent = format(Math.round(box.n));
        },
      });
      gsap.fromTo(
        el,
        { color: value > from ? "#7fd1a0" : "#ec6f5d" },
        { color: "", duration: 1.2, ease: "power1.out", clearProps: "color" },
      );
    },
    { dependencies: [value] },
  );
  return ref;
}

/** Staggered entrance for the main surfaces, once the game has loaded. */
export function useEntrance(
  scope: RefObject<HTMLElement | null>,
  ready: boolean,
): void {
  useGSAP(
    () => {
      if (!ready || reducedMotion()) return;
      gsap
        .timeline({ defaults: { ease: "power3.out" } })
        .from(".hud", { y: -24, opacity: 0, duration: 0.6 })
        .from(
          ".rail__btn",
          { x: -18, opacity: 0, stagger: 0.04, duration: 0.4 },
          0.15,
        )
        .from(".stage", { scale: 0.97, opacity: 0, duration: 0.8 }, 0.1)
        .from(
          ".dock > *",
          {
            y: 20,
            opacity: 0,
            stagger: 0.05,
            duration: 0.45,
            ease: "back.out(2)",
          },
          0.45,
        )
        .from(".partner", { x: 30, opacity: 0, duration: 0.6 }, 0.25)
        .from(
          ".kpis > *",
          { y: 10, opacity: 0, stagger: 0.05, duration: 0.4 },
          0.3,
        );
    },
    { scope, dependencies: [ready] },
  );
}
