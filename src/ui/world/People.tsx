import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import type { Group } from "three";
import { personaById } from "../../engine/catalog";
import type { GameState, Op } from "../../engine/types";
import { short } from "../format";
import { modelForPersona, PEOPLE, usePerson, type PersonModel } from "./models";
import { animate, makeRig, type Rig } from "./rig";

/** World height of a grown-up next to a kiosk ~2.2 tall. */
const PERSON_H = 1.2;
const MODEL_H = 1.9;
export const WALK_MS = 6000;
const STEPS_PER_UNIT = 2.6;

type RigRef = { current: Rig | null };

/** The rig is captured once, from the untouched rest pose, before anything moves the bones. */
function Body({ model, rigRef }: { model: PersonModel; rigRef: RigRef }) {
  const obj = usePerson(model);
  const rig = useMemo(() => makeRig(obj), [obj]);
  useEffect(() => {
    rigRef.current = rig;
  }, [rig, rigRef]);
  return <primitive object={obj} scale={PERSON_H / MODEL_H} />;
}

// ---------- customers: one walker per sale / lost sale ----------

export interface WalkerData {
  id: number;
  born: number;
  persona: string;
  sale: boolean;
  amount: number;
  quote?: string;
  fromLeft: boolean;
}

interface Route {
  /** sidewalk lane in front of the shop */
  laneZ: number;
  /** where the customer stands to buy */
  counter: [x: number, z: number];
  /** how far left/right the street goes */
  reach: number;
}

/** Walk in along the sidewalk, step up to the counter, buy, step back, walk away. */
function placeOnRoute(t: number, side: number, r: Route) {
  const [cx, cz] = r.counter;
  const start = side * r.reach;
  const end = -side * r.reach;
  if (t < 0.38)
    return {
      x: start + (cx - start) * (t / 0.38),
      z: r.laneZ,
      face: -side,
      moving: true,
    };
  if (t < 0.44)
    return {
      x: cx,
      z: r.laneZ + (cz - r.laneZ) * ((t - 0.38) / 0.06),
      face: 0,
      moving: true,
    };
  if (t < 0.6) return { x: cx, z: cz, face: 0, moving: false };
  if (t < 0.66)
    return {
      x: cx,
      z: cz + (r.laneZ - cz) * ((t - 0.6) / 0.06),
      face: 2,
      moving: true,
    };
  return {
    x: cx + (end - cx) * ((t - 0.66) / 0.34),
    z: r.laneZ,
    face: -side,
    moving: true,
  };
}

/** face: -1/1 walk direction along x, 0 = towards the shop, 2 = away from it */
const yaw = (face: number): number =>
  face === 0 ? Math.PI : face === 2 ? 0 : face * (Math.PI / 2);

function Walker({ data, route }: { data: WalkerData; route: Route }) {
  const ref = useRef<Group>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const coin = useRef<HTMLDivElement>(null);
  const rig = useRef<Rig | null>(null);
  const persona = personaById(data.persona);
  const model = modelForPersona(data.persona, data.id);
  const side = data.fromLeft ? -1 : 1;
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const t = (performance.now() - data.born) / WALK_MS;
    g.visible = t >= 0 && t <= 1;
    if (!g.visible) return;
    const p = placeOnRoute(t, side, route);
    g.position.set(p.x, 0, p.z);
    g.rotation.y += (yaw(p.face) - g.rotation.y) * 0.25;
    if (rig.current) {
      const phase = (performance.now() / 1000) * STEPS_PER_UNIT * Math.PI * 1.4;
      const atCounter = t >= 0.44 && t < 0.6;
      animate(
        rig.current,
        phase,
        p.moving ? 1 : 0,
        atCounter && data.sale ? Math.min(1, (t - 0.44) * 20) : 0,
      );
    }
    if (bubble.current)
      bubble.current.style.opacity =
        data.quote && t > 0.32 && t < 0.72 ? "1" : "0";
    if (coin.current) {
      const c = (t - 0.46) / 0.3;
      coin.current.style.opacity = c > 0 && c < 1 ? String(1 - c * c) : "0";
      coin.current.style.transform = `translateY(${-c * 46}px) scale(${1 + c * 0.25})`;
    }
  });
  return (
    <group ref={ref} visible={false}>
      <Body model={model} rigRef={rig} />
      <Html position={[0, PERSON_H + 0.35, 0]} center zIndexRange={[20, 10]}>
        <div className="walker3d">
          <span className="walker3d__face">{persona.emoji}</span>
          <div
            ref={bubble}
            className={`walker3d__bubble ${data.sale ? "" : "is-angry"}`}
          >
            {data.quote}
          </div>
          {data.sale ? (
            <div ref={coin} className="walker3d__coin">
              +{short(data.amount)}
            </div>
          ) : (
            <span className="walker3d__miss">✕</span>
          )}
        </div>
      </Html>
    </group>
  );
}

