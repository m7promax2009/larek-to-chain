import { Suspense, useMemo } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, OrthographicCamera } from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { Color } from "three";
import { activeEvents } from "../engine/events";
import type { GameState, Store } from "../engine/types";
import {
  Billboards,
  FairTents,
  Greenery,
  Ground,
  Lamps,
  Neighbourhood,
  OtherStores,
  Rival,
} from "./world/City";
import { preloadWorld } from "./world/models";
import { Customers, Pedestrians } from "./world/People";
import { Shop } from "./world/Shop";
import { SIZE, STREET } from "./world/layout";

export interface WorldProps {
  game: GameState;
  store: Store;
  /** 0..1 — time of the live day: drives the sky from day through sunset to night. */
  fraction: number;
  onSelectStore: (id: string) => void;
}

preloadWorld();

/** Base zoom per stage: the bigger the shop, the further the camera. */
const ZOOM = [92, 66, 50, 46];
/** How far the player may zoom out / in around the base, so the city never ends on screen. */
const ZOOM_OUT = 0.78;
const ZOOM_IN = 2.2;

const SKY = {
  day: new Color("#b9cfe0"),
  dusk: new Color("#e7a777"),
  night: new Color("#1b2236"),
};

/** Day → sunset → night, by the clock of the live day. */
function skyAt(fraction: number): { color: Color; night: number; sun: number } {
  const dusk = Math.min(1, Math.max(0, (fraction - 0.5) / 0.2));
  const night = Math.min(1, Math.max(0, (fraction - 0.68) / 0.2));
  const color = SKY.day.clone().lerp(SKY.dusk, dusk).lerp(SKY.night, night);
  return { color, night, sun: 1 - night * 0.85 };
}

function CameraRig({ stage }: { stage: number }) {
  const width = useThree((st) => st.size.width);
  const zoom = ZOOM[stage] * Math.min(1, Math.max(0.55, width / 900));
  return (
    <>
      <OrthographicCamera
        makeDefault
        position={[9, 8, 11]}
        near={-60}
        far={120}
        zoom={zoom}
      />
      <OrbitControls
        makeDefault
        enablePan={false}
        target={[0, 1, 0]}
        minZoom={zoom * ZOOM_OUT}
        maxZoom={zoom * ZOOM_IN}
        minPolarAngle={0.6}
        maxPolarAngle={1.2}
        minAzimuthAngle={-0.35}
        maxAzimuthAngle={1.35}
        enableDamping
      />
    </>
  );
}

export function World3D({ game, store, fraction, onSelectStore }: WorldProps) {
  const [w, , d] = SIZE[game.stage];
  const front = d / 2;
  const { color, night, sun } = useMemo(() => skyAt(fraction), [fraction]);
  const events = activeEvents(game);
  const rival = events.some((e) => e.kind === "competitor");
  const fair = events.some((e) => e.kind === "fair");
  const narrow = typeof window !== "undefined" && window.innerWidth < 760;
  const route = useMemo(
    () => ({
      laneZ: front + 1.35,
      counter: [
        game.stage === 0 ? 0 : w / 2 - 0.9,
        front + (game.stage === 0 ? 0.45 : -0.2),
      ] as [number, number],
      reach: 13,
    }),
    [front, w, game.stage],
  );

  return (
    <Canvas shadows dpr={[1, 1.75]} gl={{ antialias: true }}>
      <CameraRig stage={game.stage} />
      <color attach="background" args={[color]} />
      <fog attach="fog" args={[color, 26, 52]} />
      <hemisphereLight args={["#fff4e0", "#6b6052", 0.55 + sun * 0.5]} />
      <directionalLight
        castShadow
        position={[7, 12, 6]}
        intensity={0.4 + sun * 1.9}
        color={night > 0.5 ? "#9fb3ff" : "#ffe2b8"}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
        shadow-bias={-0.0004}
      />
      <Ground front={front} />
      <Suspense fallback={null}>
        <Neighbourhood w={w} d={d} />
        <Greenery front={front} w={w} />
        <Lamps front={front} lit={store.upgrades.night > 0 || night > 0.35} />
        <Shop game={game} store={store} night={night} />
        <Billboards level={store.upgrades.ads} x={-w / 2 - 1.4} front={front} />
        {rival && <Rival front={front} />}
        {fair && <FairTents front={front} />}
        {game.stores.length > 1 && (
          <OtherStores
            game={game}
            current={store.id}
            onSelect={onSelectStore}
            front={front}
          />
        )}
        <Customers
          game={game}
          storeId={store.id}
          route={route}
          max={narrow ? 7 : 14}
        />
        <Pedestrians
          z={front + STREET.farWalk[0] + 0.5}
          count={narrow ? 3 : 6}
        />
      </Suspense>
      <EffectComposer multisampling={4}>
        <Bloom
          mipmapBlur
          luminanceThreshold={1}
          intensity={0.55 + night * 0.6}
        />
        <Vignette offset={0.35} darkness={0.35 + night * 0.25} />
      </EffectComposer>
    </Canvas>
  );
}

export default World3D;
