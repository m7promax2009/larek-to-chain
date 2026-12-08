import { useState } from "react";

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
    text: "Справа — ваш партнёр. Он смотрит на остатки, оптовые цены и жалобы покупателей и советует с цифрами. Кнопка «✓» под советом выполняет его.",
  },
  {
    icon: "▶",
    title: "Как играть за минуту",
    text: "1) «Пополнить» — купить товар на ~3 дня. 2) ▶ — день идёт 30 секунд, покупатели приходят сами. 3) Ночью платится аренда, прогноз учится. 4) Копите выручку → «Развитие»: магазин, супермаркет, сеть.",
  },
];

/** One-time story intro; skippable, reopened by the «?» button. */
export function Intro({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const s = SLIDES[i];
  const last = i === SLIDES.length - 1;
  return (
    <div className="intro" role="dialog" aria-modal="true" aria-labelledby="intro-title">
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
