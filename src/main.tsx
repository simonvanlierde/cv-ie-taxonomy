import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CvTaxonomy } from "./CvTaxonomy";
import { parseScene, parseTheme } from "./params";

// URL parameters are documented in docs/interface.md.
const params = new URLSearchParams(window.location.search);

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <CvTaxonomy
      theme={parseTheme(params.get("theme"))}
      initialCell={params.get("cell") ?? undefined}
      debugChapter={parseScene(params.get("scene"))}
    />
  </StrictMode>,
);
