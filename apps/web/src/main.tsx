import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "./app/AppShell";
import { applyDocumentLang } from "./i18n";
import "./index.css";
import "./styles/app.css";
import "katex/dist/katex.min.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element missing");
}

applyDocumentLang();

createRoot(root).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
