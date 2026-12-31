import { Component, useState, type ReactNode } from 'react';
import { useAppStore } from '../app/storeContext';
import { hasWebGL2, ViewNotLoaded } from './viewSupport';

/** A message in place of the 3D view, or over it. */
export function ViewNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sg-view-note" role="alert">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

interface BoundaryProps {
  /** Another scene is tried anew: the failure may come from the one before. */
  loadCount: number;
  children: ReactNode;
}

/** Keeps a failure of the 3D view to itself: React would remove the whole editor, edits included. */
class ViewBoundary extends Component<BoundaryProps, { error: unknown }> {
  override state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('unknown error') };
  }

  override componentDidUpdate(before: BoundaryProps) {
    if (this.state.error !== null && before.loadCount !== this.props.loadCount)
      this.setState({ error: null });
  }

  override render() {
    const error: unknown = this.state.error;
    if (error === null) return this.props.children;
    if (error instanceof ViewNotLoaded)
      return (
        <ViewNote title="The 3D view could not be loaded.">
          <p>The rest of the editor works, and your edits are kept.</p>
          <p>
            The network may be down, or a new version of the editor published. Save or export your
            changes, then reload the page.
          </p>
        </ViewNote>
      );
    return (
      <ViewNote title="The 3D view has failed.">
        <p>The rest of the editor works, and your edits are kept.</p>
        <p className="sg-view-note__detail">
          {error instanceof Error ? error.message : String(error)}
        </p>
        <button type="button" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </ViewNote>
    );
  }
}

/** The 3D view, or why there is none: the rest of the editor never depends on it (issue #122). */
export function ViewGuard({ children }: { children: ReactNode }) {
  const [supported] = useState(hasWebGL2);
  const loadCount = useAppStore((s) => s.loadCount);
  if (supported) return <ViewBoundary loadCount={loadCount}>{children}</ViewBoundary>;
  return (
    <ViewNote title={'No 3D view: this browser does not offer WebGL\u00a02.'}>
      <p>The rest of the editor works.</p>
      <p>
        To see the scene, turn on hardware (graphics) acceleration in the browser’s settings and
        reload the page, or try another browser.
      </p>
    </ViewNote>
  );
}
