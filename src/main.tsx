import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { applyTheme, savedTheme } from "./ui/theme";
import "./ui/styles.css";

applyTheme(savedTheme()); // before the first paint, so a chosen theme doesn't flash

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
