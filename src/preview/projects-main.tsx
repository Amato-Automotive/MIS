// Dev-only entry: mounts the Projects page on sample data with no login and no
// backend, so it can be looked at locally without touching any database.
import React from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import ProjectsPage from "../pages/projects/ProjectsPage";
import { SAMPLE_ROWS } from "../pages/projects/sampleData";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <div className="min-h-screen bg-orange-50/30"><ProjectsPage rows={SAMPLE_ROWS} sample /></div>
  </React.StrictMode>
);
