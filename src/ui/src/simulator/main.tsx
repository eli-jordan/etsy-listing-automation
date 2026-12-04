import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { Simulator } from "./Simulator";
import "./simulator.css";

const container = document.getElementById("root");
if (!container) throw new Error("missing #root element");
createRoot(container).render(
  <StrictMode>
    <Simulator />
  </StrictMode>,
);
