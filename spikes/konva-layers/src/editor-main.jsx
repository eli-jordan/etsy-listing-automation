import { createRoot } from "react-dom/client";
import { Editor } from "./Editor.jsx";
import "./editor.css";
import { loadFont } from "./fonts.js";

await loadFont();
createRoot(document.getElementById("root")).render(<Editor />);
