import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Blocker } from "./components/Blocker.tsx";
import { Companion } from "./components/Companion.tsx";
import { JobCover } from "./components/JobCover.tsx";
import { JobGuide } from "./components/JobGuide.tsx";
import "./theme.css";
import { startTheme } from "./use-theme.ts";

startTheme();

const root = document.getElementById("root");

if (root === null) {
  throw new Error("The VENOM window is missing its root element.");
}

createRoot(root).render(
  <StrictMode>
    {window.location.hash === "#companion" ? <Companion bridge={window.venom} /> : window.location.hash === "#guide" ? <JobGuide bridge={window.venom} /> : window.location.hash === "#job" ? <JobCover bridge={window.venom} /> : window.location.hash === "#blocker" ? <Blocker bridge={window.venom} /> : <App />}
  </StrictMode>,
);
