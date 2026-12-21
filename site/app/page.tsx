"use client";
import { useState } from "react";
import { Landing } from "./Landing";
export default function Home() {
  const [light, set] = useState(false);
  return (
    <div className={light ? "app light" : "app"}>
      <Landing />
      <button
        className="theme"
        aria-label="Toggle light and dark mode"
        aria-pressed={light}
        onClick={() => set(!light)}
      >
        {light ? "☾" : "☼"}
      </button>
    </div>
  );
}
