import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./ui/App";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { WhatsNewDialog } from "./ui/WhatsNewDialog";
import "./ui/styles.css";
import { connectOtzariaTheme } from "./otzaria/api";

connectOtzariaTheme();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary><App /><WhatsNewDialog /></ErrorBoundary>
  </React.StrictMode>,
);
