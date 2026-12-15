import { useEffect, type CSSProperties } from "react";
import type { BlockerAction, BlockerView, VenomBridge } from "../../../shared/bridge.ts";
import { useBlocker } from "../use-blocker.ts";
import { useTheme } from "../use-theme.ts";
import { blockerLines, blockerWords } from "./blocker-words.ts";
import { Gem } from "./Emblem.tsx";
import { Icon, type IconName } from "./Icon.tsx";

type Shade = readonly [string, string, string];

const venomGreen: Shade = ["#2df06a", "#c8ffd9", "#0b8a35"];
const clearGreen: Shade = ["#5dff95", "#ffffff", "#14b84a"];
const ring = 2 * Math.PI * 118;

const motion = `
@keyframes vb-spin { to { transform: rotate(360deg); } }
@keyframes vb-drift { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(40px,-30px) scale(1.12); } }
@keyframes vb-breathe { 0%,100% { transform: scale(1); opacity: .9; } 50% { transform: scale(1.06); opacity: 1; } }
@keyframes vb-twinkle { 0%,100% { opacity: .15; } 50% { opacity: 1; } }
@keyframes vb-shimmer { to { transform: translateX(220%); } }
@keyframes vb-ripple { from { transform: scale(.55); opacity: .9; } to { transform: scale(2.1); opacity: 0; } }
@keyframes vb-flow { to { stroke-dashoffset: -400; } }
@keyframes vb-sway { 0%,100% { transform: skewX(-6deg) translateX(0); opacity: .55; } 50% { transform: skewX(6deg) translateX(30px); opacity: 1; } }
@keyframes vb-rise { from { opacity: 0; transform: translateY(18px) scale(.98); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
.vb-spin-a { animation: vb-spin 26s linear infinite; transform-origin: 150px 150px; }
.vb-spin-b { animation: vb-spin 14s linear infinite reverse; transform-origin: 150px 150px; }
.vb-spin-c { animation: vb-spin 40s linear infinite; transform-origin: 150px 150px; }
.vb-spin-fast { animation-duration: 2.4s; }
.vb-drift { animation: vb-drift 14s ease-in-out infinite; }
.vb-breathe { animation: vb-breathe 4s ease-in-out infinite; }
.vb-twinkle { animation: vb-twinkle 3.2s ease-in-out infinite; }
.vb-shimmer { animation: vb-shimmer 2.8s ease-in-out infinite; }
.vb-ripple { animation: vb-ripple 4.5s cubic-bezier(.2,.6,.3,1) infinite; }
.vb-flow { animation: vb-flow 9s linear infinite; }
.vb-sway { animation: vb-sway 11s ease-in-out infinite; }
.vb-rise { animation: vb-rise .7s cubic-bezier(.2,.9,.25,1) both; }
`;

const vines = [
  "M-40 120 C 180 160, 260 40, 420 140 S 640 330, 560 470",
  "M-60 560 C 120 480, 260 620, 380 520 S 520 380, 640 420",
  "M1340 80 C 1150 150, 1100 20, 960 130 S 760 300, 860 430",
  "M1360 620 C 1180 540, 1080 700, 950 600 S 780 470, 700 520",
  "M300 -40 C 340 90, 220 160, 330 260",
  "M1000 -40 C 960 80, 1080 160, 980 250",
  "M200 860 C 260 760, 160 700, 300 640",
  "M1100 860 C 1040 760, 1150 700, 1010 650",
];

const sparks = Array.from({ length: 34 }, (_, index) => {
  const angle = (index * 137.5 * Math.PI) / 180;
  const radius = 150 + ((index * 53) % 260);
  return { x: Math.cos(angle) * radius * 1.5, y: Math.sin(angle) * radius * 0.75, size: 1 + (index % 3), delay: (index % 7) * 0.4, glow: index % 4 === 0 };
});

function masked(mask: string): CSSProperties {
  return { maskImage: mask, WebkitMaskImage: mask };
}

