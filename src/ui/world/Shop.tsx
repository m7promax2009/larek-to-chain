import { useMemo } from "react";
import { RoundedBox } from "@react-three/drei";
import { availableProducts, capacityOf } from "../../engine/core";
import type { GameState, Store } from "../../engine/types";
import { Label } from "./Label";
import { PALETTE, SIZE } from "./layout";
import { useProp } from "./models";



function Glow({ color, power }: { color: string; power: number }) {
  return (
    <meshStandardMaterial
      color={color}
      emissive={color}
      emissiveIntensity={power}
      toneMapped={false}
    />
  );
}

/** Stock on display: one pack per product, its height = how full the slot is; red bar = sold out. */
function Display({
  game,
  store,
  width,
  z,
  y = 0,
}: {
  game: GameState;
  store: Store;
  width: number;
  z: number;
  y?: number;
}) {
  const products = availableProducts(game.stage);
  const cap = capacityOf(game.stage, store);
  const rows = Math.min(3, 1 + store.upgrades.shelves);
  const cols = Math.ceil(products.length / rows);
  const colW = width / cols;
  return (
    <group position={[-width / 2 + colW / 2, y, z]}>
      {Array.from({ length: rows }, (_, r) => (
        <mesh
          key={r}
          position={[width / 2 - colW / 2, 0.36 + r * 0.38, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[width, 0.05, 0.38]} />
          <meshStandardMaterial color={PALETTE.wood} roughness={0.7} />
        </mesh>
      ))}
      {products.map((p, i) => {
        const r = i % rows;
        const c = Math.floor(i / rows);
        const n = store.stock[p.sku] ?? 0;
        const fill = Math.min(1, n / cap);
        const h = Math.max(0.04, 0.3 * fill);
        return (
          <group key={p.sku} position={[c * colW, 0.39 + r * 0.38, 0]}>
            {n > 0 ? (
              <mesh position={[0, h / 2, 0]} castShadow>
                <boxGeometry args={[colW * 0.72, h, 0.26]} />
                <meshStandardMaterial color={p.color} roughness={0.45} />
              </mesh>
            ) : (
              <mesh position={[0, 0.03, 0.1]}>
                <boxGeometry args={[colW * 0.6, 0.04, 0.04]} />
                <Glow color="#ff5a48" power={3} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}

function Counters({ count, x, z }: { count: number; x: number; z: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <group key={i} position={[x - i * 0.75, 0, z]}>
          <RoundedBox
            args={[0.6, 0.62, 0.42]}
            radius={0.04}
            position={[0, 0.31, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial color={PALETTE.trim} />
          </RoundedBox>
          <mesh position={[0, 0.66, 0.05]}>
            <boxGeometry args={[0.22, 0.07, 0.16]} />
            <Glow color="#7fd1a0" power={1.4} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Awning({
  w,
  y,
  z,
  depth = 0.9,
  stripes = true,
}: {
  w: number;
  y: number;
  z: number;
  depth?: number;
  stripes?: boolean;
}) {
  const n = stripes ? Math.round(w / 0.35) : 1;
  return (
    <group position={[0, y, z + depth / 2 - 0.05]} rotation={[0.42, 0, 0]}>
      {Array.from({ length: n }, (_, i) => (
        <mesh
          key={i}
          position={[-w / 2 + (w / n) * (i + 0.5), 0, 0]}
          castShadow
        >
          <boxGeometry args={[w / n, 0.05, depth]} />
          <meshStandardMaterial
            color={i % 2 ? PALETTE.cream : PALETTE.accent}
            roughness={0.8}
          />
        </mesh>
      ))}
    </group>
  );
}

function Sign({
  name,
  w,
  y,
  z,
  power,
}: {
  name: string;
  w: number;
  y: number;
  z: number;
  power: number;
}) {
  return (
    <group position={[0, y, z]}>
      <RoundedBox
        args={[Math.min(w * 0.82, 4.2), 0.48, 0.1]}
        radius={0.04}
        castShadow
      >
        <meshStandardMaterial color="#23262f" />
      </RoundedBox>
      <mesh position={[0, -0.27, 0.02]}>
        <boxGeometry args={[Math.min(w * 0.82, 4.2), 0.035, 0.04]} />
        <Glow color={PALETTE.accent} power={power} />
      </mesh>
      <Label
        position={[0, 0, 0.09]}
        center
        zIndexRange={[10, 0]}
        className="sign3d"
      >
        {name}
      </Label>
    </group>
  );
}

/** Shop interior seen through the glass: real shelving and a drinks fridge from the CC0 pack. */
function Interior({ w, d }: { w: number; d: number }) {
  const shelf = useProp("shelf", 1.5);
  const fridge = useProp("fridge", 1.6);
  const plant = useProp("plant", 0.5);
  const count = Math.max(1, Math.floor((w - 1.4) / 1.1));
  const shelves = useMemo(() => Array.from({ length: count }, (_, i) => (i ? shelf.clone() : shelf)), [shelf, count]);
  return (
    <group>
      {shelves.map((obj, i) => (
        <primitive
          key={i}
          object={obj}
          position={[-w / 2 + 0.9 + i * 1.1, 0, -d / 2 + 0.3]}
        />
      ))}
      <primitive object={fridge} position={[w / 2 - 0.5, 0, -d / 2 + 0.45]} />
      <primitive object={plant} position={[-w / 2 + 0.35, 0, d / 2 - 0.5]} />
    </group>
  );
}

export function Shop({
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
  const kiosk = game.stage === 0;
  const neon = store.upgrades.neon;
  const windowGlow = 0.25 + night * 1.6;
  const wall = kiosk
    ? PALETTE.plaster
    : game.stage === 1
      ? PALETTE.brick
      : PALETTE.concrete;
  return (
    <group>
      {/* floor slab */}
      <mesh position={[0, 0.04, 0]} receiveShadow>
        <boxGeometry args={[w + 0.3, 0.08, d + 0.3]} />
        <meshStandardMaterial color="#cfc6b6" />
      </mesh>
      {/* back and side walls; the front is open (kiosk window) or glass */}
      <mesh position={[0, h / 2, -d / 2 + 0.06]} castShadow receiveShadow>
        <boxGeometry args={[w, h, 0.12]} />
        <meshStandardMaterial color={wall} roughness={0.9} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh
          key={s}
          position={[(s * w) / 2 - s * 0.06, h / 2, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.12, h, d]} />
          <meshStandardMaterial color={wall} roughness={0.9} />
        </mesh>
      ))}
      {/* warm light inside */}
      <mesh position={[0, h * 0.55, -d / 2 + 0.13]}>
        <planeGeometry args={[w * 0.9, h * 0.75]} />
        <meshStandardMaterial
          color="#fff3d6"
          emissive={PALETTE.glow}
          emissiveIntensity={windowGlow}
          toneMapped={false}
        />
      </mesh>
      {/* roof */}
      <mesh position={[0, h + 0.08, 0]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.25, 0.16, d + 0.25]} />
        <meshStandardMaterial color={PALETTE.roof} />
      </mesh>
      {kiosk ? (
        <>
          {/* kiosk: lower front wall with a sales window above */}
          <mesh position={[0, 0.45, front - 0.06]} castShadow receiveShadow>
            <boxGeometry args={[w, 0.9, 0.12]} />
            <meshStandardMaterial color={wall} />
          </mesh>
          <mesh position={[0, 0.93, front + 0.08]} castShadow>
            <boxGeometry args={[w + 0.1, 0.06, 0.38]} />
            <meshStandardMaterial color={PALETTE.wood} />
          </mesh>
          <Display
            game={game}
            store={store}
            width={w - 0.5}
            z={-d / 2 + 0.45}
            y={0.35}
          />
          <Awning w={w + 0.2} y={h - 0.05} z={front} />
        </>
      ) : (
        <>
          <Interior w={w} d={d} />
          <Display game={game} store={store} width={w * 0.55} z={0.1} />
          <Counters
            count={1 + store.upgrades.cashier}
            x={w / 2 - 0.7}
            z={front - 0.7}
          />
          {/* glass front with a door frame */}
          <mesh position={[0, h / 2, front - 0.02]}>
            <boxGeometry args={[w - 0.1, h - 0.1, 0.04]} />
            <meshPhysicalMaterial
              color={PALETTE.glass}
              transparent
              opacity={0.18}
              roughness={0.05}
              metalness={0.1}
            />
          </mesh>
          {[-w / 2, -0.55, 0.55, w / 2].map((x) => (
            <mesh key={x} position={[x, h / 2, front]} castShadow>
              <boxGeometry args={[0.1, h, 0.1]} />
              <meshStandardMaterial color={PALETTE.trim} />
            </mesh>
          ))}
          <Awning
            w={w + 0.2}
            y={h * 0.78}
            z={front}
            depth={0.7}
            stripes={game.stage === 1}
          />
        </>
      )}
      <Sign
        name={store.name}
        w={w}
        y={h + 0.45}
        z={front - 0.1}
        power={[0.6, 2, 3.2][neon] ?? 3.2}
      />
      {neon >= 1 && (
        <mesh position={[0, h + 0.17, front + 0.14]}>
          <boxGeometry args={[w + 0.25, 0.05, 0.05]} />
          <Glow color={PALETTE.accent} power={2.2} />
        </mesh>
      )}
      {neon >= 2 && (
        <mesh position={[0, 0.1, front + 0.2]}>
          <boxGeometry args={[w + 0.3, 0.04, 0.04]} />
          <Glow color={PALETTE.accent} power={2.2} />
        </mesh>
      )}
    </group>
  );
}
