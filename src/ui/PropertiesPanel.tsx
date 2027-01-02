import { useMemo, useState } from 'react';
import { isMap, type Alias, type Document, type YAMLMap, type YAMLSeq } from 'yaml';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { duplicateAlias } from '../edit/alias';
import { duplicateEntity, entityItem, removeEntity } from '../edit/entities';
import { duplicateInField, removeFromField } from '../edit/fieldItems';
import { duplicateObject, objectItem, removeGeometry, removeObject } from '../edit/geometry';
import { locate } from '../model/locate';
import { findNode } from '../model/outline';
import { formSections } from '../schema/forms';
import { getValue, sourceSnippet } from '../yaml/nodes';
import { AddEntityMenu, AddObjectMenu } from './AddMenu';
import { AnchorField } from './AnchorField';
import { HeliostatPanel } from './HeliostatPanel';
import { ParamForm, type AliasPolicy } from './ParamForm';

/** Selected node: what it is, its generated form (M3) and its YAML source. */
export function PropertiesPanel() {
  const store = useAppStoreApi();
  const file = useAppStore((s) => s.file);
  const selection = useAppStore((s) => s.selection);
  const group = useAppStore((s) => s.group);
  const node = file && selection ? findNode(file.outline, selection) : undefined;
  const located = useMemo(
    () => (file && selection ? locate(file.yaml.doc, selection) : undefined),
    [file, selection],
  );
  const sections = useMemo(
    () =>
      file && node && located ? formSections(node.kind, located.node, file.yaml.doc, node.id) : [],
    [file, node, located],
  );
  // M3 alias policy: shared text is read-only until the user picks "edit all
  // usages" (for this selection only) or "copy here".
  const [editAllFor, setEditAllFor] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<{ id: string; message: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(selection);
  if (shownFor !== selection) {
    // Another node: the choice was for the previous one (React's "adjust state on prop change").
    setShownFor(selection);
    setEditAllFor(null);
    setCopyError(null);
    setActionError(null);
  }
  if (file && group.size > 0) {
    const heliostats = file.field?.list.filter((h) => group.has(h.id)) ?? [];
    return <HeliostatPanel key="group" heliostats={heliostats} />;
  }
  if (!file || !selection) {
    return (
      <>
        <p className="sg-hint">Select a node in the tree.</p>
        {file && <HeliostatPanel key="all" />}
      </>
    );
  }
  if (!node) return null;
  const source = node.range ? sourceSnippet(file.yaml.text, node.range) : '';
  const line = node.range ? file.yaml.text.slice(0, node.range[0]).split('\n').length : undefined;
  const heliostat = file.field?.list.find((h) => `${node.id}/`.startsWith(`${h.id}/`));
  const syntaxErrors = file.yaml.doc.errors.length > 0;
  const editAll = editAllFor === selection && !syntaxErrors;
  const via = located?.via ?? [];
  const locked = syntaxErrors
    ? 'fix the YAML syntax errors first'
    : via.length > 0 && !editAll
      ? `shared through ${via.map((v) => `*${v.alias.source}`).join(', ')}`
      : undefined;
  const shared = located?.sharedAnchors ?? [];

  const copy = (alias: Alias, parent: YAMLMap | YAMLSeq) => {
    const current = store.getState().file;
    if (!current) return;
    try {
      const patch = duplicateAlias(current.yaml.text, current.yaml.doc, alias, parent);
      store.getState().edit([patch], { label: `Copy *${alias.source} here` });
      // Same structure, same usage path: keep this node selected (and shown).
      store.getState().select(selection);
      setCopyError(null);
    } catch (e) {
      setCopyError({ id: selection, message: e instanceof Error ? e.message : String(e) });
    }
  };
  const policy: AliasPolicy = {
    onEditAll: () => setEditAllFor(selection),
    onCopy: copy,
    ...(editAll ? { shared: file.yaml.doc } : {}),
  };
  const outer = via[0];

  // Duplicate and delete act on the item of the list that holds the node: for
  // an instance, the alias itself, not the shared template (M5).
  const { doc: currentDoc } = file.yaml;
  const entity = entityItem(currentDoc, node.id);
  const object = entity ? undefined : objectItem(currentDoc, node.id);
  /** The entity or top-level item holding the selected geometry. */
  const owner = node.kind === 'geometry' ? node.id.replace(/\/geometry$/, '') : undefined;
  const item =
    entity ??
    object ??
    (owner === undefined ? undefined : { via: locate(currentDoc, owner)?.viaAliases ?? [] });
  const itemLocked = syntaxErrors
    ? 'Fix the YAML syntax errors first'
    : item && item.via.length > 0 && !editAll
      ? `In a node shared through ${item.via.map((a) => `*${a}`).join(', ')}: choose below first`
      : undefined;
  const addLocked =
    locked && !syntaxErrors ? 'This text is shared: choose below first' : itemLocked;
  // spec: solstice-format.md#entity — at most one of geometry, x_pivot, zx_pivot.
  const bare =
    (node.kind === 'entity' || node.kind === 'template') &&
    isMap(located?.node) &&
    ['geometry', 'x_pivot', 'zx_pivot'].every(
      (k) => getValue(located.node as YAMLMap, k) === undefined,
    );
  const act = (action: (text: string, doc: Document) => void) => {
    const current = store.getState().file;
    if (!current) return;
    try {
      action(current.yaml.text, current.yaml.doc);
      setActionError(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
  };
  const duplicate = () =>
    act((text, doc) => {
      const label = `Duplicate ${node.label}`;
      const field = store.getState().file?.field;
      if (entity && field) {
        // With the states of its heliostats (ADR 0010).
        const { patches, originalId } = duplicateInField(field, text, node.id);
        store.getState().edit(patches, { label });
        const now = store.getState().file?.field;
        store.getState().reveal(now?.currentId(originalId) ?? originalId);
        return;
      }
      const copy = (entity ? duplicateEntity : duplicateObject)(text, doc, node.id);
      store.getState().edit(copy.patches, { label });
      store.getState().reveal(copy.id);
    });
  const remove = () =>
    act((text, doc) => {
      const field = store.getState().file?.field;
      const patches = entity
        ? field
          ? removeFromField(field, node.id)
          : removeEntity(text, doc, node.id)
        : object
          ? removeObject(text, doc, node.id)
          : removeGeometry(text, doc, owner ?? '');
      store.getState().edit(patches, { label: `Delete ${node.label}` });
    });

  return (
    <div
      className="sg-props"
      // Out of a field, with Enter or with a button, everything works on the value typed. The
      // buttons that step a value go on typing it.
      onBlurCapture={() => store.getState().settle()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') store.getState().settle();
      }}
      onClickCapture={(e) => {
        if (!(e.target as Element).closest('.sg-steppers')) store.getState().settle();
      }}
    >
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
              {node.viaAlias ? (
                <code>&amp;{node.anchor.name}</code>
              ) : (
                <AnchorField
                  key={`${node.id} ${node.anchor.name}`}
                  id={node.id}
                  name={node.anchor.name}
                  {...(syntaxErrors ? { locked: 'Fix the YAML syntax errors first' } : {})}
                />
              )}{' '}
              used {node.anchor.usages} time(s)
            </dd>
          </>
        )}
      </dl>
      {item && (
        <div className="sg-props__actions" role="group" aria-label="Actions">
          {(entity || object) && (
            <button type="button" disabled={!!itemLocked} title={itemLocked} onClick={duplicate}>
              Duplicate
            </button>
          )}
          <button type="button" disabled={!!itemLocked} title={itemLocked} onClick={remove}>
            Delete
          </button>
          {(node.kind === 'entity' || node.kind === 'template') && (
            <AddEntityMenu key={`${node.id} child`} parent={node.id} locked={addLocked} />
          )}
          {(owner !== undefined || bare) && (
            <AddObjectMenu key={`${node.id} object`} owner={owner ?? node.id} locked={addLocked} />
          )}
        </div>
      )}
      {heliostat && <HeliostatPanel key={heliostat.name} heliostats={[heliostat]} />}
      {actionError && (
        <p className="sg-field__error" role="alert">
          {actionError}.
        </p>
      )}
      {(sections.length > 0 || owner !== undefined) && (
        <>
          {syntaxErrors && <p className="sg-props__note">Read-only: {locked}.</p>}
          {!syntaxErrors && outer && !editAll && (
            <div className="sg-props__note sg-shared" role="group" aria-label="Shared node">
              <p>
                Shared: reached through{' '}
                {via.map((v, i) => (
                  <span key={i}>
                    {i > 0 && ', '}
                    <code>*{v.alias.source}</code>
                  </span>
                ))}
                . Read-only until you choose:
              </p>
              <button type="button" onClick={() => setEditAllFor(selection)}>
                Edit all usages
              </button>{' '}
              <button type="button" onClick={() => copy(outer.alias, outer.parent)}>
                Copy *{outer.alias.source} here
              </button>
            </div>
          )}
          {!syntaxErrors && editAll && (
            <div className="sg-props__note sg-shared" role="group" aria-label="Shared node">
              <p>
                Editing shared text: every usage of{' '}
                {shared.map((a, i) => (
                  <span key={a.name}>
                    {i > 0 && ', '}
                    <code>&amp;{a.name}</code> ({a.usages} alias{a.usages === 1 ? '' : 'es'})
                  </span>
                ))}
                {shared.length === 0 && 'the anchored values'} changes.
              </p>
              <button type="button" onClick={() => setEditAllFor(null)}>
                Done
              </button>
            </div>
          )}
          {!syntaxErrors && !outer && !editAll && shared.length > 0 && (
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
          )}
          {copyError?.id === selection && (
            <p className="sg-field__error" role="alert">
              {copyError.message}: edit it in the YAML tab.
            </p>
          )}
          {sections.length > 0 && (
            <ParamForm
              owner={node.id}
              sections={sections}
              policy={policy}
              {...(locked ? { locked } : {})}
            />
          )}
        </>
      )}
      <details className="sg-props__details" open={sections.length === 0}>
        <summary>YAML source</summary>
        <pre className="sg-props__source">{source}</pre>
      </details>
    </div>
  );
}