function Vines({ light }: { readonly light: boolean }) {
  return (
    <svg viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 h-full w-full" style={masked("radial-gradient(ellipse 62% 48% at 50% 66%, transparent 58%, black 100%)")}>
      <defs>
        <linearGradient id="vb-vine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0b8a35" stopOpacity="0" />
          <stop offset="0.35" stopColor="#14b84a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#5dff95" stopOpacity="0" />
        </linearGradient>
        <filter id="vb-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {vines.map((path, index) => (
        <g key={path} filter="url(#vb-glow)" opacity={light ? 0.75 : 0.9}>
          <path d={path} fill="none" stroke="url(#vb-vine)" strokeWidth={index < 4 ? 2.4 : 1.4} strokeLinecap="round" />
          <path className="vb-flow" d={path} fill="none" stroke="#c8ffd9" strokeWidth={index < 4 ? 1.6 : 1} strokeLinecap="round" strokeDasharray="6 60 2 90" style={{ animationDelay: `${index * -1.3}s` }} />
        </g>
      ))}
    </svg>
  );
}

function Honeycomb({ light }: { readonly light: boolean }) {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" style={masked("radial-gradient(ellipse 48% 52% at 50% 46%, black, transparent 78%)")}>
      <defs>
        <pattern id="vb-hex" width="42" height="72.75" patternUnits="userSpaceOnUse" patternTransform="scale(0.9)">
          <path d="M21 0 L42 12.1 L42 36.4 L21 48.5 L0 36.4 L0 12.1 Z M21 48.5 L21 72.75" fill="none" stroke={light ? "rgba(11,138,53,0.16)" : "rgba(45,240,106,0.12)"} strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#vb-hex)" />
    </svg>
  );
}

function Aurora({ light }: { readonly light: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[55%] overflow-hidden" style={masked("linear-gradient(180deg, black, transparent)")}>
      {[12, 30, 52, 70, 86].map((left, index) => (
        <span
          key={left}
          className="vb-sway absolute top-[-20%] h-[120%] blur-[28px]"
          style={{ left: `${left}%`, width: `${70 + index * 18}px`, background: `linear-gradient(180deg, ${index % 2 === 0 ? "#2df06a" : "#9dffbd"}, transparent 80%)`, opacity: light ? 0.32 : 0.28, animationDelay: `${index * -2.2}s` }}
        />
      ))}
    </div>
  );
}

