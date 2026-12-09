import { useRef, useState, type ReactNode } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { reducedMotion } from "./motion";

/** A toast that springs in from below. */
export function Toast({ ok, children }: { ok: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (reducedMotion()) return;
    gsap.from(ref.current, {
      y: 28,
      opacity: 0,
      scale: 0.94,
      duration: 0.55,
      ease: "back.out(1.8)",
    });
  });
  return (
    <div ref={ref} className={`toast ${ok ? "toast--ok" : "toast--bad"}`}>
      {children}
    </div>
  );
}

/**
 * Full-screen moment when the business grows (ларёк → магазин → …): the new name drops in,
 * rays spin behind it, then everything clears. Shown only on a real stage increase.
 */
export function StageUp({
  stage,
  name,
  icon,
}: {
  stage: number;
  name: string;
  icon: string;
}) {
  const [shown, setShown] = useState<number | null>(null);
  const [prev, setPrev] = useState(stage);
  const ref = useRef<HTMLDivElement>(null);
  if (stage !== prev) {
    // A real promotion only; a reset or prestige drops the stage and is not celebrated.
    if (stage > prev) setShown(stage);
    setPrev(stage);
  }
  useGSAP(
    () => {
      if (shown === null || !ref.current) return;
      const done = (): void => setShown(null);
      if (reducedMotion()) {
        gsap.delayedCall(2.2, done);
        return;
      }
      gsap
        .timeline({ onComplete: done })
        .from(ref.current, { opacity: 0, duration: 0.25 })
        .from(
          ".stageup__rays",
          {
            scale: 0.2,
            rotate: -90,
            opacity: 0,
            duration: 0.9,
            ease: "expo.out",
          },
          0,
        )
        .from(
          ".stageup__icon",
          { y: -140, scale: 0.4, duration: 0.8, ease: "bounce.out" },
          0.1,
        )
        .from(
          ".stageup__line",
          {
            y: 30,
            opacity: 0,
            stagger: 0.12,
            duration: 0.5,
            ease: "power3.out",
          },
          0.35,
        )
        .to(".stageup__rays", { rotate: 120, duration: 2.6, ease: "none" }, 0.9)
        .to(ref.current, { opacity: 0, duration: 0.45 }, 2.6);
    },
    { scope: ref, dependencies: [shown] },
  );
  if (shown === null) return null;
  return (
    <div ref={ref} className="stageup" role="status" aria-live="assertive">
      <div className="stageup__rays" aria-hidden />
      <span className="stageup__icon" aria-hidden>
        {icon}
      </span>
      <p className="stageup__line stageup__kicker">Новый уровень бизнеса</p>
      <p className="stageup__line stageup__name">{name}</p>
    </div>
  );
}
