export function Switch({ on, label, disabled, hint, onFlip }: { readonly on: boolean; readonly label: string; readonly disabled: boolean; readonly hint: string; readonly onFlip: () => void }) {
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