function Orb({ view, shade, light }: { readonly view: BlockerView; readonly shade: Shade; readonly light: boolean }) {
  const [a, b, c] = shade;
  const settled = view.stage === "clear" || view.stage === "handed";
  const fixing = view.stage === "fixing" || view.stage === "checking";
  const filled = settled ? 1 : fixing ? 0.62 : 0;
  return (
    <div className="relative grid h-[300px] w-[300px] place-items-center">
      {[0, 1.5, 3].map((delay) => (
        <span key={delay} className="vb-ripple absolute inset-[70px] rounded-full" style={{ boxShadow: `0 0 0 1.5px ${a}aa, 0 0 24px ${a}55`, animationDelay: `${delay}s` }} />
      ))}
      <span className="vb-breathe absolute inset-6 rounded-full blur-[42px]" style={{ background: `radial-gradient(circle, ${a}aa, ${b}44 55%, transparent 72%)` }} />
      <svg viewBox="0 0 300 300" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="vb-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={a} />
            <stop offset="0.5" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        </defs>
        <g className="vb-spin-a">
          <circle cx="150" cy="150" r="140" fill="none" stroke={light ? "rgba(11,20,15,0.14)" : "rgba(255,255,255,0.12)"} strokeWidth="1" strokeDasharray="1 7" />
          <circle cx="150" cy="10" r="3.5" fill={a} style={{ filter: `drop-shadow(0 0 6px ${a})` }} />
        </g>
        <g className="vb-spin-b">
          <circle cx="150" cy="150" r="128" fill="none" stroke="url(#vb-ring)" strokeWidth="1.5" strokeDasharray="60 40 8 40 120 60" strokeLinecap="round" opacity="0.85" />
        </g>
        <circle cx="150" cy="150" r="118" fill="none" stroke={light ? "rgba(11,20,15,0.07)" : "rgba(255,255,255,0.06)"} strokeWidth="3" />
        {filled > 0 && (
          <circle cx="150" cy="150" r="118" fill="none" stroke="url(#vb-ring)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${ring * filled} ${ring}`} transform="rotate(-90 150 150)" style={{ filter: `drop-shadow(0 0 8px ${a})`, transition: "stroke-dasharray .8s cubic-bezier(.2,.9,.25,1)" }} />
        )}
        <g className={`vb-spin-c ${fixing ? "vb-spin-fast" : ""}`}>
          <path d="M150 42 A108 108 0 0 1 258 150" fill="none" stroke={a} strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
          <path d="M150 258 A108 108 0 0 1 42 150" fill="none" stroke={c} strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />
        </g>
      </svg>
      <div
        className="relative grid h-[148px] w-[148px] place-items-center overflow-hidden rounded-full"
        style={{
          background: light ? `radial-gradient(circle at 35% 28%, #ffffff, #f3fbf6 45%, ${a}38)` : `radial-gradient(circle at 35% 28%, ${a}55, #07120c 62%, #020504)`,
          boxShadow: `0 0 0 1px ${a}88, 0 0 60px -6px ${a}cc, inset 0 2px 18px ${light ? "#ffffff" : "rgba(255,255,255,0.18)"}, inset 0 -18px 40px ${b}33`,
        }}
      >
        <span className="vb-spin-a absolute -inset-10 opacity-60" style={{ transformOrigin: "50% 50%", background: `conic-gradient(from 0deg, transparent, ${a}55, transparent 30%, ${c}44, transparent 60%, ${b}55, transparent)` }} />
        <span className="absolute top-3 left-7 h-10 w-16 rotate-[-25deg] rounded-full blur-md" style={{ background: "rgba(255,255,255,0.25)" }} />
        <div className="relative">{settled ? <Icon name="check" className="h-16 w-16 text-green-300 drop-shadow-[0_0_14px_rgba(45,240,106,0.9)]" /> : <Gem size={74} />}</div>
      </div>
      {!settled && (
        <span className="absolute top-[34px] right-[46px] grid h-10 w-10 place-items-center rounded-full backdrop-blur-md" style={{ background: light ? "rgba(255,255,255,0.8)" : "rgba(8,14,10,0.7)", boxShadow: `0 0 0 1px ${a}aa, 0 0 22px -4px ${a}`, color: a }}>
          <Icon name={blockerWords[view.kind].icon} className="h-[18px] w-[18px]" />
        </span>
      )}
    </div>
  );
}

function Primary({ text, icon, light, accent, second, onClick }: { readonly text: string; readonly icon: IconName; readonly light: boolean; readonly accent: string; readonly second: string; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      autoFocus
      onClick={onClick}
      className="relative flex h-[54px] items-center gap-3 overflow-hidden rounded-full px-8 text-[16px] font-semibold backdrop-blur-xl transition-transform active:scale-[0.98]"
      style={{
        color: light ? "#03140a" : "#ffffff",
        background: light ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.06)",
        boxShadow: `0 0 0 1px ${accent}cc, 0 0 36px -6px ${accent}, inset 0 1px 0 rgba(255,255,255,${light ? 1 : 0.25}), inset 0 0 22px ${accent}33`,
      }}
    >
      <span className="vb-shimmer absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-20deg]" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)" }} />
      <span className="relative grid h-7 w-7 place-items-center rounded-full" style={{ background: `linear-gradient(135deg, ${accent}, ${second})`, color: "#03100a" }}>
        <Icon name={icon} className="h-3.5 w-3.5" />
      </span>
      <span className="relative">{text}</span>
      <kbd className="relative rounded-md px-2 py-0.5 font-mono text-[11px]" style={{ background: light ? "rgba(4,16,10,0.06)" : "rgba(255,255,255,0.1)", color: light ? "rgba(4,16,10,0.5)" : "rgba(255,255,255,0.5)" }}>
        ↵
      </kbd>
    </button>
  );
}

