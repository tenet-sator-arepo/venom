export const button = {
  primary:
    "glossy inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-bold transition-[transform,filter] duration-200 ease-ui hover:brightness-110 active:scale-[0.97] disabled:opacity-45 disabled:hover:brightness-100",
  secondary:
    "glass inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold text-ink transition-[transform,border-color,color] duration-200 ease-ui hover:border-green-400/50 hover:text-green-300 active:scale-[0.97] disabled:opacity-45",
  ghost:
    "inline-flex items-center gap-2 rounded-full px-3 py-2 text-[14px] font-medium text-ink-muted transition-colors duration-200 ease-ui hover:bg-white/[0.05] hover:text-ink disabled:opacity-45",
  destructive:
    "glass inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold text-red-400 transition-[transform,border-color] duration-200 ease-ui hover:border-red-400/50 active:scale-[0.97] disabled:opacity-45",
  gateApprove:
    "glossy inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-bold transition-[transform,filter] duration-200 ease-ui hover:brightness-110 active:scale-[0.97] disabled:opacity-45",
  compact:
    "glass inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold text-ink transition-[transform,border-color,color] duration-200 ease-ui hover:border-green-400/50 hover:text-green-300 active:scale-[0.97] disabled:opacity-45",
  halt:
    "glossy-red inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[14.5px] font-bold transition-[filter,transform] sm:h-12 sm:min-w-12 duration-200 ease-ui hover:brightness-110 active:scale-[0.97] disabled:opacity-80",
  mini:
    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold text-ink-muted transition-colors duration-200 ease-ui hover:bg-white/[0.05] hover:text-ink disabled:opacity-45 disabled:hover:bg-transparent",
  gateCancel:
    "glass inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-semibold text-ink transition-[transform,border-color] duration-200 ease-ui hover:border-line-strong active:scale-[0.97]",
  icon:
    "glass relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition-[transform,border-color,color] duration-200 ease-ui hover:border-green-400/50 hover:text-green-300 active:scale-95",
} as const;

export const surface = {
  card: "glass rounded-[18px]",
  cardActive: "glass-glow rounded-[18px]",
  bubble: "glass rounded-[18px]",
  panel: "panel rounded-panel",
  overlay: "glass-strong rounded-overlay",
  venom: "glass rounded-[18px]",
} as const;

export const field = {
  input:
    "well w-full resize-none rounded-2xl outline-none px-4 py-3 text-[15px] text-ink placeholder:text-ink-muted transition-[border-color,box-shadow] duration-200 ease-ui field-sizing-content focus:border-green-400/70 focus:shadow-glow",
  text:
    "well w-full rounded-2xl outline-none px-4 py-2.5 text-[15px] text-ink placeholder:text-ink-muted transition-[border-color,box-shadow] duration-200 ease-ui focus:border-green-400/70 focus:shadow-glow aria-invalid:border-red-400",
  code:
    "well tabular w-full rounded-2xl outline-none px-4 py-3 text-center text-xl tracking-[0.5em] text-ink placeholder:text-ink-faint transition-[border-color,box-shadow] duration-200 ease-ui focus:border-green-400/70 focus:shadow-glow aria-invalid:border-red-400",
  label: "text-[14px] font-semibold text-ink",
  hint: "text-[13.5px] text-ink-muted",
  error: "flex items-start gap-1.5 text-[13.5px] text-red-400",
} as const;

export const mark = {
  dot: "inline-block h-2 w-2 shrink-0 rounded-full",
  logo: "grid shrink-0 place-items-center rounded-full bg-green-500 font-bold text-on-accent ring-2 ring-mint-200 shadow-mark",
  tag: "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] bg-green-400/[0.12] px-2.5 py-1 font-mono text-[10.5px] font-bold tracking-[0.12em] uppercase text-green-300 shadow-[0_0_0_1px_rgba(77,255,138,0.45)]",
  divider: "h-px w-full bg-linear-to-r from-transparent via-line-strong to-transparent",
  badge: "inline-grid min-w-4 shrink-0 place-items-center rounded-full px-1 text-[10.5px] leading-4 font-semibold tabular-nums",
  track: "h-2 w-full overflow-hidden rounded-full bg-white/[0.06] shadow-[inset_0_2px_4px_rgba(0,0,0,0.5)] light:shadow-[inset_0_2px_3px_rgba(20,60,35,0.15)]",
  caution: "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[9px] bg-status-wait/[0.12] px-2.5 py-1 font-mono text-[10.5px] font-bold tracking-[0.12em] uppercase text-status-wait shadow-[0_0_0_1px_rgba(255,201,60,0.5)]",
  reason: "inline-block max-w-full rounded-[9px] bg-status-wait/[0.12] px-2.5 py-1 text-[12.5px] font-semibold text-status-wait shadow-[0_0_0_1px_rgba(255,201,60,0.5)]",
} as const;

export const text = {
  display: "text-[32px] leading-[1.15] font-bold tracking-[-0.01em]",
  title: "text-[24px] leading-[1.25] font-bold",
  section: "text-[18px] leading-[1.3] font-bold",
  support: "text-[14px] leading-normal text-ink-muted",
  detail: "text-[12.5px] leading-[1.45] font-medium",
  eyebrow: "hud text-green-300",
} as const;
