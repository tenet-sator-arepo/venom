import { useEffect, useState } from "react";
import type { BuildLive } from "../../../shared/build-view.ts";
import { spentWords } from "../box-view.ts";
import { Switch } from "./Switch.tsx";
import "../setup.css";

export interface JobLiveProps {
  readonly live: BuildLive;
  readonly onFront: (front: boolean) => void;
}

export function JobLive({ live, onFront }: JobLiveProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  return (
    <section className="live" aria-label="What VENOM does right now">
      <header>
        <b>{live.piece}</b>
        <time>{spentWords(now - live.began)}</time>
      </header>
      <ul>
        {live.steps.map(({ words, state }, index) => (
          <li key={`${index}:${words}`} className={`live-${state}`}>
            <i aria-hidden="true" />
            <span>{words}</span>
          </li>
        ))}
      </ul>
      {live.printed !== "" && <pre>{live.printed}</pre>}
      <footer>
        <span>Work in front of me</span>
        <Switch label="Work in front of me" hint="Open the real programs and work there" on={live.front} disabled={false} onFlip={() => onFront(!live.front)} />
      </footer>
    </section>
  );
}
