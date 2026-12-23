import { createRoot } from "react-dom/client";
import { useGameStore } from "./store";
import { connect } from "./net";
import { App } from "./app";
import "@fontsource/bangers/latin-400.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./arcade.css";

const root = document.querySelector("#root");

if (!root) {
  throw new Error("Missing application root element");
}

const url = new URL(location.href);
const room = url.searchParams.get("room");

if (room !== null) {
  url.searchParams.delete("room");
  history.replaceState(history.state, "", url);

  if (/^[A-Z]{4}$/i.test(room)) {
    connect(room.toUpperCase(), "Driver", { invite: true });
  } else {
    useGameStore.getState().set({ lastError: "Invalid room link. Ask for a new invite link." });
  }
}

createRoot(root).render(<App />);
