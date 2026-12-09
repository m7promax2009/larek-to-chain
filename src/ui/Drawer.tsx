import { useEffect, useRef, type ReactNode } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { reducedMotion } from "./motion";

interface Props {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

/** Management sections slide in over the shop, so the main screen stays the shop itself. */
export function Drawer({ title, subtitle, onClose, children }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap
        .timeline()
        .from(".drawer__scrim", { autoAlpha: 0, duration: 0.25 })
        .from(
          panel.current,
          { xPercent: 100, duration: 0.5, ease: "expo.out" },
          0,
        )
        .from(
          ".drawer__body > *",
          {
            y: 18,
            autoAlpha: 0,
            stagger: 0.05,
            duration: 0.45,
            ease: "power3.out",
          },
          0.15,
        );
    },
    { scope: root, dependencies: [title] },
  );

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      back?.focus();
    };
  }, [onClose]);

  return (
    <div className="drawer" ref={root}>
      <div className="drawer__scrim" onClick={onClose} aria-hidden />
      <section
        className="drawer__panel"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <header className="drawer__head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </header>
        <div className="drawer__body">{children}</div>
      </section>
    </div>
  );
}
