import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installGlobalErrorHandlers } from "./lib/errorReporting";

installGlobalErrorHandlers();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Last line of defence: anything that escapes the per-route boundary
        (Layout, router, auth listener) lands here instead of a blank page. */}
    <ErrorBoundary name="root">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
