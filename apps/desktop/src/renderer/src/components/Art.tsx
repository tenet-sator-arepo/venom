import { useId } from "react";
import { useTheme } from "../use-theme.ts";
import { Gem } from "./Emblem.tsx";

function strands(width: number, height: number, count: number, seed: number, color: string, strength: number, thickness: number) {
  return Array.from({ length: count }, (_, index) => {
    const k = ((index * 37 + seed) % 97) / 97;
    const y0 = height * (0.55 + 0.45 * k);
    const y1 = height * (0.2 + 0.6 * (((index * 53 + seed) % 89) / 89));
    const y2 = height * (0.1 + 0.8 * (((index * 71 + seed) % 83) / 83));
    const y3 = height * (0.4 + 0.4 * k);
    const y4 = height * (0.15 + 0.5 * (((index * 29) % 31) / 31));
    const y5 = height * (0.3 + 0.6 * k);
    const d = `M-20 ${y0} C ${width * 0.25} ${y1}, ${width * 0.45} ${y2}, ${width * 0.62} ${y3} S ${width * 0.95} ${y4}, ${width + 30} ${y5}`;
    return <path key={index} d={d} stroke={color} strokeOpacity={strength * (0.35 + 0.65 * (((index * 13) % 7) / 7))} strokeWidth={thickness * (0.4 + ((index * 17) % 5) / 4)} fill="none" />;
  });
}

export function SideSmoke({ className = "" }: { readonly className?: string }) {
  const id = useId().replace(/:/g, "");
  const dark = useTheme().theme === "dark";
  return (
    <svg viewBox="0 0 296 440" preserveAspectRatio="none" className={`pointer-events-none ${className}`} aria-hidden="true">
      <defs>
        <filter id={`${id}a`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <filter id={`${id}b`}>
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        <filter id={`${id}c`}>
          <feGaussianBlur stdDeviation="0.6" />
        </filter>
        <radialGradient id={`${id}f`} cx="50%" cy="85%" r="70%">
          <stop offset="0" stopColor="#22e55f" stopOpacity="0.55" />
          <stop offset="1" stopColor="#22e55f" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}v`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={dark ? "#0a2a15" : "#bff5d1"} stopOpacity="0" />
          <stop offset="0.45" stopColor={dark ? "#16803a" : "#5fe38b"} stopOpacity="0.9" />
          <stop offset="1" stopColor={dark ? "#2df06a" : "#18c24e"} />
        </linearGradient>
      </defs>
      <rect x="0" y="180" width="296" height="260" fill={`url(#${id}f)`} />
      <path d="M40 60 C 80 120, 118 230, 148 310 C 178 230, 216 120, 256 60" stroke={`url(#${id}v)`} strokeWidth="54" fill="none" strokeLinecap="round" filter={`url(#${id}a)`} opacity={dark ? 0.8 : 0.7} className="animate-breathe" style={{ transformOrigin: "148px 200px" }} />
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <path
          key={index}
          d={`M${30 + index * 6} ${56 + index * 4} C ${76 + index * 3} ${120 + index * 4}, ${116 + index * 2} ${232 - index * 2}, 148 ${312 - index * 5} C ${180 - index * 2} ${232 - index * 2}, ${220 - index * 3} ${120 + index * 4}, ${266 - index * 6} ${56 + index * 4}`}
          stroke={dark ? (index % 2 ? "#9dffbd" : "#2df06a") : index % 2 ? "#0f9f3d" : "#22d75e"}
          strokeOpacity={(dark ? 0.75 : 0.7) - index * 0.08}
          strokeWidth={3.2 - index * 0.4}
          fill="none"
          strokeLinecap="round"
          filter={`url(#${id}${index < 3 ? "b" : "c"})`}
        />
      ))}
      <g filter={`url(#${id}b)`}>{strands(296, 440, 8, 3, dark ? "#2df06a" : "#16c24e", dark ? 0.75 : 0.6, 3.2)}</g>
      <g filter={`url(#${id}c)`}>{strands(296, 440, 6, 11, dark ? "#9dffbd" : "#0f9f3d", dark ? 0.7 : 0.55, 1.1)}</g>
      <path d="M-10 420 C 60 360, 120 430, 180 380 S 260 330, 310 360 L310 440 L-10 440Z" fill="#22e55f" opacity={dark ? 0.28 : 0.35} filter={`url(#${id}a)`} />
    </svg>
  );
}

