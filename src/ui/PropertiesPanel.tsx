import { useMemo } from 'react';
import { useAppStore } from '../app/storeContext';
import { locate } from '../model/locate';
import { findNode } from '../model/outline';
import { formSections } from '../schema/forms';
import { sourceSnippet } from '../yaml/nodes';
import { ParamForm } from './ParamForm';

/** Selected node: what it is, its generated form (M3) and its YAML source. */
export function PropertiesPanel() {
  const file = useAppStore((s) => s.file);
  const selection = useAppStore((s) => s.selection);
  const node = file && selection ? findNode(file.outline, selection) : undefined;
  const located = useMemo(
    () => (file && selection ? locate(file.yaml.doc, selection) : undefined),
    [file, selection],
  );
  if (!file || !selection) return <p className="sg-hint">Select a node in the tree.</p>;
  if (!node) return null;
  const source = node.range ? sourceSnippet(file.yaml.text, node.range) : '';
  const line = node.range ? file.yaml.text.slice(0, node.range[0]).split('\n').length : undefined;
  const sections = located ? formSections(node.kind, located.node) : [];
  const syntaxErrors = file.yaml.doc.errors.length > 0;
  const via = located?.viaAliases[0];
  const locked = syntaxErrors
    ? 'fix the YAML syntax errors first'
    : via !== undefined
      ? `shared through *${via}: edit it where &${via} is defined`
      : undefined;
  const shared = located?.sharedAnchors ?? [];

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
      {sections.length > 0 && (
        <>
          {locked ? (
            <p className="sg-props__note">Read-only: {locked}.</p>
          ) : (
            shared.length > 0 && (
              <p className="sg-props__note">
                Edits here also change{' '}
                {shared.map((a, i) => (
                  <span key={a.name}>
                    {i > 0 && ', '}
                    the {a.usages} usage(s) of <code>&amp;{a.name}</code>
                  </span>
                ))}
                .
              </p>
            )
          )}
          <ParamForm owner={node.id} sections={sections} {...(locked ? { locked } : {})} />
        </>
      )}
      <details className="sg-props__details" open={sections.length === 0}>
        <summary>YAML source</summary>
        <pre className="sg-props__source">{source}</pre>
      </details>
    </div>
  );
}
