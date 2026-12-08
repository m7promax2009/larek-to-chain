import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls, OrthographicCamera, RoundedBox } from "@react-three/drei";
import type { ComponentProps } from "react";

type HtmlProps = ComponentProps<typeof Html>;
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef, useState } from "react";
import { Color, type Group } from "three";
import { capacityOf, availableProducts } from "../engine/core";
import { personaById } from "../engine/catalog";
import { activeEvents } from "../engine/events";
import type { GameState, Op, Store } from "../engine/types";
import { short } from "./format";

export interface WorldProps {
  game: GameState;
  store: Store;
  /** 0..1 — time of the live day: drives the sky from day to neon night. */
  fraction: number;
  onSelectStore: (id: string) => void;
}

type Size = [w: number, h: number, d: number];
const SIZE: Size[] = [
  [2.6, 1.9, 1.6],
  [4.2, 2.4, 2.6],
  [6, 2.9, 3.4],
  [6, 2.9, 3.4],
];
const ZOOM = [108, 74, 54, 46];
const WALK_MS = 3600;
const MAX_WALKERS = 14;
const NEON = {
  cyan: "#3ef0ff",
  pink: "#ff3fa4",
  amber: "#ffc23d",
  red: "#ff4560",
  green: "#3dffa0",
};

const glow = (color: string, intensity: number) => (
  <meshStandardMaterial
    color={color}
    emissive={color}
    emissiveIntensity={intensity}
    toneMapped={false}
  />
);

/**
 * Static labels mounted together with the Canvas came up empty (drei re-creates the label root once the
 * canvas connects its events). Mounting them one frame later avoids that.
 */
function Label(props: HtmlProps) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return ready ? <Html {...props} /> : null;
}

// ---------- building ----------

