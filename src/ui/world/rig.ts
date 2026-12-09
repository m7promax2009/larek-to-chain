import { Bone, Quaternion, Vector3, type Object3D } from "three";

/**
 * The CC0 people come rigged but without animation clips, so the walk is posed in code.
 * Rotations are given in the model's own frame (+Y up, +Z forward) and converted to each bone's
 * local frame once, from the rest pose: local = parentRest⁻¹ · delta · parentRest · rest.
 */
interface Joint {
  bone: Bone;
  rest: Quaternion;
  parent: Quaternion;
  parentInv: Quaternion;
}
export type Rig = Partial<Record<JointName, Joint>>;
type JointName =
  | "UpperArmL"
  | "UpperArmR"
  | "LowerArmL"
  | "LowerArmR"
  | "UpperLegL"
  | "UpperLegR"
  | "LowerLegL"
  | "LowerLegR";
const NAMES: JointName[] = [
  "UpperArmL",
  "UpperArmR",
  "LowerArmL",
  "LowerArmR",
  "UpperLegL",
  "UpperLegR",
  "LowerLegL",
  "LowerLegR",
];

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const qa = new Quaternion();
const qb = new Quaternion();

export function makeRig(root: Object3D): Rig {
  root.updateWorldMatrix(true, true);
  const rig: Rig = {};
  root.traverse((o) => {
    if (!(o instanceof Bone)) return;
    // three strips dots from node names: "UpperArm.L" → "UpperArmL".
    const name = o.name.replace(/[^A-Za-z]/g, "") as JointName;
    if (!NAMES.includes(name) || !o.parent) return;
    const parent = o.parent.getWorldQuaternion(new Quaternion());
    rig[name] = {
      bone: o,
      rest: o.quaternion.clone(),
      parent,
      parentInv: parent.clone().invert(),
    };
  });
  return rig;
}

const pose = (j: Joint | undefined, delta: Quaternion): void => {
  if (!j) return;
  j.bone.quaternion
    .copy(j.parentInv)
    .multiply(delta)
    .multiply(j.parent)
    .multiply(j.rest);
};

/** Arms down from the T-pose, then swung around the shoulder (positive = forward). */
const arm = (j: Joint | undefined, side: 1 | -1, swing: number): void => {
  qa.setFromAxisAngle(Z, -side * 1.3);
  qb.setFromAxisAngle(X, -swing);
  pose(j, qb.multiply(qa));
};

const leg = (j: Joint | undefined, swing: number): void => {
  pose(j, qa.setFromAxisAngle(X, -swing));
};

const knee = (j: Joint | undefined, bend: number): void => {
  pose(j, qa.setFromAxisAngle(X, bend));
};

/**
 * `phase` advances with distance walked; `stride` 0 = standing still, 1 = full walk.
 * `wave` lifts the right forearm (a greeting at the counter).
 */
export function animate(rig: Rig, phase: number, stride: number, wave = 0): void {
  const s = Math.sin(phase) * stride;
  leg(rig.UpperLegL, s * 0.55);
  leg(rig.UpperLegR, -s * 0.55);
  // Knees only bend backwards (positive X turns the shin back), more while the leg swings forward.
  knee(rig.LowerLegL, Math.max(0, Math.cos(phase)) * 0.8 * stride);
  knee(rig.LowerLegR, Math.max(0, -Math.cos(phase)) * 0.8 * stride);
  arm(rig.UpperArmL, 1, -s * 0.45);
  arm(rig.UpperArmR, -1, s * 0.45 + wave * 1.7);
  // Elbows bend forward; in the T-pose that is a turn around Y, opposite for each side.
  pose(rig.LowerArmL, qa.setFromAxisAngle(Y, -(0.2 + stride * 0.25)));
  pose(rig.LowerArmR, qa.setFromAxisAngle(Y, 0.2 + stride * 0.25 + wave * 1.1));
}
