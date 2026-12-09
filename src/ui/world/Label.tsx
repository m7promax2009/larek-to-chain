import { useEffect, useState, type ComponentProps } from "react";
import { Html } from "@react-three/drei";

/**
 * Static labels mounted together with the Canvas came up empty (drei re-creates the label root once the
 * canvas connects its events). Mounting them one frame later avoids that.
 */
export function Label(props: ComponentProps<typeof Html>) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return ready ? <Html {...props} /> : null;
}
