// Shared sizes and colours of the 3D street.

/** Width, height, depth of the building at each stage. */
export const SIZE: [number, number, number][] = [
  [2.8, 2.2, 1.9],
  [4.6, 2.9, 3.2],
  [7.2, 3.5, 4.2],
  [7.2, 3.5, 4.2],
];

export const PALETTE = {
  accent: "#f3b13f",
  cream: "#f3ead8",
  plaster: "#e6d8bd",
  brick: "#c2734f",
  concrete: "#d8d1c3",
  trim: "#4a3f35",
  roof: "#3a3e48",
  glass: "#a9d4e8",
  wood: "#8a6242",
  glow: "#ffd58a",
};

/** Street layout in front of the shop, measured from its front wall (z grows towards the camera). */
export const STREET = {
  sidewalk: [0.15, 2.4] as const,
  road: [2.4, 5.6] as const,
  farWalk: [5.6, 7.4] as const,
};
