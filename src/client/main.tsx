import { createRoot } from "react-dom/client";
import { App } from "./app";
import "@fontsource/bangers/latin-400.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./arcade.css";

const root = document.querySelector("#root");

if (!root) {
  throw new Error("Missing application root element");
}

createRoot(root).render(<App />);