function Ghost({ text, icon, light, accent, onClick }: { readonly text: string; readonly icon: IconName; readonly light: boolean; readonly accent: string; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[36px] items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold transition-transform active:scale-[0.97]"
      style={{ color: light ? "#0b7a31" : accent, background: light ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.035)", boxShadow: `0 0 0 1px ${accent}55` }}
    >
      <Icon name={icon} className="h-3.5 w-3.5" />
      {text}
    </button>
  );
}

function Quiet({ text, light, onClick }: { readonly text: string; readonly light: boolean; readonly onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="px-2 text-[13.5px] font-medium" style={{ color: light ? "rgba(4,16,10,0.45)" : "rgba(255,255,255,0.42)" }}>
      {text}
    </button>
  );
}

function Moves({ view, light, accent, second, act }: { readonly view: BlockerView; readonly light: boolean; readonly accent: string; readonly second: string; readonly act: (action: BlockerAction) => void }) {
  const words = blockerWords[view.kind];
  const paint = { light, accent };
  const waiting = view.stage === "fixing" || view.stage === "checking";
  if (waiting) {
    return (
      <div className="mt-7 flex items-center gap-2">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="vb-twinkle h-2 w-2 rounded-full" style={{ background: accent, boxShadow: `0 0 12px ${accent}`, animationDelay: `${dot * 0.3}s`, animationDuration: "1.2s" }} />
        ))}
      </div>
    );
  }
  const reload = { text: "Reload", icon: "retry" as IconName, action: "reload" as const };
  const fix = words.fix === null ? null : { text: words.fix, icon: words.fixIcon, action: "fix" as const };
  const main = view.stage === "clear" ? { text: "Resume", icon: "play" as IconName, action: "resume" as const } : view.stage === "ask" ? (fix ?? reload) : reload;
  const side = view.stage === "ask" && fix !== null ? reload : view.stage === "still" ? fix : null;
  return (
    <div className="mt-7 flex flex-col items-center gap-3.5">
      <Primary text={main.text} icon={main.icon} second={second} onClick={() => act(main.action)} {...paint} />
      <div className="flex items-center gap-3">
        {side !== null && <Ghost text={side.text} icon={side.icon} onClick={() => act(side.action)} {...paint} />}
        <Quiet text={view.stage === "clear" ? "Later" : "Not now"} light={light} onClick={() => act("close")} />
      </div>
    </div>
  );
}

