import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { ConnectionState } from "../../../shared/bridge.ts";
import { button, text } from "../ui.ts";
import { Icon } from "./Icon.tsx";

const limit = 4000;

export interface Seed {
  readonly text: string;
  readonly at: number;
}

export interface ComposerProps {
  readonly connection: ConnectionState;
  readonly answering: boolean;
  readonly notice: string | null;
  readonly seed: Seed | null;
  readonly onSend: (text: string) => Promise<boolean>;
  readonly onDismiss: () => void;
  readonly onTalk: (() => void) | null;
}

const soon = {
  voice: "Voice notes are coming soon, buddy. You will talk and I will listen.",
  files: "Sending files is coming soon, buddy. You will drop a file here and I will keep it.",
} as const;

export function Composer({ connection, answering, notice, seed, onSend, onDismiss, onTalk }: ComposerProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const online = connection === "online";
  const trimmed = draft.trim();
  const canSend = online && !sending && trimmed.length > 0 && draft.length <= limit;

  useEffect(() => {
    if (seed === null) {
      return;
    }
    setDraft(seed.text);
    const element = box.current;
    if (element !== null) {
      element.focus();
      element.setSelectionRange(seed.text.length, seed.text.length);
    }
  }, [seed]);

  useEffect(() => {
    if (hint === null) {
      return;
    }
    const timer = window.setTimeout(() => setHint(null), 4500);
    return () => window.clearTimeout(timer);
  }, [hint]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) {
      return;
    }
    setSending(true);
    if (await onSend(trimmed)) {
      setDraft("");
    }
    setSending(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      void submit(event);
    }
  }

  const status = online ? (answering ? "VENOM is answering. You can keep writing." : null) : "Messages can be sent once VENOM is reachable";
  const tool = "grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink transition-colors duration-200 ease-ui hover:bg-white/[0.06] hover:text-green-300";

  return (
    <div className="relative px-1 pt-2 pb-2 sm:px-5 sm:pb-5">
      <form onSubmit={(event) => void submit(event)} className="mx-auto flex max-w-[1000px] flex-col gap-2">
        <div className="ring-live glass-glow flex min-w-0 items-end gap-1 rounded-[34px] py-2 pr-2 pl-3 shadow-[0_0_0_1.5px_rgba(45,240,106,0.85),0_0_26px_-4px_rgba(34,229,95,0.7)] focus-within:shadow-[0_0_0_2px_rgba(77,255,138,0.95),0_0_40px_-4px_rgba(34,229,95,0.85)] sm:pl-4 light:shadow-[0_0_0_1px_rgba(20,140,60,0.18),0_10px_30px_-14px_rgba(20,100,50,0.5)] light:focus-within:shadow-[0_0_0_2px_#5fd88a,0_10px_30px_-14px_rgba(20,100,50,0.5)]">
          <span className="mb-1 hidden items-center sm:flex">
            <button type="button" onClick={() => setHint(soon.files)} aria-label="Attach a file, coming soon" title="Attach a file" className={tool}>
              <Icon name="clip" className="h-[21px] w-[21px]" />
            </button>
            <span aria-hidden="true" className="mx-2 h-7 w-px bg-white/[0.12] light:bg-[#0b140f]/[0.12]" />
            <button type="button" onClick={() => setHint(soon.voice)} aria-label="Voice note, coming soon" title="Voice note" className={tool}>
              <Icon name="wave" className="h-[22px] w-[22px]" />
            </button>
            <span aria-hidden="true" className="mx-2 h-7 w-px bg-white/[0.12] light:bg-[#0b140f]/[0.12]" />
          </span>
          <label htmlFor="message" className="sr-only">
            Message
          </label>
          <textarea
            ref={box}
            id="message"
            autoFocus
            rows={1}
            maxLength={limit}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Message VENOM..."
            className="field-sizing-content max-h-40 min-h-[52px] w-full resize-none bg-transparent py-3.5 pl-1 text-[16.5px] text-ink outline-none placeholder:text-ink-muted focus-visible:shadow-none"
          />
          {onTalk !== null && trimmed === "" ? (
            <button type="button" onClick={onTalk} disabled={!online} aria-label="Talk to VENOM" className="talk-orb grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full transition-transform active:scale-95 disabled:opacity-60">
              <Icon name="mic" className="h-6 w-6" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              aria-label="Send"
              className="glossy grid h-[52px] w-[52px] shrink-0 place-items-center rounded-full transition-[transform,filter,opacity] duration-200 ease-ui hover:brightness-110 active:scale-95 disabled:opacity-80 sm:h-14 sm:w-14"
            >
              <Icon name="send" className="h-6 w-6" />
            </button>
          )}
        </div>
        {(notice !== null || hint !== null || status !== null || draft.length > limit - 500) && (
          <div className={`flex min-h-5 items-center justify-between gap-3 px-5 ${text.detail}`}>
            {notice !== null ? (
              <span role="alert" className="flex items-center gap-1.5 text-red-400">
                <Icon name="cross" />
                <span>{notice}</span>
                <button type="button" onClick={onDismiss} className={`${button.ghost} px-1.5 py-0 text-[11.5px]`}>
                  Dismiss
                </button>
              </span>
            ) : hint !== null ? (
              <span role="status" className="flex animate-rise items-center gap-1.5 text-green-300 light:text-green-200">
                <Icon name="sparkle" />
                <span>{hint}</span>
              </span>
            ) : (
              <span className="text-ink-muted">{status}</span>
            )}
            {draft.length > limit - 500 && (
              <span className="tabular text-ink-faint">
                {draft.length} / {limit}
              </span>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
