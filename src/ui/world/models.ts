import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import { Box3, Mesh, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

/** CC0 models by Quaternius, see public/models/LICENSE.md. */
const BASE = "/models/";
export const PEOPLE = [
  "p_men_Casual",
  "p_men_Casual2",
  "p_men_Suit",
  "p_men_Worker",
  "p_men_Farmer",
  "p_women_Casual",
  "p_women_Formal",
  "p_women_Suit",
  "p_women_Worker",
] as const;
export type PersonModel = (typeof PEOPLE)[number];

export const PROPS = {
  tree1: "CommonTree_1",
  tree3: "CommonTree_3",
  bush: "Bush_Common_Flowers",
  lamp: "Streetlight_Single",
  shelf: "Shelf_Large",
  fridge: "Kitchen_Fridge",
  plant: "Houseplant_3",
  bin: "Trashcan_Green",
  house2: "2Story_Balcony_Mat",
  house3: "3Story_Balcony_Mat",
  houseWide: "2Story_Wide_Mat",
  shop2: "2Story_Sign_Mat",
  shop1: "1Story_Sign_Mat",
  tower: "4Story_Wide_2Doors_Roof_Mat",
} as const;
export type PropName = keyof typeof PROPS;

const url = (file: string): string => `${BASE}${file}.glb`;

/** Each customer type looks like someone you would meet at that time on that street. */
const BY_PERSONA: Record<string, readonly PersonModel[]> = {
  student: ["p_men_Casual2", "p_women_Casual"],
  accountant: ["p_women_Formal", "p_men_Suit"],
  grandpa: ["p_men_Farmer", "p_men_Worker", "p_men_Casual"],
  mom: ["p_women_Casual", "p_women_Worker"],
  office: ["p_men_Suit", "p_women_Suit"],
  tourist: ["p_men_Casual", "p_men_Worker"],
};

export const modelForPersona = (persona: string, seed: number): PersonModel => {
  const list = BY_PERSONA[persona] ?? PEOPLE;
  return list[seed % list.length];
};

const enableShadows = (root: Object3D): void => {
  root.traverse((o) => {
    if (o instanceof Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
};

/** A static prop scaled to a target height (packs come in different units). */
export function useProp(name: PropName, height: number): Object3D {
  const { scene } = useGLTF(url(PROPS[name]));
  return useMemo(() => {
    const copy = scene.clone(true);
    const size = new Box3().setFromObject(copy).getSize(new Vector3());
    copy.scale.setScalar(height / Math.max(size.y, 0.001));
    enableShadows(copy);
    return copy;
  }, [scene, height]);
}

/** A person with its own skeleton, so every walker can move its legs independently. */
export function usePerson(model: PersonModel): Object3D {
  const { scene } = useGLTF(url(model));
  const person = useMemo(() => {
    const copy = cloneSkinned(scene);
    enableShadows(copy);
    return copy;
  }, [scene]);
  // Each clone owns a skeleton with a GPU bone texture; geometry and materials stay shared.
  useEffect(
    () => () =>
      person.traverse((o) => {
        if (o instanceof SkinnedMesh) o.skeleton.dispose();
      }),
    [person],
  );
  return person;
}

export const preloadWorld = (): void => {
  for (const p of PEOPLE) useGLTF.preload(url(p));
  for (const f of Object.values(PROPS)) useGLTF.preload(url(f));
};
