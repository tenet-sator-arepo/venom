import { useId } from "react";

const vShape = "M14 18 L58 18 L100 120 L142 18 L186 18 L112 190 L88 190 Z";

export interface GemProps {
  readonly size: number;
  readonly body?: "bright" | "deep";
  readonly halo?: number;
  readonly blur?: number;
  readonly edge?: number;
  readonly className?: string;
}

export function Gem({ size, body = "bright", halo = 0.55, blur = 9, edge = 2.2, className = "" }: GemProps) {
  const id = useId().replace(/:/g, "");
  const deep = body === "deep";
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={`shrink-0 overflow-visible ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={deep ? "#2c6b43" : "#c8ffd9"} />
          <stop offset="0.35" stopColor={deep ? "#0f3a1f" : "#4dff8a"} />
          <stop offset="1" stopColor={deep ? "#03130a" : "#0c9c3c"} />
        </linearGradient>
        <linearGradient id={`${id}r`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={deep ? "#164d2a" : "#2ef06a"} />
          <stop offset="0.6" stopColor={deep ? "#062010" : "#0b8a35"} />
          <stop offset="1" stopColor={deep ? "#010804" : "#04501d"} />
        </linearGradient>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eaffef" />
          <stop offset="1" stopColor="#22e55f" stopOpacity="0.2" />
        </linearGradient>
        <filter id={`${id}b`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation={blur} />
        </filter>
      </defs>
      {halo > 0 && <path d={vShape} fill="#22e55f" opacity={halo} filter={`url(#${id}b)`} />}
      <path d="M14 18 L58 18 L100 120 L100 190 L88 190 Z" fill={`url(#${id}l)`} />
      <path d="M186 18 L142 18 L100 120 L100 190 L112 190 Z" fill={`url(#${id}r)`} />
      <path d="M14 18 L58 18 L51 30 L27 30 Z" fill="#fff" opacity={deep ? 0.18 : 0.55} />
      <path d="M27 30 L51 30 L100 148 L100 172 Z" fill="#fff" opacity={deep ? 0.06 : 0.16} />
      <path d="M142 18 L186 18 L174 30 L149 30 Z" fill="#fff" opacity={deep ? 0.12 : 0.3} />
      <path d={vShape} fill="none" stroke={`url(#${id}e)`} strokeWidth={edge} strokeLinejoin="round" opacity="0.95" />
      <path d="M58 18 L100 120 L142 18" fill="none" stroke={deep ? "#5dff95" : "#ffffff"} strokeWidth="1.4" opacity="0.75" />
    </svg>
  );
}

export interface EmblemProps {
  readonly size: number;
  readonly alive?: boolean;
  readonly className?: string;
}

export function Emblem({ size, alive = true, className = "" }: EmblemProps) {
  return (
    <span
      className={`relative inline-grid shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_38%_30%,#1d5a33_0%,#082414_55%,#020a05_100%)] shadow-[0_0_0_2px_#2df06a,0_0_0_4px_rgba(34,229,95,0.18),0_0_18px_0_rgba(34,229,95,0.75),inset_0_2px_4px_rgba(255,255,255,0.18),inset_0_-6px_10px_rgba(0,0,0,0.6)] light:shadow-[0_0_0_2px_#22d75e,0_0_0_5px_rgba(34,229,95,0.18),0_8px_16px_-6px_rgba(10,80,30,0.6),inset_0_2px_4px_rgba(255,255,255,0.2),inset_0_-6px_10px_rgba(0,0,0,0.6)] ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {alive && <span className="absolute inset-0 animate-breathe rounded-full shadow-[0_0_22px_-4px_rgba(34,229,95,0.7)]" />}
      <Gem size={Math.round(size * 0.56)} halo={0.35} blur={5} edge={3} />
    </span>
  );
}
