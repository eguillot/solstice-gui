import { Component, type ReactNode } from 'react';
import { useAppStore } from '../app/storeContext';
import { PaneNotLoaded } from './loadPane';

/** A message in place of a pane, or over the 3D view. */
export function PaneNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sg-pane-note" role="alert">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

interface GuardProps {
  /** As in "The `name` has failed". */
  name: string;
  /** The pane shows the selected node: another one is tried anew. */
  ofSelection?: boolean;
  children: ReactNode;
}

interface BoundaryProps {
  name: string;
  /** What the pane shows: once it changes, the pane is tried anew. */
  shown: string;
  children: ReactNode;
}

class Boundary extends Component<BoundaryProps, { error: unknown }> {
  override state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('unknown error') };
  }

  override componentDidUpdate(before: BoundaryProps) {
    if (this.state.error !== null && before.shown !== this.props.shown)
      this.setState({ error: null });
  }

  override render() {
    const { name, children } = this.props;
    const error: unknown = this.state.error;
    if (error === null) return children;
    if (error instanceof PaneNotLoaded)
      return (
        <PaneNote title={`The ${name} could not be loaded.`}>
          <p>The rest of the editor works, and your edits are kept.</p>
          <p>
            The network may be down, or a new version of the editor published. Save or export your
            changes, then reload the page.
          </p>
        </PaneNote>
      );
    return (
      <PaneNote title={`The ${name} has failed.`}>
        <p>The rest of the editor works, and your edits are kept.</p>
        <p className="sg-pane-note__detail">
          {error instanceof Error ? error.message : String(error)}
        </p>
        <button type="button" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </PaneNote>
    );
  }
}

/** Keeps a failure to its pane: React would remove the whole editor, edits included. */
export function PaneGuard({ name, ofSelection = false, children }: GuardProps) {
  // Another scene, or another node: the failure may come from the one before.
  const shown = useAppStore((s) => `${s.loadCount} ${ofSelection ? s.selection : ''}`);
  return (
    <Boundary name={name} shown={shown}>
      {children}
    </Boundary>
  );
}
