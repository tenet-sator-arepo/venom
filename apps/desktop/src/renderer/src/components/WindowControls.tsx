import { Icon, type IconName } from "./Icon.tsx";

export interface WindowControl {
  readonly label: string;
  readonly icon: IconName;
  readonly onPress: () => void;
}

export function WindowControls({ controls, large = false }: { readonly controls: readonly WindowControl[]; readonly large?: boolean }) {
  return (
    <div className={`ux-winbar ${large ? "ux-winbar-large" : ""}`} role="group" aria-label="Window">
      {controls.map((control) => (
        <button key={control.label} type="button" aria-label={control.label} onClick={control.onPress} className="ux-winbtn group">
          <span className="ux-winbtn-glow" aria-hidden="true" />
          <Icon name={control.icon} className="relative h-4 w-4 transition-transform duration-300 ease-ui group-hover:scale-110" />
          <span className="ux-winbtn-tip" aria-hidden="true">
            {control.label}
          </span>
        </button>
      ))}
    </div>
  );
}
