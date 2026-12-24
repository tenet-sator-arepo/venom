import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";

export interface ForgeProps {
  readonly number: string;
  readonly lead: string;
  readonly glow: string;
  readonly icon: IconName;
  readonly aside?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Forge({ number, lead, glow, icon, aside, className = "", children }: ForgeProps) {
  const name = [lead, glow].filter((word) => word !== "").join(" ");
  return (
    <section aria-label={`${number} ${name}`} className={`forge ${className}`}>
      <div className="forge-cut">
        <header className="forge-head">
          <span className="forge-disc h-12 w-12" aria-hidden="true">
            <Icon name={icon} className="h-[22px] w-[22px]" />
          </span>
          <span className="forge-rule h-8" aria-hidden="true" />
          <h3 className="forge-title">
            {number} <i>•</i> {lead} <em>{glow}</em>
          </h3>
          {aside}
        </header>
        {children}
      </div>
    </section>
  );
}

export function ForgeField({ icon, action, label, busy = false, disabled, onAction, children }: { readonly icon: IconName; readonly action: IconName; readonly label: string; readonly busy?: boolean; readonly disabled: boolean; readonly onAction: () => void; readonly children: ReactNode }) {
  return (
    <div className="forge-field">
      <span className="forge-tile" aria-hidden="true">
        <Icon name={icon} className="h-[22px] w-[22px]" />
      </span>
      <span className="forge-rule self-stretch" aria-hidden="true" />
      {children}
      <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onAction} className={`forge-disc forge-go h-11 w-11 ${busy ? "forge-busy" : ""}`}>
        <Icon name={action} className="h-[19px] w-[19px]" />
      </button>
    </div>
  );
}
