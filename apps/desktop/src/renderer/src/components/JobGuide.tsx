import { useCallback, useEffect, useState } from "react";
import type { VenomBridge } from "../../../shared/bridge.ts";
import { pageHost, type BuildView } from "../../../shared/build-view.ts";
import { button } from "../ui.ts";
import "../world.css";

type GuideBridge = Pick<VenomBridge, "builds" | "onBuild" | "guided" | "onGuided" | "closeGuide" | "buildKey">;

export function JobGuide({ bridge }: { readonly bridge: GuideBridge }) {
  const [job, setJob] = useState<string | null>(null);
  const [build, setBuild] = useState<BuildView | null>(null);
  const [step, setStep] = useState(0);
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    const begin = (id: string | null) => {
      setJob(id);
      setStep(0);
      setSaid(null);
      void bridge.builds().then((views) => setBuild(views.find((view) => view.job === id) ?? null));
    };
    void bridge.guided().then(begin);
    return bridge.onGuided(begin);
  }, [bridge]);

  useEffect(() => bridge.onBuild((view) => (view.job === job ? setBuild(view) : undefined)), [bridge, job]);

  const need = build?.need ?? null;
  const press = useCallback(
    async (kind: "page" | "place" | "finished", next: number) => {
      if (job === null || need === null) {
        return;
      }
      const answer = await bridge.buildKey(job, need.key, kind).catch(() => ({ ok: false as const, reason: "VENOM could not do that. Try again." }));
      setSaid(answer.ok ? null : answer.reason);
      if (answer.ok && kind === "finished") {
        void bridge.closeGuide(true);
      } else if (answer.ok) {
        setStep(next);
      }
    },
    [bridge, job, need],
  );

  const turn = (next: number) => {
    setSaid(null);
    setStep(next);
  };

  if (need === null) {
    return (
      <main className="guide">
        <div className="guide-orb" aria-hidden="true" />
        <h2>No key is needed now</h2>
        <div className="guide-acts">
          <button type="button" className={button.primary} onClick={() => void bridge.closeGuide(true)}>
            Back to Jobs
          </button>
        </div>
      </main>
    );
  }

  const last = need.steps.length + 1;
  const here = need.steps[step - 1];
  const hers = step === last || here?.personal === true;
  const title = step === 0 ? need.name : step === last ? `Paste it after ${need.key}= and save the file` : (here?.say ?? "");
  const words = step === 0 ? need.why : step === last ? "It stays in your project on this computer. VENOM never shows it or sends it." : hers ? "This part is personal. Do it yourself, VENOM waits." : `On ${pageHost(need.page)}`;

  return (
    <main className="guide">
      <div className={`guide-orb ${hers ? "guide-orb-hers" : ""}`} aria-hidden="true" />
      <div aria-live="polite">
        <h2>{title}</h2>
        <p>{said ?? words}</p>
      </div>
      <div className="guide-acts">
        {step === 0 && (
          <button type="button" className={button.primary} onClick={() => void press("page", 1)}>
            Lead me to {pageHost(need.page)}
          </button>
        )}
        {step > 0 && step < last && (
          <button type="button" className={button.primary} onClick={() => (step === last - 1 ? void press("place", last) : turn(step + 1))}>
            {step === last - 1 ? "I finished, show me where to paste" : "Next"}
          </button>
        )}
        {step === last && (
          <>
            <button type="button" className={button.primary} onClick={() => void press("finished", last)}>
              I pasted it
            </button>
            <button type="button" className={button.compact} onClick={() => void press("place", last)}>
              Open the file again
            </button>
          </>
        )}
        {step > 0 && (
          <button type="button" className={button.compact} onClick={() => turn(step - 1)}>
            Back
          </button>
        )}
        <button type="button" className={`${button.compact} ml-auto`} onClick={() => void bridge.closeGuide(false)}>
          Later
        </button>
      </div>
      <div className="guide-trail" role="progressbar" aria-valuenow={step} aria-valuemin={0} aria-valuemax={last}>
        {Array.from({ length: last + 1 }, (_, index) => (
          <span key={index} className={index < step ? "guide-past" : index === step ? "guide-here" : ""} />
        ))}
      </div>
    </main>
  );
}
