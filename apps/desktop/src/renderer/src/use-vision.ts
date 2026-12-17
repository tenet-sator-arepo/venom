import { useEffect, useState } from "react";
import type { VenomBridge, Vision } from "../../shared/bridge.ts";

export function useVision(bridge: VenomBridge, taskId: string | null): Vision | null {
  const [vision, setVision] = useState<Vision | null>(null);
  useEffect(() => bridge.onVision(setVision), [bridge]);
  return vision?.task === taskId ? vision : null;
}
