import { useEffect, useState } from "react";
import type { CoverAct, CoverNotice } from "../../../shared/build-view.ts";
import { timeWords } from "../../../shared/job-calendar.ts";
import { noticeLook } from "../cover-look.ts";
import { CoverStage } from "./CoverStage.tsx";
import "../notice.css";

export function JobNotice({ notice, theme, onAct }: { readonly notice: CoverNotice; readonly theme: string; readonly onAct: (act: CoverAct) => void }) {
  const [left, setLeft] = useState(() => notice.ends - Date.now());

  useEffect(() => {
    const clock = window.setInterval(() => setLeft(notice.ends - Date.now()), 200);
    return () => window.clearInterval(clock);
  }, [notice.ends]);

  const seconds = Math.max(0, Math.ceil(left / 1000));
  return (
    <main className="notice" role="alertdialog" aria-label={`Time for ${notice.name}`}>
      <CoverStage look={noticeLook(notice)} ring={null} moving theme={theme} />
      <section>
        <h1>Time for {notice.name}, buddy</h1>
        <p>It is in your plan until {timeWords(notice.until)}</p>
        <div className="cover-keys">
          <button type="button" className="cover-go cover-wide" onClick={() => onAct("begin")}>
            Start now
          </button>
          <button type="button" onClick={() => onAct("skip")}>
            Not today
          </button>
        </div>
      </section>
      <div className="notice-time" aria-hidden="true">
        <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / notice.lasts))})` }} />
      </div>
      <time>Starts by itself in {seconds} s</time>
    </main>
  );
}
