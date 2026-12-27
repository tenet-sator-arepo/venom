import { useState, type KeyboardEvent } from "react";
import type { BuildIdea } from "@venom/contracts";
import { button } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import "../grow.css";

export interface JobGrowProps {
  readonly ideas: readonly BuildIdea[];
  readonly open: boolean;
  readonly onAdd: (words: string) => Promise<string | null>;
  readonly onIdea: (what: string, yes: boolean) => Promise<string | null>;
}

const mostWords = 2000;

export function JobGrow({ ideas, open, onAdd, onIdea }: JobGrowProps) {
  const [words, setWords] = useState("");
  const [sending, setSending] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);

  const add = async () => {
    if (words.trim() === "" || sending) {
      return;
    }
    setSending(true);
    const reason = await onAdd(words);
    setSending(false);
    setTrouble(reason);
    if (reason === null) {
      setWords("");
    }
  };

  const answer = async (what: string, yes: boolean) => {
    setAnswering(what);
    setTrouble(await onIdea(what, yes));
    setAnswering(null);
  };

  const press = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void add();
    }
  };

  return (
    <>
      {ideas.length > 0 && (
        <section className="grow-ideas" aria-label="VENOM proposes">
          <h4>
            <Icon name="sparkle" className="h-4 w-4" />
            Did you think of this, buddy?
          </h4>
          {ideas.map(({ what, why }) => (
            <article key={what} className="grow-idea" aria-busy={answering === what}>
              <b>{what}</b>
              <small>{why}</small>
              <div>
                <button type="button" className={button.compact} disabled={answering !== null} onClick={() => void answer(what, false)}>
                  Not needed
                </button>
                <button type="button" className="grow-yes" disabled={answering !== null} onClick={() => void answer(what, true)}>
                  Add it
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
      {open && (
        <div className="grow-add">
          <textarea aria-label="Add something to this job" placeholder="Forgot something? Add it here" rows={1} maxLength={mostWords} value={words} onChange={(event) => setWords(event.target.value)} onKeyDown={press} />
          <button type="button" aria-label="Add it to the job" title="Add it to the job" disabled={words.trim() === "" || sending} onClick={() => void add()}>
            <Icon name="plane" className="h-[17px] w-[17px]" />
          </button>
        </div>
      )}
      {trouble !== null && (
        <p className="grow-trouble" role="status">
          {trouble}
        </p>
      )}
    </>
  );
}
