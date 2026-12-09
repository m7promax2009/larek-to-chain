import { useEffect, useMemo } from "react";
import { CanvasTexture, Mesh, MeshStandardMaterial, type Texture } from "three";
import type { GameState } from "../../engine/types";
import { Label } from "./Label";
import { useProp, type PropName } from "./models";
import { PALETTE, STREET } from "./layout";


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

function Strip({
  z0,
  z1,
  color,
  y = 0.01,
}: {
  z0: number;
  z1: number;
  color: string;
  y?: number;
}) {
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, y, (z0 + z1) / 2]}
      receiveShadow
    >
      <planeGeometry args={[90, z1 - z0]} />
      <meshStandardMaterial color={color} roughness={0.95} />
    </mesh>
  );
}

export function Ground({ front }: { front: number }) {
  const road = STREET.road.map((v) => v + front);
  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, -10]}
        receiveShadow
      >
        <planeGeometry args={[90, 70]} />
        <meshStandardMaterial color="#b7ad9b" roughness={1} />
      </mesh>
      <Strip
        z0={front + STREET.sidewalk[0]}
        z1={front + STREET.sidewalk[1]}
        color="#cfc5b3"
        y={0.012}
      />
      <Strip z0={road[0]} z1={road[1]} color="#3b3e46" y={0.014} />
      <Strip
        z0={front + STREET.farWalk[0]}
        z1={front + STREET.farWalk[1]}
        color="#cfc5b3"
        y={0.012}
      />
      <Strip
        z0={front + STREET.farWalk[1]}
        z1={front + 30}
        color="#8fa678"
        y={0.008}
      />
      {Array.from({ length: 22 }, (_, i) => (
        <mesh
          key={i}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[-31 + i * 3, 0.02, (road[0] + road[1]) / 2]}
        >
          <planeGeometry args={[1.3, 0.09]} />
          <meshStandardMaterial color="#e8d9a8" />
        </mesh>
      ))}
      {/* curbs */}
      {[road[0], road[1]].map((z) => (
        <mesh key={z} position={[0, 0.05, z]} receiveShadow>
          <boxGeometry args={[90, 0.1, 0.12]} />
          <meshStandardMaterial color="#e6ddcc" />
        </mesh>
      ))}
    </group>
  );
}

function Prop({
  name,
  height,
  position,
  rotation = 0,
}: {
  name: PropName;
  height: number;
  position: [number, number, number];
  rotation?: number;
}) {
  const obj = useProp(name, height);
  return (
    <primitive object={obj} position={position} rotation={[0, rotation, 0]} />
  );
}

/** The building pack shares one teal palette texture; a hue-shifted copy turns the street warm. */
const warmCache = new Map<string, Texture>();
function warmTexture(tex: Texture, hue: number): Texture {
  const cached = warmCache.get(`${tex.uuid}:${hue}`);
  if (cached) return cached;
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  // shortcut: no canvas filter support (old Safari) keeps the original colours.
  if (!ctx || !("filter" in ctx)) return tex;
  ctx.filter = `hue-rotate(${hue}deg) saturate(0.8) brightness(1.08)`;
  ctx.drawImage(img, 0, 0);
  const out = new CanvasTexture(canvas);
  out.flipY = tex.flipY;
  out.colorSpace = tex.colorSpace;
  out.magFilter = tex.magFilter;
  out.minFilter = tex.minFilter;
  warmCache.set(`${tex.uuid}:${hue}`, out);
  return out;
}

/** Facade hue shift per house, so the row is not one colour. */
const HUES = [-150, -165, -135, -175, -145];

function House({ name, height, position, hue }: { name: PropName; height: number; position: [number, number, number]; hue: number }) {
  const base = useProp(name, height);
  const obj = useMemo(() => {
    const copy = base.clone(true);
    copy.traverse((o) => {
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.map) {
        o.material = o.material.clone();
        o.material.map = warmTexture(o.material.map, hue);
      }
    });
    return copy;
  }, [base, hue]);
  useEffect(
    () => () =>
      obj.traverse((o) => {
        if (o instanceof Mesh && o.material instanceof MeshStandardMaterial) o.material.dispose();
      }),
    [obj],
  );
  return <primitive object={obj} position={position} />;
}

/** Neighbouring blocks: the shop sits in a real street instead of floating in the dark. */
export function Neighbourhood({ w, d }: { w: number; d: number }) {
  const back = -d / 2 - 4.5;
  const side = w / 2 + 4.2;
  const blocks = useMemo(
    () =>
      [
        { name: "house3", h: 4.6, p: [-side - 0.6, 0, -1.2] },
        { name: "houseWide", h: 3.4, p: [side + 1.4, 0, -1] },
        { name: "house2", h: 3.6, p: [-side - 6.2, 0, -1.6] },
        { name: "house3", h: 5, p: [side + 6.8, 0, -1.8] },
        { name: "tower", h: 6.2, p: [-3, 0, back - 2] },
        { name: "house2", h: 3.8, p: [5, 0, back - 1] },
        { name: "houseWide", h: 3.8, p: [-11.5, 0, back - 2.5] },
        { name: "house3", h: 5.2, p: [12, 0, back - 2.5] },
      ] as const,
    [side, back],
  );
  return (
    <group>
      {blocks.map((b, i) => (
        <House key={i} name={b.name} height={b.h} position={[b.p[0], b.p[1], b.p[2]]} hue={HUES[i % HUES.length]} />
      ))}
    </group>
  );
}

