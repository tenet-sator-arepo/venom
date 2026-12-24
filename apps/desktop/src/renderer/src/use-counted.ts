import { useEffect, useRef, useState } from "react";
import { countTo } from "./jobs-view.ts";

const countMs = 1200;

export function useCounted(target: number): number {
  const [shown, setShown] = useState(target);
  const last = useRef(target);
  useEffect(() => {
    const from = last.current;
    if (from === target) {
      return;
    }
    const began = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const passed = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? countMs : now - began;
      last.current = countTo(from, target, passed, countMs);
      setShown(last.current);
      if (passed < countMs) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}