function Shelves({
  game,
  store,
  width,
  front,
}: {
  game: GameState;
  store: Store;
  width: number;
  front: number;
}) {
  const products = availableProducts(game.stage);
  const cap = capacityOf(game.stage, store);
  const rows = Math.min(4, 1 + store.upgrades.shelves);
  const cols = Math.ceil(products.length / rows);
  const colW = width / cols;
  return (
    <group position={[-width / 2 + colW / 2, 0, front + 0.3]}>
      {Array.from({ length: rows }, (_, r) => (
        <mesh
          key={`plank${r}`}
          position={[width / 2 - colW / 2, 0.28 + r * 0.42, 0]}
        >
          <boxGeometry args={[width, 0.04, 0.42]} />
          <meshStandardMaterial color="#3a2f4f" />
        </mesh>
      ))}
      {products.map((p, i) => {
        const r = i % rows;
        const c = Math.floor(i / rows);
        const n = store.stock[p.sku] ?? 0;
        const fill = Math.min(1, n / cap);
        const y = 0.3 + r * 0.42;
        return (
          <group key={p.sku} position={[c * colW, y, 0]}>
            {n > 0 ? (
              <mesh position={[0, (0.34 * fill) / 2, 0]}>
                <boxGeometry
                  args={[colW * 0.7, Math.max(0.03, 0.34 * fill), 0.3]}
                />
                <meshStandardMaterial
                  color={p.color}
                  emissive={p.color}
                  emissiveIntensity={0.25}
                />
              </mesh>
            ) : (
              <mesh position={[0, 0.04, 0.12]}>
                <boxGeometry args={[colW * 0.6, 0.05, 0.05]} />
                {glow(NEON.red, 3)}
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function Building({
  game,
  store,
  night,
}: {
  game: GameState;
  store: Store;
  night: number;
}) {
  const [w, h, d] = SIZE[game.stage];
  const front = d / 2;
  const counters = 1 + store.upgrades.cashier;
  const counterZone = counters * 0.62;
  const neon = store.upgrades.neon;
  const signPower = [0.9, 2.4, 3.6][neon] ?? 3.6;
  const windowGlow = 0.15 + night * 1.4;
  return (
    <group>
      {/* body */}
      <RoundedBox args={[w, h, d]} radius={0.06} position={[0, h / 2, 0]}>
        <meshStandardMaterial
          color={game.stage === 0 ? "#2a2550" : "#1d2142"}
          roughness={0.85}
        />
      </RoundedBox>
      {/* lit back wall of the shop window */}
      <mesh position={[0, h * 0.45, front + 0.01]}>
        <planeGeometry args={[w * 0.92, h * 0.7]} />
        <meshStandardMaterial
          color="#fff1c8"
          emissive="#ffd889"
          emissiveIntensity={windowGlow}
          toneMapped={false}
        />
      </mesh>
      {/* awning / roof edge */}
      {game.stage === 0 ? (
        Array.from({ length: 8 }, (_, i) => (
          <mesh
            key={i}
            position={[-w / 2 + (w / 8) * (i + 0.5), h + 0.02, front + 0.35]}
            rotation={[0.45, 0, 0]}
          >
            <boxGeometry args={[w / 8, 0.04, 0.9]} />
            <meshStandardMaterial color={i % 2 ? "#f4efe6" : "#e2463a"} />
          </mesh>
        ))
      ) : (
        <mesh position={[0, h + 0.08, 0]}>
          <boxGeometry args={[w + 0.15, 0.16, d + 0.15]} />
          <meshStandardMaterial color="#12152b" />
        </mesh>
      )}
      <Shelves
        game={game}
        store={store}
        width={w - 0.4 - counterZone}
        front={front}
      />
      {/* checkouts with cashiers */}
      {Array.from({ length: counters }, (_, i) => (
        <group key={i} position={[w / 2 - 0.4 - i * 0.62, 0, front + 0.45]}>
          <mesh position={[0, 0.25, 0]}>
            <boxGeometry args={[0.46, 0.5, 0.36]} />
            <meshStandardMaterial color="#5c4a8a" />
          </mesh>
          <mesh position={[0, 0.52, 0]}>
            <boxGeometry args={[0.2, 0.06, 0.14]} />
            {glow(NEON.green, 1.6)}
          </mesh>
          <mesh position={[0, 0.62, -0.3]}>
            <capsuleGeometry args={[0.1, 0.22, 4, 8]} />
            <meshStandardMaterial color="#ffb37a" />
          </mesh>
        </group>
      ))}
      {/* glass front for shop and bigger */}
      {game.stage > 0 && (
        <mesh position={[0, h * 0.45, front + 0.85]}>
          <boxGeometry args={[w, h * 0.9, 0.03]} />
          <meshPhysicalMaterial
            color="#9fd8ff"
            transparent
            opacity={0.12}
            roughness={0.05}
          />
        </mesh>
      )}
      {/* neon sign */}
      <mesh position={[0, h + 0.42, front - 0.05]}>
        <boxGeometry args={[Math.min(w * 0.8, 3.4), 0.38, 0.06]} />
        {glow(neon > 0 ? NEON.pink : "#8a4d7a", signPower)}
      </mesh>
      <Label
        position={[0, h + 0.42, front + 0.05]}
        center
        zIndexRange={[10, 0]}
        className="sign3d"
      >
        {store.name}
      </Label>
      {neon >= 1 && (
        <mesh position={[0, h + 0.17, front + 0.08]}>
          <boxGeometry args={[w, 0.04, 0.04]} />
          {glow(NEON.cyan, 2.5)}
        </mesh>
      )}
      {neon >= 2 && (
        <mesh position={[0, 0.04, front + 0.95]}>
          <boxGeometry args={[w, 0.03, 0.03]} />
          {glow(NEON.pink, 2.5)}
        </mesh>
      )}
    </group>
  );
}

// ---------- street props reflecting upgrades and events ----------

function Billboards({ level, x }: { level: number; x: number }) {
  return (
    <>
      {Array.from({ length: level }, (_, i) => (
        <group key={i} position={[x - i * 1.1, 0, -0.4 + i * 0.5]}>
          <mesh position={[0, 0.9, 0]}>
            <cylinderGeometry args={[0.04, 0.04, 1.8]} />
            <meshStandardMaterial color="#444a66" />
          </mesh>
          <mesh position={[0, 2, 0]}>
            <boxGeometry args={[0.9, 0.55, 0.05]} />
            {glow(i % 2 ? NEON.cyan : NEON.amber, 1.8)}
          </mesh>
        </group>
      ))}
    </>
  );
}

function StreetLamp({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 1, 0]}>
        <cylinderGeometry args={[0.035, 0.05, 2]} />
        <meshStandardMaterial color="#3a3f5c" />
      </mesh>
      <mesh position={[0, 2.05, 0]}>
        <sphereGeometry args={[0.13, 16, 16]} />
        {glow(NEON.amber, 4)}
      </mesh>
      <pointLight
        position={[0, 1.9, 0]}
        color={NEON.amber}
        intensity={3}
        distance={4}
      />
    </group>
  );
}

function Rival({ z }: { z: number }) {
  return (
    <group position={[4.6, 0, z]}>
      <mesh position={[0, 1, 0]}>
        <boxGeometry args={[2.2, 2, 1.6]} />
        <meshStandardMaterial color="#2b1420" />
      </mesh>
      <mesh position={[0, 2.25, 0.82]}>
        <boxGeometry args={[1.8, 0.32, 0.05]} />
        {glow(NEON.red, 3.2)}
      </mesh>
      <Label position={[0, 2.25, 0.9]} center className="sign3d sign3d--rival">
        Ракета Маркет
      </Label>
    </group>
  );
}

function FairTents({ z }: { z: number }) {
  const colors = [NEON.pink, NEON.amber, NEON.cyan];
  return (
    <group position={[-4.8, 0, z]}>
      {colors.map((c, i) => (
        <mesh key={c} position={[i * 0.9, 0.45, (i % 2) * 0.5]}>
          <coneGeometry args={[0.4, 0.9, 4]} />
          {glow(c, 1.2)}
        </mesh>
      ))}
    </group>
  );
}

function OtherStores({
  game,
  current,
  onSelect,
  z,
}: {
  game: GameState;
  current: string;
  onSelect: (id: string) => void;
  z: number;
}) {
  const others = game.stores.filter((s) => s.id !== current);
  return (
    <>
      {others.map((s, i) => {
        const x = (i - (others.length - 1) / 2) * 2.6;
        return (
          <group key={s.id} position={[x, 0, z]} onClick={() => onSelect(s.id)}>
            <mesh position={[0, 0.9, 0]}>
              <boxGeometry args={[1.6, 1.8, 1.2]} />
              <meshStandardMaterial color="#1d2142" />
            </mesh>
            <mesh position={[0, 1.95, 0.62]}>
              <boxGeometry args={[1.3, 0.22, 0.04]} />
              {glow(NEON.cyan, 2.2)}
            </mesh>
            <Label
              position={[0, 2.35, 0.6]}
              center
              className="sign3d sign3d--small"
            >
              <button className="sign3d__btn" onClick={() => onSelect(s.id)}>
                {s.name}
              </button>
            </Label>
          </group>
        );
      })}
    </>
  );
}

// ---------- customers ----------

interface WalkerData {
  id: number;
  born: number;
  persona: string;
  sale: boolean;
  amount: number;
  quote?: string;
  fromLeft: boolean;
}

function Walker({ data, doorZ }: { data: WalkerData; doorZ: number }) {
  const ref = useRef<Group>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const coin = useRef<HTMLDivElement>(null);
  const persona = personaById(data.persona);
  const side = data.fromLeft ? -1 : 1;
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const t = (performance.now() - data.born) / WALK_MS;
    const visible = t >= 0 && t <= 1;
    g.visible = visible;
    if (!visible) return;
    const x =
      t < 0.4
        ? side * 8 * (1 - t / 0.4)
        : t < 0.6
          ? 0
          : -side * 8 * ((t - 0.6) / 0.4);
    g.position.set(x, Math.abs(Math.sin(t * 40)) * 0.05, doorZ);
    if (bubble.current)
      bubble.current.style.opacity =
        data.quote && t > 0.3 && t < 0.8 ? "1" : "0";
    if (coin.current) {
      const c = (t - 0.42) / 0.4;
      coin.current.style.opacity = c > 0 && c < 1 ? String(1 - c) : "0";
      coin.current.style.transform = `translateY(${-c * 40}px)`;
    }
  });
  return (
    <group ref={ref} visible={false}>
      <mesh position={[0, 0.32, 0]}>
        <capsuleGeometry args={[0.13, 0.3, 4, 10]} />
        <meshStandardMaterial
          color={persona.color}
          emissive={persona.color}
          emissiveIntensity={0.25}
        />
      </mesh>
      <mesh position={[0, 0.66, 0]}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshStandardMaterial color="#ffcf9e" />
      </mesh>
      <Html position={[0, 1.05, 0]} center zIndexRange={[20, 10]}>
        <div className="walker3d">
          <span className="walker3d__face">{persona.emoji}</span>
          <div
            ref={bubble}
            className={`walker3d__bubble ${data.sale ? "" : "is-angry"}`}
          >
            {data.quote}
          </div>
          {data.sale && (
            <div ref={coin} className="walker3d__coin">
              +{short(data.amount)}
            </div>
          )}
          {!data.sale && <span className="walker3d__miss">✕</span>}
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

function useWalkers(game: GameState, storeId: string): WalkerData[] {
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
        ...fresh.slice(-6).map((o, i) => toWalker(o, now + i * 380)),
      ].slice(-MAX_WALKERS),
    );
  }, [game.nextOpId, game.ops, storeId]);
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

// ---------- world ----------

function CameraRig({ stage }: { stage: number }) {
  const width = useThree((st) => st.size.width);
  return (
    <OrthographicCamera
      makeDefault
      position={[9, 8, 11]}
      near={-50}
      far={100}
      zoom={ZOOM[stage] * Math.min(1, Math.max(0.55, width / 900))}
    />
  );
}

function Sky({ night }: { night: number }) {
  const color = useMemo(() => new Color("#1a2648").lerp(new Color("#04050c"), night), [night]);
  return <color attach="background" args={[color]} />;
}

function Ground({ front }: { front: number }) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color="#171b3d" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, front + 1.35]}>
        <planeGeometry args={[40, 1.2]} />
        <meshStandardMaterial color="#2a2f5c" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, front + 3]}>
        <planeGeometry args={[40, 2]} />
        <meshStandardMaterial color="#07080f" />
      </mesh>
      {Array.from({ length: 12 }, (_, i) => (
        <mesh
          key={i}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[-11 + i * 2, 0.01, front + 3]}
        >
          <planeGeometry args={[0.8, 0.07]} />
          {glow(NEON.amber, 0.8)}
        </mesh>
      ))}
    </group>
  );
}

