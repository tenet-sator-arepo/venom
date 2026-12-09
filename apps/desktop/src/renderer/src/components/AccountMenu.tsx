import type { Account, DrillKind, SkippableEffect } from "@venom/contracts";
import { useEffect, useRef, useState } from "react";
import { button, field, surface, text } from "../ui.ts";
import { Icon } from "./Icon.tsx";

const skippedWords: Record<SkippableEffect, string> = {
  deletes: "Deleting things",
  posts: "Posting or sending things",
  reaches_outside: "Reaching outside this device",
};

const drillsOffered: readonly { readonly kind: DrillKind; readonly label: string }[] = [
  { kind: "wait", label: "Run the 30 second drill" },
  { kind: "sensitive", label: "Run the confirmation drill" },
];

export interface AccountMenuProps {
  readonly account: Account;
  readonly skipped: readonly SkippableEffect[];
  readonly saving: boolean;
  readonly failure: string | null;
  readonly developer: boolean;
  readonly onAskAgain: (effect: SkippableEffect) => void;
  readonly onDrill: (kind: DrillKind) => Promise<boolean>;
  readonly onSignOut: () => Promise<boolean>;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
  const letters = parts.length > 1 ? `${parts[0]?.[0] ?? ""}${parts.at(-1)?.[0] ?? ""}` : name.trim().slice(0, 2);
  return letters.toUpperCase() || "V";
}

export function AccountMenu({ account, skipped, saving, failure, developer, onAskAgain, onDrill, onSignOut }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    function outside(event: PointerEvent) {
      if (root.current !== null && !root.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setLeaving(false);
    }
  }, [open]);

  async function run(work: () => Promise<boolean>) {
    setBusy(true);
    await work();
    setBusy(false);
    setOpen(false);
  }

  return (
    <div ref={root} className="relative min-w-0">
      <button
        ref={toggle}
        type="button"
        onClick={() => setOpen((shown) => !shown)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Settings for ${account.name}`}
        title="Settings"
        className="group flex items-center gap-2 rounded-full"
      >
        <span className="grid h-11 w-11 place-items-center rounded-full bg-[radial-gradient(circle_at_40%_30%,#174a28,#041209)] text-[17px] sm:h-12 sm:w-12 sm:text-[18px] font-extrabold text-green-300 shadow-[0_0_0_2px_#2df06a,0_0_18px_-2px_rgba(34,229,95,0.85),inset_0_2px_3px_rgba(255,255,255,0.15)] transition-transform duration-200 ease-ui group-active:scale-95 light:bg-[radial-gradient(circle_at_40%_30%,#f2fff6,#c8f3d6)] light:text-green-200 light:shadow-[0_0_0_2px_#3ad56c,0_8px_16px_-8px_rgba(20,140,60,0.7),inset_0_2px_3px_#fff]">
          {initials(account.name)}
        </span>
        <Icon name="chevron" className={`hidden h-[18px] w-[18px] text-ink transition-transform duration-300 ease-ui sm:block ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="dialog" aria-label="Your account" className={`absolute top-full right-0 z-30 mt-3 flex w-[340px] max-w-[calc(100vw-2rem)] animate-rise flex-col gap-4 p-5 ${surface.overlay}`}>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className={text.eyebrow}>Settings</span>
            <span className="truncate font-medium text-ink">{account.name}</span>
            <span className={`truncate ${text.support}`}>{account.email}</span>
          </div>
          <section aria-label="Don't ask me before" className="flex flex-col gap-2">
            <h3 className={field.label}>Don't ask me before</h3>
            {skipped.length === 0 ? (
              <p className={text.support}>VENOM asks before deleting, posting and reaching outside this device. Say "don't ask me before posting" in the chat to change that.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {skipped.map((effect) => (
                  <li key={effect} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 text-sm text-ink">{skippedWords[effect]}</span>
                    <button type="button" disabled={saving} onClick={() => onAskAgain(effect)} className={button.compact}>
                      Ask again
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className={`${text.detail} text-ink-faint`}>Paying and passwords always ask.</p>
            {failure !== null && (
              <p role="alert" className={field.error}>
                <Icon name="cross" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{failure}</span>
              </p>
            )}
          </section>
          {developer && (
            <section aria-label="Developer drills" className="flex flex-col gap-2">
              <h3 className={field.label}>Developer drills</h3>
              {drillsOffered.map((drill) => (
                <button key={drill.kind} type="button" disabled={busy} onClick={() => void run(() => onDrill(drill.kind))} className={button.compact}>
                  {drill.label}
                </button>
              ))}
            </section>
          )}
          <div className="border-t border-line-subtle pt-3">
            {leaving ? (
              <div role="alertdialog" aria-label="Sign out" className="flex flex-col gap-3">
                <p className={text.support}>Sign this computer out of VENOM? To use it again you will need your email, your secret word and an emailed code.</p>
                <div className="flex gap-2">
                  <button type="button" autoFocus onClick={() => setLeaving(false)} className={button.gateCancel}>
                    Cancel
                  </button>
                  <button type="button" disabled={busy} onClick={() => void run(onSignOut)} className={button.gateApprove}>
                    <Icon name="warning" className="h-3.5 w-3.5 text-status-wait" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setLeaving(true)} className={`${button.ghost} -ml-3`}>
                Sign out of this device
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
