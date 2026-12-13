import { useAppStore } from '../app/storeContext';
import { findNode } from '../model/outline';
import { sourceSnippet } from '../yaml/nodes';

/** Phase 0: raw YAML source of the selected node. Forms arrive in M3. */
export function PropertiesPanel() {
  const file = useAppStore((s) => s.file);
  const selection = useAppStore((s) => s.selection);
  if (!file || !selection) return <p className="sg-hint">Select a node in the tree.</p>;
  const node = findNode(file.outline, selection);
  if (!node) return null;
  const source = node.range ? sourceSnippet(file.yaml.text, node.range) : '';
  const line = node.range ? file.yaml.text.slice(0, node.range[0]).split('\n').length : undefined;

  return (
    <div className="sg-props">
      <dl>
        <dt>Kind</dt>
        <dd>{node.kind}</dd>
        <dt>Path</dt>
        <dd>
          <code>{node.id}</code>
        </dd>
        {line !== undefined && (
          <>
            <dt>Line</dt>
            <dd>{line}</dd>
          </>
        )}
        {node.viaAlias && (
          <>
            <dt>Via alias</dt>
            <dd>
              <code>*{node.viaAlias}</code> — shown below is the shared anchored node
            </dd>
          </>
        )}
        {node.anchor && (
          <>
            <dt>Anchor</dt>
            <dd>
              <code>&amp;{node.anchor.name}</code>, used {node.anchor.usages} time(s)
            </dd>
          </>
        )}
      </dl>
      <pre className="sg-props__source">{source}</pre>
    </div>
  );
}
