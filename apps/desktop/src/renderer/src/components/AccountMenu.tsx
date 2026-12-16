import { ruleLimits, type Account, type DrillKind, type OwnRule, type SkippableEffect } from "@venom/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTheme } from "../use-theme.ts";
import { pitchRange } from "../voice/pitch.ts";
import { keepPitch, storedPitch } from "../voice/saved-pitch.ts";
import { button, field, text } from "../ui.ts";
import { Icon, type IconName } from "./Icon.tsx";

const effects: readonly { readonly effect: SkippableEffect; readonly label: string; readonly icon: IconName }[] = [
  { effect: "deletes", label: "Deleting things", icon: "trash" },
  { effect: "posts", label: "Posting or sending things", icon: "send" },
  { effect: "reaches_outside", label: "Reaching outside this device", icon: "globe" },
];

const drillsOffered: readonly { readonly kind: DrillKind; readonly label: string }[] = [
  { kind: "wait", label: "Run the 30 second drill" },
  { kind: "sensitive", label: "Run the confirmation drill" },
];

export interface AccountMenuProps {
  readonly account: Account;
  readonly rules: readonly OwnRule[];
  readonly rulesBusy: boolean;
  readonly onAddRule: (words: string) => Promise<boolean>;
  readonly onRemoveRule: (ruleId: string) => Promise<boolean>;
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

function Switch({ on, label, disabled, hint, onFlip }: { readonly on: boolean; readonly label: string; readonly disabled: boolean; readonly hint: string; readonly onFlip: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={hint}
      disabled={disabled}
      onClick={onFlip}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-[background,box-shadow] duration-300 ease-ui disabled:cursor-default ${
        on
          ? "bg-linear-to-b from-[#5dff95] to-[#13b94a] shadow-[inset_0_1px_1px_rgba(255,255,255,0.5),0_0_14px_-3px_rgba(34,229,95,0.9)]"
          : "bg-white/[0.08] shadow-[inset_0_2px_4px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.08)] light:bg-[#0b140f]/[0.1] light:shadow-[inset_0_2px_3px_rgba(20,60,35,0.18)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-linear-to-b from-[#ffffff] to-[#dfe8e2] shadow-[0_2px_5px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-ui ${on ? "translate-x-5" : ""}`}
      />
    </button>
  );
}

function Row({ icon, title, note, tile = "glass text-ink", children }: { readonly icon: IconName; readonly title: string; readonly note?: string; readonly tile?: string; readonly children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[11px] ${tile}`}>
        <Icon name={icon} className="h-[18px] w-[18px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14.5px] font-semibold text-ink">{title}</span>
        {note !== undefined && <span className="text-[12.5px] leading-snug text-ink-muted">{note}</span>}
      </span>
      {children}
    </div>
  );
}

function OwnRules({ rules, saving, onAdd, onRemove }: { readonly rules: readonly OwnRule[]; readonly saving: boolean; readonly onAdd: (words: string) => Promise<boolean>; readonly onRemove: (ruleId: string) => Promise<boolean> }) {
  const [words, setWords] = useState("");
  const clean = words.trim();

  async function add() {
    if (clean.length > 0 && (await onAdd(clean))) {
      setWords("");
    }
  }

  return (
    <>
      {rules.map((rule) => (
        <div key={rule.id} className="flex items-center gap-3 py-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] tile-green">
            <Icon name="shield" className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1 text-[14px] leading-snug font-medium text-ink">{rule.words}</span>
          <button type="button" disabled={saving} onClick={() => void onRemove(rule.id)} aria-label={`Remove the rule: ${rule.words}`} title="Remove this rule" className={button.mini}>
            <Icon name="cross" className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <form
        className="flex flex-col gap-2 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-ink-muted">Write it any way you like. VENOM's thinker reads these before every move.</span>
          <input value={words} onChange={(event) => setWords(event.target.value)} maxLength={ruleLimits.words} placeholder="Ask me before I send an email to my boss" className={field.text} />
        </label>
        <button type="submit" disabled={saving || clean.length === 0} className={`${button.gateApprove} self-end`}>
          <Icon name="plus" className="h-3.5 w-3.5" />
          Add my rule
        </button>
      </form>
    </>
  );
}

function VoicePitch() {
  const [pitch, setPitch] = useState(storedPitch);
  return (
    <label className="flex flex-col gap-2 py-3">
      <span className="text-[14.5px] font-semibold text-ink">How deep I speak</span>
      <input
        type="range"
        min={pitchRange.lowest}
        max={pitchRange.highest}
        step={pitchRange.step}
        value={pitch}
        onChange={(event) => {
          const next = Number(event.target.value);
          setPitch(next);
          keepPitch(next);
        }}
        className="w-full accent-green-500 light:[color-scheme:light]"
      />
      <span className="flex justify-between text-[12.5px] text-ink-muted">
        <span>Deep bass</span>
        <span>Very thin</span>
      </span>
    </label>
  );
}

function Group({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <h3 className="hud px-1 text-[10px] text-ink-muted">{label}</h3>
      <div className="glass flex flex-col divide-y divide-white/[0.06] rounded-[18px] px-3 light:divide-[#0b140f]/[0.06]">{children}</div>
    </section>
  );
}

export function AccountMenu({ account, rules, rulesBusy, onAddRule, onRemoveRule, skipped, saving, failure, developer, onAskAgain, onDrill, onSignOut }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const { theme, toggle: flipTheme } = useTheme();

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

  const badge =
    "grid place-items-center rounded-full bg-[radial-gradient(circle_at_40%_30%,#174a28,#041209)] font-extrabold text-green-300 shadow-[0_0_0_2px_#2df06a,0_0_18px_-2px_rgba(34,229,95,0.85),inset_0_2px_3px_rgba(255,255,255,0.15)] light:bg-[radial-gradient(circle_at_40%_30%,#f2fff6,#c8f3d6)] light:text-green-200 light:shadow-[0_0_0_2px_#3ad56c,0_8px_16px_-8px_rgba(20,140,60,0.7),inset_0_2px_3px_#fff]";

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
        <span className={`${badge} h-11 w-11 text-[17px] transition-transform duration-200 ease-ui group-active:scale-95 sm:h-12 sm:w-12 sm:text-[18px]`}>{initials(account.name)}</span>
        <Icon name="chevron" className={`hidden h-[18px] w-[18px] text-ink transition-transform duration-300 ease-ui sm:block ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Your account"
          className="absolute top-full right-0 z-30 mt-3 border border-green-400/25 bg-[#050a07f5] shadow-[0_24px_60px_-20px_#000,0_0_40px_-12px_rgba(34,229,95,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl light:border-[#0b140f]/10 light:bg-[#fbfefcf7] light:shadow-[0_24px_50px_-22px_rgba(20,60,35,0.45),inset_0_1px_0_#fff] flex max-h-[calc(100dvh-110px)] w-[380px] max-w-[calc(100vw-1.5rem)] animate-rise flex-col gap-4 overflow-y-auto rounded-panel p-4"
        >
          <div className="flex items-center gap-3.5 px-1 pt-1">
            <span className={`${badge} h-[52px] w-[52px] shrink-0 text-[19px]`}>{initials(account.name)}</span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="hud text-[10px] text-green-300">Settings</span>
              <span className="truncate text-[17px] font-bold text-ink">{account.name}</span>
              <span className="truncate text-[13px] text-ink-muted">{account.email}</span>
            </div>
          </div>
          <Group label="Look">
            <Row icon={theme === "dark" ? "moon" : "sun"} title="Dark theme" note={theme === "dark" ? "Black and neon green" : "White and mint"} tile="tile-green">
              <Switch on={theme === "dark"} label="Dark theme" disabled={false} hint={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} onFlip={flipTheme} />
            </Row>
          </Group>
          {window.venom.frame !== undefined && (
            <Group label="My voice">
              <Row icon="mic" title="Talk to me" note="Press Ctrl + Shift + Space, anywhere on this computer" tile="tile-green" />
              <VoicePitch />
            </Group>
          )}
          <Group label="Ask me before">
            {effects.map(({ effect, label, icon }) => {
              const asks = !skipped.includes(effect);
              return (
                <Row key={effect} icon={icon} title={label} note={asks ? "VENOM asks first" : "VENOM goes ahead"}>
                  <Switch
                    on={asks}
                    label={`Ask me before ${label.toLowerCase()}`}
                    disabled={asks || saving}
                    hint={asks ? 'To stop asking, tell VENOM in the chat, like "don\'t ask me before posting"' : "Ask me again"}
                    onFlip={() => onAskAgain(effect)}
                  />
                </Row>
              );
            })}
            <Row icon="lock" title="Paying and passwords" note="Always asks. This can't be turned off." tile="glossy-amber">
              <Switch on label="Paying and passwords always ask" disabled hint="Always asks" onFlip={() => undefined} />
            </Row>
          </Group>
          <Group label="My own rules">
            <OwnRules rules={rules} saving={rulesBusy} onAdd={onAddRule} onRemove={onRemoveRule} />
          </Group>
          {failure !== null && (
            <p role="alert" className={field.error}>
              <Icon name="cross" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{failure}</span>
            </p>
          )}
          {developer && (
            <Group label="Developer drills">
              <div className="flex flex-col gap-2 py-3">
                {drillsOffered.map((drill) => (
                  <button key={drill.kind} type="button" disabled={busy} onClick={() => void run(() => onDrill(drill.kind))} className={`${button.compact} w-full`}>
                    <Icon name="play" className="h-3.5 w-3.5" />
                    {drill.label}
                  </button>
                ))}
              </div>
            </Group>
          )}
          {leaving ? (
            <div role="alertdialog" aria-label="Sign out" className="glass flex flex-col gap-3 rounded-[18px] p-4 shadow-[0_0_0_1px_rgba(255,90,90,0.35)]">
              <p className={text.support}>Sign this computer out of VENOM? To use it again you will need your email, your secret word and an emailed code.</p>
              <div className="flex gap-2">
                <button type="button" autoFocus onClick={() => setLeaving(false)} className={`${button.gateCancel} flex-1`}>
                  Cancel
                </button>
                <button type="button" disabled={busy} onClick={() => void run(onSignOut)} className="glossy-red inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-bold transition-[filter] duration-200 ease-ui hover:brightness-110 disabled:opacity-60">
                  <Icon name="back" className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setLeaving(true)} className={`${button.destructive} h-11 w-full`}>
              <Icon name="back" className="h-4 w-4" />
              Sign out of this device
            </button>
          )}
        </div>
      )}
    </div>
  );
}
