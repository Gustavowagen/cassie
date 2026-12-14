import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "../lib/errorReporting";

interface Props {
  /** Shown in reports as `boundary:<name>` so you can tell where it crashed. */
  name: string;
  children: ReactNode;
  /** Rendered instead of the children after a crash. */
  fallback?: (props: { error: Error; reset: () => void }) => ReactNode;
  /** When any of these change, a crashed boundary clears and retries (e.g. the route). */
  resetKeys?: unknown[];
}

interface State {
  error: Error | null;
}

/**
 * Contains a render crash to the subtree it wraps instead of blanking the whole
 * app, and reports it. Note React boundaries only catch errors thrown while
 * rendering / in lifecycle methods; event-handler and async errors are picked
 * up by installGlobalErrorHandlers() instead.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, `boundary:${this.props.name}`, { componentStack: info.componentStack });
  }

  componentDidUpdate(prevProps: Props) {
    if (!this.state.error) return;
    const prev = prevProps.resetKeys ?? [];
    const next = this.props.resetKeys ?? [];
    if (prev.length !== next.length || prev.some((k, i) => !Object.is(k, next[i]))) {
      this.reset();
    }
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback({ error, reset: this.reset });
    return <CrashScreen reset={this.reset} />;
  }
}

/**
 * Plain fallback with no router or store dependencies, so it still renders when
 * whatever crashed was one of those.
 */
export function CrashScreen({
  title = "Something went wrong",
  message = "This page hit an unexpected error. It has been reported.",
  reset,
  backHref = "/",
  backLabel = "Go home",
}: {
  title?: string;
  message?: string;
  reset?: () => void;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold text-foreground">{title}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{message}</p>
      <div className="flex gap-2">
        {reset && (
          <button
            type="button"
            onClick={reset}
            className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90"
          >
            Try again
          </button>
        )}
        <a
          href={backHref}
          className="inline-flex h-9 items-center rounded-md border border-input bg-background px-4 text-sm font-medium shadow-sm hover:bg-accent hover:text-accent-foreground"
        >
          {backLabel}
        </a>
      </div>
    </div>
  );
}