export function Greenery({ front, w }: { front: number; w: number }) {
  const z = front + STREET.farWalk[1] + 1.4;
  return (
    <group>
      {[-14, -8.5, -2.5, 4, 10, 15.5].map((x, i) => (
        <Prop
          key={x}
          name={i % 2 ? "tree3" : "tree1"}
          height={3.4 + (i % 3) * 0.5}
          position={[x, 0, z + (i % 2) * 1.2]}
        />
      ))}
      {[-w / 2 - 1, w / 2 + 1].map((x) => (
        <Prop key={x} name="bush" height={0.7} position={[x, 0, front - 0.2]} />
      ))}
      <Prop
        name="bin"
        height={0.75}
        position={[w / 2 + 0.6, 0, front + 1.9]}
        rotation={-0.4}
      />
    </group>
  );
}

/** Street lights along the sidewalk; real light only from the two nearest, the rest glow. */
export function Lamps({ front, lit }: { front: number; lit: boolean }) {
  const xs = [-9, -3.4, 3.4, 9];
  return (
    <group>
      {xs.map((x, i) => (
        <group key={x} position={[x, 0, front + STREET.sidewalk[1] - 0.25]}>
          <Prop name="lamp" height={2.9} position={[0, 0, 0]} />
          {lit && (
            <>
              <mesh position={[0, 2.75, 0]}>
                <sphereGeometry args={[0.12, 12, 12]} />
                <Glow color={PALETTE.glow} power={4} />
              </mesh>
              {(i === 1 || i === 2) && (
                <pointLight
                  position={[0, 2.5, 0.3]}
                  color={PALETTE.glow}
                  intensity={6}
                  distance={6}
                  decay={1.6}
                />
              )}
            </>
          )}
        </group>
      ))}
    </group>
  );
}

export function Billboards({
  level,
  x,
  front,
}: {
  level: number;
  x: number;
  front: number;
}) {
  return (
    <>
      {Array.from({ length: level }, (_, i) => (
        <group key={i} position={[x - i * 1.3, 0, front - 0.6 + i * 0.4]}>
          <mesh position={[0, 1.1, 0]} castShadow>
            <cylinderGeometry args={[0.05, 0.05, 2.2]} />
            <meshStandardMaterial color="#4a4e59" />
          </mesh>
          <mesh position={[0, 2.35, 0]} castShadow>
            <boxGeometry args={[1.1, 0.68, 0.06]} />
            <Glow color={i % 2 ? PALETTE.cream : PALETTE.accent} power={1.1} />
          </mesh>
        </group>
      ))}
    </>
  );
}

export function Rival({ front }: { front: number }) {
  return (
    <group position={[8.6, 0, front - 1.2]}>
      <House name="shop2" height={4.2} position={[0, 0, 0]} hue={-190} />
      <mesh position={[0, 4.55, 1.2]}>
        <boxGeometry args={[2.4, 0.36, 0.06]} />
        <Glow color="#ec6f5d" power={2.6} />
      </mesh>
      <Label position={[0, 4.55, 1.3]} center className="sign3d sign3d--rival">
        Ракета Маркет
      </Label>
    </group>
  );
}

export function FairTents({ front }: { front: number }) {
  const colors = [PALETTE.accent, "#e9875a", PALETTE.cream, "#7fd1a0"];
  return (
    <group position={[-9, 0, front + STREET.farWalk[0] + 0.9]}>
      {colors.map((c, i) => (
        <group key={c} position={[i * 1.5, 0, (i % 2) * 0.5]}>
          <mesh position={[0, 0.55, 0]} castShadow>
            <boxGeometry args={[1.1, 1.1, 1.1]} />
            <meshStandardMaterial color="#f3ead8" />
          </mesh>
          <mesh position={[0, 1.35, 0]} castShadow>
            <coneGeometry args={[0.9, 0.6, 4]} />
            <meshStandardMaterial color={c} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export function OtherStores({
  game,
  current,
  onSelect,
  front,
}: {
  game: GameState;
  current: string;
  onSelect: (id: string) => void;
  front: number;
}) {
  const others = game.stores.filter((s) => s.id !== current);
  return (
    <>
      {others.map((s, i) => {
        const x = (i % 2 ? 1 : -1) * (11 + Math.floor(i / 2) * 4.5);
        return (
          <group
            key={s.id}
            position={[x, 0, front - 1.4]}
            onClick={() => onSelect(s.id)}
          >
            <House name="shop1" height={3} position={[0, 0, 0]} hue={-140} />
            <Label
              position={[0, 3.6, 0.6]}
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
