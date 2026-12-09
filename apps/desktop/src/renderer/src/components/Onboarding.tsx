import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { StepResult, VenomBridge } from "../../../shared/bridge.ts";
import { button, field, text } from "../ui.ts";
import { VenomArt } from "./Art.tsx";
import { Backdrop } from "./Backdrop.tsx";
import { Emblem } from "./Emblem.tsx";
import { Icon, type IconName } from "./Icon.tsx";

type Step = "welcome" | "signup-details" | "signup-code" | "signup-secret" | "attach-details" | "attach-code";

const progress: Record<Exclude<Step, "welcome">, { readonly at: number; readonly of: number }> = {
  "signup-details": { at: 1, of: 3 },
  "signup-code": { at: 2, of: 3 },
  "signup-secret": { at: 3, of: 3 },
  "attach-details": { at: 1, of: 2 },
  "attach-code": { at: 2, of: 2 },
};

const entry =
  "well h-[52px] w-full rounded-2xl pr-4 pl-12 text-[16px] text-ink outline-none placeholder:text-ink-muted transition-[border-color,box-shadow] duration-200 ease-ui focus:border-green-400/70 focus:shadow-glow aria-invalid:border-red-400";

const codeEntry =
  "well tabular h-[60px] w-full rounded-2xl px-4 text-center font-mono text-[24px] tracking-[0.55em] text-ink outline-none placeholder:text-ink-faint transition-[border-color,box-shadow] duration-200 ease-ui focus:border-green-400/70 focus:shadow-glow aria-invalid:border-red-400";

const big = "h-[54px] w-full text-[16.5px]";

interface FieldProps {
  readonly label: string;
  readonly icon?: IconName;
  readonly hint?: string;
  readonly children: (id: string, describedBy: string | undefined) => ReactNode;
}

function Field({ label, icon, hint, children }: FieldProps) {
  const id = useId();
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="hud text-ink-muted">
        {label}
      </label>
      <div className="relative">
        {icon !== undefined && <Icon name={icon} className="pointer-events-none absolute top-1/2 left-[18px] h-[18px] w-[18px] -translate-y-1/2 text-ink" />}
        {children(id, hintId)}
      </div>
      {hint !== undefined && (
        <p id={hintId} className={field.hint}>
          {hint}
        </p>
      )}
    </div>
  );
}

