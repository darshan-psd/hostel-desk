import { Component } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';

/** Last line of defence against render errors — shows a recovery screen instead of a blank page. */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-dvh place-items-center bg-slate-50 px-4">
        <div className="max-w-md text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-red-50 text-red-500">
            <TriangleAlert className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-6 text-xl font-bold text-slate-900">Something went wrong</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            An unexpected error occurred while displaying this page. Reloading usually fixes it.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
