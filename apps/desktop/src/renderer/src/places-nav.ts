export type PlaceName = "chat" | "screen" | "devices" | "memory" | "models" | "jobs";

type NavIcon = "home" | "screen" | "devices" | "memory" | "bolt" | "list";

export const placeNames: readonly PlaceName[] = ["chat", "screen", "devices", "memory", "models", "jobs"];

export const placeView: Record<PlaceName, { readonly label: string; readonly icon: NavIcon }> = {
  chat: { label: "Chat", icon: "home" },
  screen: { label: "Screen", icon: "screen" },
  devices: { label: "Devices", icon: "devices" },
  memory: { label: "Memory", icon: "memory" },
  models: { label: "Models", icon: "bolt" },
  jobs: { label: "Jobs", icon: "list" },
};
