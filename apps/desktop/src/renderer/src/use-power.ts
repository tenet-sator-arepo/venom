import type { Engine, EngineId, EngineScores, PowerHistory, PowerStatus } from "@venom/contracts";
import { useCallback, useEffect, useState } from "react";
import type { ConnectionState, VenomBridge } from "../../shared/bridge.ts";

export interface PowerState {
  readonly power: PowerStatus | null;
  readonly engines: readonly Engine[];
  readonly choosing: EngineId | null;
  readonly failure: string | null;
  readonly history: PowerHistory | null;
  readonly scores: EngineScores | null;
  readonly adding: boolean;
  choose(engine: EngineId): Promise<void>;
  loadHistory(): Promise<void>;
  loadScores(): Promise<void>;
  add(units: number): Promise<boolean>;
}

export function usePower(bridge: VenomBridge, connection: ConnectionState): PowerState {
  const [power, setPower] = useState<PowerStatus | null>(null);
  const [engines, setEngines] = useState<readonly Engine[]>([]);
  const [choosing, setChoosing] = useState<EngineId | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [history, setHistory] = useState<PowerHistory | null>(null);
  const [scores, setScores] = useState<EngineScores | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let active = true;
    const stop = bridge.onEvent((event) => {
      if (event.type === "power" && active) {
        setPower(event.power);
      }
    });
    if (connection === "online") {
      void Promise.all([bridge.power(), bridge.engines()]).then(([status, list]) => {
        if (!active) {
          return;
        }
        if (status.ok) {
          setPower(status.power);
        }
        if (list.ok) {
          setEngines(list.list.engines);
        }
        setFailure(!status.ok ? status.reason : !list.ok ? list.reason : null);
      });
    }
    return () => {
      active = false;
      stop();
    };
  }, [bridge, connection]);

  const choose = useCallback(
    async (engine: EngineId) => {
      setChoosing(engine);
      const result = await bridge.chooseEngine(engine);
      setChoosing(null);
      if (result.ok) {
        setPower(result.power);
        setFailure(null);
      } else {
        setFailure(result.reason);
      }
    },
    [bridge],
  );

  const loadHistory = useCallback(async () => {
    const result = await bridge.powerHistory();
    if (result.ok) {
      setHistory(result.history);
      setFailure(null);
    } else {
      setFailure(result.reason);
    }
  }, [bridge]);

  const loadScores = useCallback(async () => {
    const result = await bridge.powerScores();
    if (result.ok) {
      setScores(result.scores);
      setFailure(null);
    } else {
      setFailure(result.reason);
    }
  }, [bridge]);

  const add = useCallback(
    async (units: number) => {
      setAdding(true);
      const result = await bridge.addPower(units);
      setAdding(false);
      if (result.ok) {
        setPower(result.power);
        setFailure(null);
      } else {
        setFailure(result.reason);
      }
      return result.ok;
    },
    [bridge],
  );

  return { power, engines, choosing, failure, history, scores, adding, choose, loadHistory, loadScores, add };
}