export function World3D({ game, store, fraction, onSelectStore }: WorldProps) {
  const [, , d] = SIZE[game.stage];
  const [w] = SIZE[game.stage];
  const front = d / 2;
  const night = Math.min(1, Math.max(0, (fraction - 0.62) / 0.22));
  const walkers = useWalkers(game, store.id);
  const events = activeEvents(game);
  const rival = events.some((e) => e.kind === "competitor");
  const fair = events.some((e) => e.kind === "fair");
  const doorZ = front + 1.35;

  return (
    <Canvas dpr={[1, 1.75]} gl={{ antialias: true }}
    >
      <CameraRig stage={game.stage} />
      <Sky night={night} />
      <ambientLight intensity={1.15 - night * 0.6} color="#b9c4ff" />
      <directionalLight
        position={[6, 10, 6]}
        intensity={1.5 - night * 1.15}
        color="#ffe9cf"
      />
      <hemisphereLight args={["#6a7bff", "#140c22", 0.35]} />
      <Ground front={front} />
      <Building game={game} store={store} night={night} />
      <Billboards level={store.upgrades.ads} x={-w / 2 - 0.9} />
      {(store.upgrades.night > 0 || night > 0.5) && (
        <StreetLamp x={w / 2 + 0.9} z={front + 0.7} />
      )}
      {rival && <Rival z={front + 5.2} />}
      {fair && <FairTents z={front + 5} />}
      {game.stores.length > 1 && (
        <OtherStores
          game={game}
          current={store.id}
          onSelect={onSelectStore}
          z={-d / 2 - 2.6}
        />
      )}
      {walkers.map((wd) => (
        <Walker key={wd.id} data={wd} doorZ={doorZ} />
      ))}
      <OrbitControls
        makeDefault
        enablePan={false}
        target={[0, 1, 0]}
        minZoom={28}
        maxZoom={180}
        minPolarAngle={0.55}
        maxPolarAngle={1.25}
        minAzimuthAngle={-0.4}
        maxAzimuthAngle={1.4}
      />
      <EffectComposer multisampling={4}>
        <Bloom mipmapBlur luminanceThreshold={1} intensity={0.9} />
        <Vignette offset={0.3} darkness={0.65} />
      </EffectComposer>
    </Canvas>
  );
}

export default World3D;
