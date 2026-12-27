import { useState } from "react";
import type { SetupGet } from "@venom/contracts";
import type { BuildAsk, BuildChoice } from "../../../shared/build-view.ts";
import { button } from "../ui.ts";
import { Icon } from "./Icon.tsx";
import { Switch } from "./Switch.tsx";
import "../setup.css";

export interface JobSetupProps {
  readonly title: string;
  readonly ask: BuildAsk;
  readonly onChoose: (choice: BuildChoice) => Promise<string | null>;
  readonly onStop: () => void;
}

const placeWords: Record<SetupGet["place"], string> = { project: "Goes to the project folder only", computer: "Goes on this computer, as a new program" };

export function JobSetup({ title, ask, onChoose, onStop }: JobSetupProps) {
  const setup = ask.kind === "setup" ? ask : null;
  const [way, setWay] = useState(setup?.ways[0]?.name ?? null);
  const [gets, setGets] = useState<ReadonlySet<string>>(() => new Set(setup?.gets.filter((get) => get.place === "project").map((get) => get.name)));
  const [front, setFront] = useState(true);
  const [sending, setSending] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  const send = async (choice: BuildChoice) => {
    setSending(true);
    setTrouble(await onChoose(choice));
    setSending(false);
  };
  const flip = (name: string) => setGets((now) => (now.has(name) ? new Set([...now].filter((one) => one !== name)) : new Set([...now, name])));
  const heading = ask.kind === "get" ? `May I install ${ask.get.name}, buddy?` : "How should I make it, buddy?";

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 backdrop-blur-[3px]">
      <section role="dialog" aria-modal="true" aria-label={heading} className="setup glass-strong animate-rise rounded-overlay">
        <header>
          <div>
            <h2>{heading}</h2>
            <p>{title}</p>
          </div>
        </header>
        <div className="setup-body">
          {ask.kind === "get" && (
            <div>
              <p>{ask.get.why}</p>
              <small>{placeWords[ask.get.place]}</small>
            </div>
          )}
          {setup !== null && setup.have.length > 0 && (
            <section>
              <h3>Already on this computer</h3>
              <ul className="setup-have">
                {setup.have.map((name) => (
                  <li key={name}>
                    <Icon name="check" />
                    {name}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {setup !== null && (
            <section>
              <h3>Pick what I work with</h3>
              <div className="setup-ways" role="radiogroup" aria-label="Pick what I work with">
                {setup.ways.map((one) => (
                  <button key={one.name} type="button" role="radio" aria-checked={one.name === way} className="setup-way" onClick={() => setWay(one.name)}>
                    <b>{one.name}</b>
                    <small>{one.why}</small>
                    <span className={one.missing === null ? "" : "setup-missing"}>{one.missing === null ? "You have everything" : `Downloads ${one.missing}`}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {setup !== null && setup.gets.length > 0 && (
            <section>
              <h3>May I download these?</h3>
              <ul className="setup-gets">
                {setup.gets.map(({ name, why, place }) => (
                  <li key={name}>
                    <div>
                      <b>{name}</b>
                      <small>{why}</small>
                      <small>{placeWords[place]}</small>
                    </div>
                    <Switch label={`Download ${name}`} hint={`Download ${name}`} on={gets.has(name)} disabled={sending} onFlip={() => flip(name)} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {setup !== null && (
            <ul className="setup-gets">
              <li>
                <div>
                  <b>Work in front of me</b>
                  <small>The real programs open and you watch the work happen. Off, I work quietly.</small>
                </div>
                <Switch label="Work in front of me" hint="Work in front of me" on={front} disabled={sending} onFlip={() => setFront(!front)} />
              </li>
            </ul>
          )}
        </div>
        <footer>
          <small role="status">{trouble ?? (setup === null ? "With no, I work without it." : "Whatever stays off, I work without it.")}</small>
          {ask.kind === "get" ? (
            <>
              <button type="button" className={button.secondary} disabled={sending} onClick={() => void send({ way: null, gets: [], front: true })}>
                No, work without it
              </button>
              <button type="button" className={button.primary} disabled={sending} onClick={() => void send({ way: null, gets: [ask.get.name], front: true })}>
                Yes, install it
              </button>
            </>
          ) : (
            <>
              <button type="button" className={button.secondary} disabled={sending} onClick={onStop}>
                Not now
              </button>
              <button type="button" className={button.primary} disabled={sending} onClick={() => void send({ way, gets: [...gets], front })}>
                Make it this way
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