function Steps({ at, of }: { readonly at: number; readonly of: number }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15px] font-medium text-ink-muted">
        Step {at} of {of}
      </p>
      <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={of} aria-valuenow={at} aria-label={`Step ${at} of ${of}`}>
        {Array.from({ length: of }, (_, index) => (
          <span
            key={index}
            className={`h-[5px] flex-1 rounded-full transition-colors duration-300 ease-ui ${
              index < at ? "bg-green-400 shadow-[0_0_10px_rgba(34,229,95,0.8)] light:bg-green-500 light:shadow-[0_0_8px_rgba(34,229,95,0.6)]" : "bg-white/[0.08] light:bg-[#0b140f]/[0.08]"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

interface StepFrameProps {
  readonly step: Exclude<Step, "welcome">;
  readonly title: string;
  readonly intro: ReactNode;
  readonly error: string | null;
  readonly busy: boolean;
  readonly action: string;
  readonly actionIcon: IconName;
  readonly onSubmit: () => void;
  readonly onBack: () => void;
  readonly children: ReactNode;
}

function StepFrame({ step, title, intro, error, busy, action, actionIcon, onSubmit, onBack, children }: StepFrameProps) {
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) {
      onSubmit();
    }
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-[460px] flex-1 flex-col gap-6 px-5 pt-4 pb-6 sm:flex-none sm:panel sm:rounded-panel sm:p-8" noValidate>
      <button type="button" onClick={onBack} className="group -ml-0.5 flex items-center gap-3 self-start rounded-full">
        <span className={`${button.icon} h-11 w-11 group-hover:border-green-400/50 group-hover:text-green-300`}>
          <Icon name="back" className="h-[18px] w-[18px]" />
        </span>
        <span className="hud text-ink-muted transition-colors group-hover:text-ink">Back</span>
      </button>
      <div className="flex flex-col gap-4">
        <Emblem size={66} />
        <h1 className="text-[29px] leading-[1.15] font-bold text-ink">{title}</h1>
        <Steps {...progress[step]} />
        <p className={`${text.support} text-[15px]`}>{intro}</p>
      </div>
      <div className="flex flex-col gap-5">{children}</div>
      {error !== null && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red-400/[0.08] px-4 py-3 text-[14px] text-red-400 shadow-[0_0_0_1px_rgba(255,90,90,0.4)]">
          <Icon name="cross" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      <button type="submit" disabled={busy} className={`${button.primary} ${big} mt-auto sm:mt-2`}>
        <Icon name={busy ? "hourglass" : actionIcon} className={`h-[18px] w-[18px] ${busy ? "animate-pulse" : ""}`} />
        <span>{busy ? "Working" : action}</span>
      </button>
    </form>
  );
}

export function Onboarding({ bridge, notice }: { readonly bridge: VenomBridge; readonly notice: string | null }) {
  const [step, setStep] = useState<Step>("welcome");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [secretWord, setSecretWord] = useState("");
  const [repeated, setRepeated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function go(next: Step) {
    setError(null);
    setCode("");
    setSecretWord("");
    setRepeated("");
    setStep(next);
  }

  function restart() {
    void bridge.cancelOnboarding();
    go("welcome");
  }

  async function run(work: () => Promise<StepResult>, next: Step | null) {
    setBusy(true);
    setError(null);
    const result = await work().catch((): StepResult => ({
      ok: false,
      code: "internal",
      reason: "Something went wrong on this device. Please try again.",
    }));
    setBusy(false);
    if (!result.ok) {
      if (result.code === "challenge_expired") {
        void bridge.cancelOnboarding();
        go(step.startsWith("signup") ? "signup-details" : "attach-details");
      }
      setError(result.reason);
      return;
    }
    if (next !== null) {
      go(next);
    }
  }

  const invalid = error !== null;

  if (step === "welcome") {
    return (
      <Stage>
        <div className="my-auto flex w-full max-w-[460px] flex-col items-center gap-6 px-5 py-8 text-center sm:panel sm:rounded-panel sm:p-8">
          <div className="panel aspect-[334/274] w-full overflow-hidden rounded-panel">
            <VenomArt working={false} />
          </div>
          <h1 className="sr-only">VENOM</h1>
          <p className="max-w-[360px] text-[16px] leading-[1.55] text-ink-muted">
            One assistant, every device. Create your VENOM on this device, or add this device to the VENOM you already have.
          </p>
          {notice !== null && (
            <p role="status" className="flex w-full items-start gap-2.5 px-4 py-3 text-left text-[14px] glass rounded-2xl text-ink">
              <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0 text-status-wait" />
              <span>{notice}</span>
            </p>
          )}
          <div className="flex w-full flex-col gap-3.5">
            <button type="button" className={`${button.primary} ${big}`} onClick={() => go("signup-details")}>
              <Icon name="plus" className="h-[18px] w-[18px]" />
              <span>Create my VENOM</span>
            </button>
            <button type="button" className={`${button.secondary} ${big}`} onClick={() => go("attach-details")}>
              <Icon name="copy" className="h-[18px] w-[18px]" />
              <span>Attach this device</span>
            </button>
          </div>
        </div>
      </Stage>
    );
  }

  if (step === "signup-details") {
    return (
      <Stage>
        <StepFrame
          step={step}
          title="Create your VENOM"
          intro="VENOM will email you a 6-number code to confirm the address."
          error={error}
          busy={busy}
          action="Send me a code"
          actionIcon="mail"
          onBack={restart}
          onSubmit={() => void run(() => bridge.signup.start(name, email), "signup-code")}
        >
          <Field label="Your name" icon="user">
            {(id) => <input id={id} autoFocus autoComplete="name" placeholder="Your name" value={name} aria-invalid={invalid} onChange={(event) => setName(event.target.value)} className={entry} />}
          </Field>
          <Field label="Email" icon="mail">
            {(id) => (
              <input id={id} type="email" autoComplete="email" placeholder="you@example.com" value={email} aria-invalid={invalid} onChange={(event) => setEmail(event.target.value)} className={entry} />
            )}
          </Field>
        </StepFrame>
      </Stage>
    );
  }

  if (step === "signup-code" || step === "attach-code") {
    const signup = step === "signup-code";
    return (
      <Stage>
        <StepFrame
          step={step}
          title="Check your email"
          intro={
            <>
              We sent a 6-number code to <span className="font-semibold text-green-300 light:text-green-200">{email.trim()}</span>. It works once and expires in 10 minutes.
            </>
          }
          error={error}
          busy={busy}
          action={signup ? "Confirm email" : "Attach this device"}
          actionIcon="check"
          onBack={restart}
          onSubmit={() =>
            void (signup ? run(() => bridge.signup.verify(code), "signup-secret") : run(() => bridge.attach.confirm(code), null))
          }
        >
          <Field label="Code">
            {(id) => (
              <input
                id={id}
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={code}
                aria-invalid={invalid}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                className={codeEntry}
              />
            )}
          </Field>
        </StepFrame>
      </Stage>
    );
  }

  if (step === "signup-secret") {
    return (
      <Stage>
        <StepFrame
          step={step}
          title="Choose your secret word"
          intro="You will use it to add your other devices. It never leaves this device: VENOM only receives a proof that you know it."
          error={error}
          busy={busy}
          action="Create my VENOM"
          actionIcon="sparkle"
          onBack={restart}
          onSubmit={() => void run(() => bridge.signup.secretWord(secretWord, repeated), null)}
        >
          <Field label="Secret word or phrase" icon="lock" hint="At least 8 characters. A short phrase you can say out loud works well.">
            {(id, describedBy) => (
              <input
                id={id}
                type="password"
                autoFocus
                autoComplete="new-password"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                value={secretWord}
                onChange={(event) => setSecretWord(event.target.value)}
                className={entry}
              />
            )}
          </Field>
          <Field label="Type it again" icon="lock">
            {(id) => (
              <input
                id={id}
                type="password"
                autoComplete="new-password"
                aria-invalid={invalid}
                value={repeated}
                onChange={(event) => setRepeated(event.target.value)}
                className={entry}
              />
            )}
          </Field>
        </StepFrame>
      </Stage>
    );
  }

  return (
    <Stage>
      <StepFrame
        step={step}
        title="Attach this device"
        intro="Use the email and secret word of your VENOM. Then confirm with the code VENOM emails you."
        error={error}
        busy={busy}
        action="Continue"
        actionIcon="send"
        onBack={restart}
        onSubmit={() => void run(() => bridge.attach.start(email, secretWord), "attach-code")}
      >
        <Field label="Email" icon="mail">
          {(id) => (
            <input id={id} type="email" autoFocus autoComplete="email" placeholder="you@example.com" value={email} aria-invalid={invalid} onChange={(event) => setEmail(event.target.value)} className={entry} />
          )}
        </Field>
        <Field label="Secret word" icon="lock">
          {(id) => (
            <input
              id={id}
              type="password"
              autoComplete="current-password"
              aria-invalid={invalid}
              value={secretWord}
              onChange={(event) => setSecretWord(event.target.value)}
              className={entry}
            />
          )}
        </Field>
      </StepFrame>
    </Stage>
  );
}

function Stage({ children }: { readonly children: ReactNode }) {
  return (
    <main className="relative flex h-full flex-col items-center overflow-y-auto sm:justify-center sm:px-4 sm:py-10">
      <Backdrop />
      {children}
    </main>
  );
}
