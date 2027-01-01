import { useEffect, useMemo, useRef } from "react";
import { CoverScene, type CoverSceneView } from "../cover-scene.ts";

export function CoverStage({ look, ring, moving, theme }: CoverSceneView & { readonly theme: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<CoverScene | null>(null);
  const seen: CoverSceneView = { look, ring, moving };
  const held = useRef(seen);
  held.current = seen;

  useEffect(() => {
    if (canvas.current === null) {
      return;
    }
    try {
      const made = new CoverScene(canvas.current);
      scene.current = made;
      return () => {
        scene.current = null;
        made.close();
      };
    } catch {
      return;
    }
  }, []);

  const sight = useMemo(() => JSON.stringify([theme, seen]), [seen, theme]);
  useEffect(() => scene.current?.show(held.current), [sight]);
  return <canvas ref={canvas} aria-hidden="true" />;
}
