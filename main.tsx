import React from "react";
import { createRoot } from "react-dom/client";
import PodcastExplorer from "./app/podcast-explorer";
import "./app/styles.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <PodcastExplorer />
  </React.StrictMode>,
);