function Scene({ view, light, act }: { readonly view: BlockerView; readonly light: boolean; readonly act: (action: BlockerAction) => void }) {
  const shade = view.stage === "clear" ? clearGreen : venomGreen;
  const [a, b, c] = shade;
  const lines = blockerLines(view);
  return (
    <div className="grid h-screen w-screen place-items-center select-none">
      <style>{motion}</style>
      <section role="alertdialog" aria-label={lines.title} className="vb-rise relative isolate w-[500px] overflow-hidden rounded-[34px] p-[1.6px]" style={{ boxShadow: light ? "0 30px 70px -28px rgba(20,90,45,0.55)" : `0 30px 80px -30px rgba(0,0,0,0.95), 0 0 70px -24px ${a}` }}>
        <span className="absolute top-1/2 left-1/2 aspect-square w-[170%] -translate-x-1/2 -translate-y-1/2 animate-sweep" style={{ background: `conic-gradient(from 0deg, transparent 0deg, ${a} 50deg, ${b} 95deg, transparent 150deg, transparent 220deg, ${c} 300deg, transparent 340deg)` }} />
        <div className="relative overflow-hidden rounded-[32.5px]" style={{ background: light ? "linear-gradient(180deg,#f7fdf9,#e9f8ef)" : "linear-gradient(180deg,#07130c,#020604)" }}>
          <span className="vb-drift absolute -top-24 -left-16 h-[320px] w-[320px] rounded-full blur-[80px]" style={{ background: a, opacity: light ? 0.26 : 0.24 }} />
          <span className="vb-drift absolute -right-20 -bottom-24 h-[300px] w-[300px] rounded-full blur-[90px]" style={{ background: c, opacity: light ? 0.2 : 0.22, animationDelay: "-6s" }} />
          <Aurora light={light} />
          <Honeycomb light={light} />
          <Vines light={light} />
          <span className="pointer-events-none absolute bottom-0 left-1/2 h-[2px] w-[80%] -translate-x-1/2" style={{ background: `linear-gradient(90deg, transparent, ${a}, #c8ffd9, ${a}, transparent)`, boxShadow: `0 0 26px 3px ${a}88` }} />
          <div className="absolute top-1/2 left-1/2">
            {sparks.map((spark, index) => (
              <span
                key={index}
                className="vb-twinkle absolute rounded-full"
                style={{ left: spark.x * 0.42, top: spark.y * 0.62, width: spark.size, height: spark.size, opacity: light ? 0.5 : undefined, background: spark.glow ? a : light ? "#0b2a18" : "#ffffff", boxShadow: spark.glow ? `0 0 10px ${a}` : "none", animationDelay: `${spark.delay}s` }}
              />
            ))}
          </div>
          <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
            <button type="button" onClick={() => act("tuck")} aria-label="Minimize" title="Minimize" className="glass grid h-[32px] w-[32px] place-items-center rounded-full text-ink transition-transform active:scale-90">
              <Icon name="dash" className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => act("close")} aria-label="Close" title="Close" className="glossy-red group grid h-[32px] w-[32px] place-items-center rounded-full transition-transform active:scale-90">
              <Icon name="cross" className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90" />
            </button>
          </div>
          <div className="relative flex flex-col items-center px-9 pt-5 pb-9 text-center">
            <div className="-my-7 scale-[0.78]">
              <Orb view={view} shade={shade} light={light} />
            </div>
            <span className="mt-1 flex items-center gap-2 font-mono text-[10.5px] font-semibold tracking-[0.42em] uppercase" style={{ color: light ? "#0b7a31" : a }}>
              <span className="h-px w-7" style={{ background: `linear-gradient(90deg, transparent, ${a})` }} />
              {lines.label}
              <span className="h-px w-7" style={{ background: `linear-gradient(270deg, transparent, ${a})` }} />
            </span>
            <h1 className="mt-3 bg-clip-text text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-transparent" style={{ backgroundImage: light ? "linear-gradient(180deg, #04100a 35%, #0b7a31)" : `linear-gradient(180deg, #ffffff 35%, ${a}dd)` }}>
              {lines.title}
            </h1>
            <p className="mt-2.5 max-w-[400px] text-[15px] leading-relaxed" style={{ color: light ? "#3d5246" : "rgba(255,255,255,0.62)" }}>
              {lines.whisper}
            </p>
            <Moves view={view} light={light} accent={a} second={b} act={act} />
          </div>
        </div>
      </section>
    </div>
  );
}

export function Blocker({ bridge }: { readonly bridge: VenomBridge }) {
  const view = useBlocker(bridge).shown;
  const { theme } = useTheme();

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.overflow = "hidden";
  }, []);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        void bridge.blockerAct("close");
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [bridge]);

  if (view === null) {
    return null;
  }
  return <Scene view={view} light={theme === "light"} act={(action) => void bridge.blockerAct(action)} />;
}
