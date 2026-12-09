import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Companion } from "./components/Companion.tsx";
import "./theme.css";
import { startTheme } from "./use-theme.ts";

startTheme();

const root = document.getElementById("root");

if (root === null) {
  throw new Error("The VENOM window is missing its root element.");
}

createRoot(root).render(
  <StrictMode>
    {window.location.hash === "#companion" ? <Companion bridge={window.venom} /> : <App />}
  </StrictMode>,
);
