import type { ReactNode } from "react";
import { LogoMark } from "./components/Header.tsx";
import { Onboarding } from "./components/Onboarding.tsx";
import { TitleBar } from "./components/TitleBar.tsx";
import { Workspace } from "./components/Workspace.tsx";
import { useAuth } from "./use-auth.ts";

function Body() {
  const auth = useAuth(window.venom);

  switch (auth.kind) {
    case "loading":
      return (
        <main className="flex h-full items-center justify-center" aria-busy="true">
          <LogoMark size={48} />
        </main>
      );
    case "signed_out":
      return <Onboarding bridge={window.venom} notice={auth.notice} />;
    case "signed_in":
      return <Workspace key={auth.device.id} bridge={window.venom} account={auth.account} device={auth.device} />;
  }
}

function Framed({ children }: { readonly children: ReactNode }) {
  const frame = window.venom.frame;
  if (frame === undefined) {
    return children;
  }
  return (
    <div className="flex h-full flex-col">
      <TitleBar frame={frame} title="VENOM" />
      <div className="relative min-h-0 flex-1">{children}</div>
    </div>
  );
}

export function App() {
  return (
    <Framed>
      <Body />
    </Framed>
  );
}
