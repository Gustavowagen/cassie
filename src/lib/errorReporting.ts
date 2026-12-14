import { supabase } from "./supabase";

// Sends client crashes to the `log_client_error` RPC (migration 067). Reporting
// is fire-and-forget and must never throw: a failure here is swallowed so it
// can't turn one error into two.

const MAX_PER_SESSION = 20;
let sentCount = 0;
const seen = new Set<string>();

function toError(value: unknown): { message: string; stack?: string } {
  if (value instanceof Error) return { message: `${value.name}: ${value.message}`, stack: value.stack };
  if (typeof value === "string") return { message: value };
  try {
    return { message: JSON.stringify(value) };
  } catch {
    return { message: String(value) };
  }
}

export function reportError(
  error: unknown,
  source: string,
  extra?: { componentStack?: string | null },
): void {
  try {
    const { message, stack } = toError(error);
    // The same crash re-rendering or re-firing is one report, not dozens.
    const key = `${source}|${message}`;
    if (seen.has(key) || sentCount >= MAX_PER_SESSION) return;
    seen.add(key);
    sentCount++;

    if (import.meta.env.DEV) console.error(`[errorReporting] ${source}`, error);

    void supabase
      .rpc("log_client_error", {
        p_source: source,
        p_message: message,
        p_stack: stack ?? null,
        p_component_stack: extra?.componentStack ?? null,
        p_url: window.location.href,
        p_user_agent: navigator.userAgent,
        p_release: import.meta.env.MODE,
      })
      .then(({ error: rpcError }) => {
        if (rpcError && import.meta.env.DEV) console.warn("[errorReporting] failed to report", rpcError);
      });
  } catch {
    // Never let reporting break the app.
  }
}

let installed = false;

/** Catch errors React's boundaries can't see: event handlers, timers, async code. */
export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (event) => {
    // Resource load failures (img/script 404s) fire here with no `error`; skip them.
    if (!event.error && !event.message) return;
    reportError(event.error ?? event.message, "window.error");
  });

  window.addEventListener("unhandledrejection", (event) => {
    reportError(event.reason, "unhandledrejection");
  });
}
