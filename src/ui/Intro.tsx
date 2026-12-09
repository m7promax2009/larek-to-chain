import { useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { reducedMotion } from "./motion";

const SLIDES = [
  {
    icon: "📼",
    title: "Ташкент, 1992",
    text: "У вас 300 000 сум, тележка воды и ларёк у Чорсу. Соседи смеются. Через пару лет вы будете хозяином сети.",
  },
  {
    icon: "🧛",
    title: "Покупатели с характером",
    text: "Студент-полуночник ищет энергетики, бухгалтер уходит от высоких цен, дедушке почти всё равно. Пустая полка — минус лояльность.",
  },
  {
    icon: "🤝",
    title: "Партнёр Азиз",
    text: "Рядом со сценой — ваш партнёр (на телефоне — ниже). Он смотрит на остатки, оптовые цены и жалобы покупателей и советует с цифрами. Кнопка «✓» под советом выполняет его.",
  },
  {
    icon: "▶",
    title: "Как играть за минуту",
    text: "1) «Пополнить» — купить товар на ~3 дня. 2) ▶ — день идёт 30 секунд, покупатели приходят сами. 3) Ночью платится аренда, прогноз учится. 4) Копите выручку → кнопка «Рост» слева: магазин, супермаркет, сеть. Остальные разделы — там же, в левой колонке.",
  },
];

/** One-time story intro; skippable, reopened by the «?» button. */
export function Intro({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const s = SLIDES[i];
  const last = i === SLIDES.length - 1;
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useGSAP(
    () => {
      if (reducedMotion()) return;
      if (first.current) {
        first.current = false;
        gsap.from(ref.current, { opacity: 0, duration: 0.4 });
        gsap.from(".intro__card", { y: 60, scale: 0.9, rotateX: 18, opacity: 0, duration: 0.9, ease: "expo.out" });
      }
      gsap.from(".intro__icon", { scale: 0, rotate: -30, duration: 0.7, ease: "back.out(2.4)" });
      gsap.from(".intro__card h2, .intro__card p", { y: 18, opacity: 0, stagger: 0.08, duration: 0.5, ease: "power3.out" });
    },
    { scope: ref, dependencies: [i] },
  );
  return (
    <div ref={ref} className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <div className="intro__card">
        <span className="intro__icon" aria-hidden>
          {s.icon}
        </span>
        <h2 id="intro-title">{s.title}</h2>
        <p>{s.text}</p>
        <div className="intro__dots" aria-hidden>
          {SLIDES.map((x, k) => (
            <i key={x.title} className={k === i ? "is-on" : ""} />
          ))}
        </div>
        <div className="intro__btns">
          <button className="btn btn--ghost" onClick={onClose}>
            Пропустить
          </button>
          <button className="btn btn--neon" autoFocus onClick={() => (last ? onClose() : setI(i + 1))}>
            {last ? "Открыть ларёк" : "Дальше →"}
          </button>
        </div>
      </div>
    </div>
  );
}