const toWalker = (o: Op, born: number): WalkerData => ({
  id: o.id,
  born,
  persona: o.persona ?? "mom",
  sale: o.type === "sale",
  amount: o.cashDelta,
  // Not every customer speaks: a crowd of bubbles is unreadable.
  quote: o.quote && o.id % 3 === 0 ? o.quote : undefined,
  fromLeft: o.id % 2 === 0,
});

function useWalkers(
  game: GameState,
  storeId: string,
  max: number,
): WalkerData[] {
  const seen = useRef(game.nextOpId);
  const [walkers, setWalkers] = useState<WalkerData[]>([]);
  useEffect(() => {
    // New game (reset / prestige): op ids start again from 1.
    if (game.nextOpId < seen.current) seen.current = 1;
    const fresh = game.ops
      .slice(-60)
      .filter(
        (o) =>
          o.id >= seen.current &&
          o.storeId === storeId &&
          (o.type === "sale" || o.type === "lost_sale") &&
          o.persona,
      );
    seen.current = game.nextOpId;
    if (!fresh.length) return;
    const now = performance.now();
    setWalkers((list) =>
      [
        ...list.filter((w) => now - w.born < WALK_MS),
        ...fresh.slice(-6).map((o, i) => toWalker(o, now + i * 520)),
      ].slice(-max),
    );
  }, [game.nextOpId, game.ops, storeId, max]);
  useEffect(() => {
    const id = setInterval(
      () =>
        setWalkers((list) =>
          list.length
            ? list.filter((w) => performance.now() - w.born < WALK_MS)
            : list,
        ),
      1500,
    );
    return () => clearInterval(id);
  }, []);
  return walkers;
}

export function Customers({
  game,
  storeId,
  route,
  max,
}: {
  game: GameState;
  storeId: string;
  route: Route;
  max: number;
}) {
  const walkers = useWalkers(game, storeId, max);
  return (
    <>
      {walkers.map((w) => (
        <Walker key={`${w.born}:${w.id}`} data={w} route={route} />
      ))}
    </>
  );
}

// ---------- passers-by: the street is alive even before the first sale ----------

function Pedestrian({
  model,
  z,
  speed,
  offset,
  dir,
}: {
  model: PersonModel;
  z: number;
  speed: number;
  offset: number;
  dir: 1 | -1;
}) {
  const ref = useRef<Group>(null);
  const rig = useRef<Rig | null>(null);
  const span = 28;
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const s = performance.now() / 1000;
    const x = ((((s * speed + offset) % span) + span) % span) - span / 2;
    g.position.set(dir * x, 0, z);
    g.rotation.y = dir * (Math.PI / 2);
    if (rig.current)
      animate(rig.current, s * speed * STEPS_PER_UNIT * Math.PI, 1);
  });
  return (
    <group ref={ref}>
      <Body model={model} rigRef={rig} />
    </group>
  );
}

export function Pedestrians({ z, count }: { z: number; count: number }) {
  const crowd = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        model: PEOPLE[(i * 4 + 1) % PEOPLE.length],
        z: z + (i % 2) * 0.7,
        speed: 0.9 + ((i * 37) % 10) / 20,
        offset: i * 6.3,
        dir: (i % 2 ? 1 : -1) as 1 | -1,
      })),
    [z, count],
  );
  return (
    <>
      {crowd.map((p, i) => (
        <Pedestrian key={i} {...p} />
      ))}
    </>
  );
}