export function VenomArt({ working, className = "" }: { readonly working: boolean; readonly className?: string }) {
  const id = useId().replace(/:/g, "");
  const dark = useTheme().theme === "dark";
  const sparks = Array.from({ length: 34 }, (_, index) => ({ x: (index * 53 + 7) % 330, y: (index * 97 + 11) % 268, r: (index % 3) * 0.8 + 0.7, o: 0.3 + (index % 4) * 0.17 }));
  return (
    <svg viewBox="0 0 334 274" preserveAspectRatio="xMidYMid slice" className={`block h-full w-full ${className}`} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}bg`} cx="40%" cy="42%" r="80%">
          <stop offset="0" stopColor={dark ? "#0e4a24" : "#e9fff0"} />
          <stop offset="0.5" stopColor={dark ? "#051d0e" : "#c4f4d4"} />
          <stop offset="1" stopColor={dark ? "#010603" : "#9fe8b8"} />
        </radialGradient>
        <filter id={`${id}a`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <filter id={`${id}b`}>
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
        <filter id={`${id}c`}>
          <feGaussianBlur stdDeviation="0.5" />
        </filter>
      </defs>
      <rect width="334" height="274" fill={`url(#${id}bg)`} />
      <ellipse cx="128" cy="120" rx="120" ry="90" fill="#22e55f" opacity={dark ? 0.28 : 0.35} filter={`url(#${id}a)`} className="animate-breathe" style={{ transformOrigin: "128px 120px" }} />
      <g filter={`url(#${id}b)`}>{strands(334, 274, 16, 5, "#22e55f", dark ? 0.8 : 0.7, 3)}</g>
      <g filter={`url(#${id}c)`}>{strands(334, 274, 12, 19, dark ? "#b6ffcc" : "#0b8a35", dark ? 0.75 : 0.6, 1)}</g>
      {[0, 1, 2].map((ring) => (
        <ellipse key={ring} cx="128" cy="112" rx={92 + ring * 26} ry={24 + ring * 9} fill="none" stroke={dark ? "#7dffa8" : "#16b84a"} strokeOpacity={0.55 - ring * 0.14} strokeWidth={1.6 - ring * 0.3} transform={`rotate(${-18 + ring * 7} 128 112)`} />
      ))}
      <g transform="translate(26 10)">
        <Gem size={176} body={dark ? "bright" : "deep"} halo={dark ? 0.7 : 0.5} blur={12} edge={2.4} />
      </g>
      <path d="M36 126 C 90 150, 170 150, 222 104" stroke="#22e55f" strokeWidth="8" fill="none" strokeLinecap="round" filter={`url(#${id}b)`} opacity="0.6" />
      <path d="M36 126 C 90 150, 170 150, 222 104" stroke={dark ? "#c8ffd9" : "#22e55f"} strokeWidth="2.4" fill="none" strokeLinecap="round" filter={`url(#${id}c)`} opacity="0.9" />
      {sparks.map((spark) => (
        <circle key={`${spark.x}-${spark.y}`} cx={spark.x} cy={spark.y} r={spark.r} fill={dark ? "#9dffbd" : "#0fa743"} opacity={spark.o} />
      ))}
      <text x="314" y="214" textAnchor="end" fontFamily="var(--font-sans)" fontWeight="800" fontSize="33" fill={dark ? "#3cf47a" : "#0a1a10"} style={{ filter: dark ? "drop-shadow(0 0 10px rgba(34,229,95,0.8))" : "none" }}>
        VENOM
      </text>
      <text x="314" y="236" textAnchor="end" fontFamily="var(--font-sans)" fontWeight="500" fontSize="16.5" fill={dark ? "#eef7f1" : "#1b2c22"}>
        {working ? "Working on it, buddy" : "Your AI Companion"}
      </text>
      <path d="M172 252 H252 L258 244 L264 260 L270 236 L276 254 H310" fill="none" stroke="#22e55f" strokeWidth="2" strokeLinejoin="round" strokeDasharray={working ? "60 120" : undefined} className={working ? "animate-[pulse-line_1.4s_linear_infinite]" : ""} style={{ filter: "drop-shadow(0 0 5px #22e55f)" }} />
    </svg>
  );
}

export function Swoosh({ className = "" }: { readonly className?: string }) {
  const id = useId().replace(/:/g, "");
  const dark = useTheme().theme === "dark";
  return (
    <svg viewBox="0 0 640 92" preserveAspectRatio="none" className={`pointer-events-none ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="1">
          <stop offset="0" stopColor="#22e55f" stopOpacity="0" />
          <stop offset="0.6" stopColor="#22e55f" stopOpacity="0.7" />
          <stop offset="1" stopColor="#7dffa8" />
        </linearGradient>
        <filter id={`${id}b`}>
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <path d="M120 92 C 340 86, 520 64, 650 0 L650 30 C 520 82, 340 94, 120 96Z" fill={`url(#${id})`} opacity={dark ? 0.85 : 0.7} />
      <path d="M60 90 C 300 84, 500 64, 650 6" fill="none" stroke={`url(#${id})`} strokeWidth="6" filter={`url(#${id}b)`} />
      <path d="M60 90 C 300 84, 500 64, 650 6" fill="none" stroke={dark ? "#d8ffe5" : "#ffffff"} strokeOpacity="0.8" strokeWidth="1.2" />
      <path d="M200 92 C 400 86, 560 60, 650 20" fill="none" stroke="#7dffa8" strokeOpacity="0.5" strokeWidth="1" />
    </svg>
  );
}
