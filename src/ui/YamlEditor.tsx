import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { yaml as yamlLanguage } from '@codemirror/lang-yaml';
import {
  bracketMatching,
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
} from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { allDiagnostics, type AppStore, type OpenFile } from '../app/store';
import { useAppStoreApi } from '../app/storeContext';
import { useTheme } from '../app/theme';
import { diffPatch } from '../edit/patch';
import { findNode } from '../model/outline';
import type { Diagnostic } from '../yaml/types';
import { nodeAt, paneText, patchesOf, type PaneText } from './yamlSync';

/**
 * YAML text pane: CodeMirror 6 (ADR 0007), a view of the store's text.
 * Typing becomes text patches in the store's history; CodeMirror's own
 * history is not used, so Undo is the same here, in forms and in the toolbar.
 * Positions of the pane and of the text differ in a CRLF file: `paneText`.
 */

/** Marks a transaction that mirrors the store, so it is not recorded again. */
const fromStore = Annotation.define<boolean>();

// Colours from the theme properties, so a host theme restyles the pane (ADR 0006).
const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--sg-muted)', fontStyle: 'italic' },
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: 'var(--sg-info)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--sg-text)' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--sg-accent)' },
  { tag: [tags.labelName, tags.special(tags.name)], color: 'var(--sg-warning)' },
  { tag: [tags.keyword, tags.meta, tags.processingInstruction], color: 'var(--sg-accent)' },
  {
    tag: [tags.punctuation, tags.separator, tags.squareBracket, tags.brace],
    color: 'var(--sg-muted)',
  },
]);

/** Whether CodeMirror's own colours (search matches, buttons) are those of a dark theme. */
const darkness = new Compartment();

const colours = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--sg-bg)', color: 'var(--sg-text)' },
  '.cm-scroller': {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    lineHeight: '1.5',
  },
  '.cm-content': { caretColor: 'var(--sg-accent)' },
  '.cm-cursor': { borderLeftColor: 'var(--sg-accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--sg-panel)',
    color: 'var(--sg-muted)',
    border: 'none',
  },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--sg-control)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'var(--sg-highlight) !important',
  },
  // Backgrounds that every text colour is readable on, unlike CodeMirror's own by night.
  '.cm-searchMatch': {
    backgroundColor: 'var(--sg-tag)',
    outline: '1px solid var(--sg-muted)',
  },
  '.cm-searchMatch-selected': {
    backgroundColor: 'var(--sg-highlight)',
    outline: '2px solid var(--sg-accent)',
  },
  '.cm-selectionMatch': { backgroundColor: 'var(--sg-tag-alias)' },
  '.cm-panels': { backgroundColor: 'var(--sg-panel)', color: 'var(--sg-text)' },
  '.cm-tooltip': { backgroundColor: 'var(--sg-panel)', border: '1px solid var(--sg-border)' },
});

/** Diagnostics with a source range, as CodeMirror lint marks. */
function lintOf(
  file: OpenFile,
  fromHost: readonly Diagnostic[],
  { doc: { length }, toPane }: PaneText,
): CmDiagnostic[] {
  return [...fromHost, ...allDiagnostics(file)].flatMap((d) => {
    if (!d.range) return [];
    const from = Math.min(toPane(d.range[0]), length);
    const to = Math.min(Math.max(toPane(d.range[1]), from), length);
    return [{ from, to, severity: d.severity, message: d.message }];
  });
}

function extensions(store: AppStore, dark: boolean, onCursor: (pos: number) => void): Extension {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    drawSelection(),
    bracketMatching(),
    highlightSelectionMatches(),
    search({ top: true }),
    indentUnit.of('  '),
    EditorState.tabSize.of(2),
    keymap.of([
      // The store's history, not CodeMirror's (ADR 0007).
      { key: 'Mod-z', run: () => (store.getState().undo(), true), preventDefault: true },
      { key: 'Mod-Shift-z', run: () => (store.getState().redo(), true), preventDefault: true },
      { key: 'Mod-y', run: () => (store.getState().redo(), true), preventDefault: true },
      ...defaultKeymap,
      ...searchKeymap,
      indentWithTab,
    ]),
    yamlLanguage(),
    syntaxHighlighting(highlight),
    colours,
    darkness.of(EditorView.darkTheme.of(dark)),
    lintGutter(),
    EditorView.contentAttributes.of({ 'aria-label': 'YAML source' }),
    EditorView.updateListener.of((update) => {
      for (const tr of update.transactions) {
        if (!tr.docChanged || tr.annotation(fromStore)) continue;
        const { file, edit } = store.getState();
        if (!file) continue;
        const patches = patchesOf(tr.changes, file.yaml.text);
        edit(patches, { label: 'Typing', mergeKey: 'typing' });
      }
      const user = update.transactions.some((tr) => tr.isUserEvent('select') || tr.docChanged);
      if (update.selectionSet && user && update.view.hasFocus) {
        onCursor(update.state.selection.main.head);
      }
    }),
  ];
}

export function YamlEditor() {
  const store = useAppStoreApi();
  const host = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const dark = useRef(true);
  const shown = useRef<EditorView | null>(null);

  // Before the effect that makes the view, which reads `dark`.
  useEffect(() => {
    dark.current = theme === 'dark';
    shown.current?.dispatch({
      effects: darkness.reconfigure(EditorView.darkTheme.of(dark.current)),
    });
  }, [theme]);

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    let path: string | undefined;
    let shownFile: OpenFile | null = null;
    let shownDiagnostics: readonly Diagnostic[] = [];
    /**
     * A selection made outside the pane (tree, 3D view) waits to move the
     * cursor. Only those do: an edit renumbers usage paths and maps the
     * selection to the node's new id (mapSelection), and moving the cursor
     * then would jump it away while typing.
     */
    let toReveal = false;

    const onCursor = (pos: number) => {
      const file = store.getState().file;
      if (!file) return;
      const id = nodeAt(file.outline, paneText(file.yaml.text).toText(pos))?.id ?? null;
      if (id !== null && id !== store.getState().selection) store.getState().select(id);
      toReveal = false; // the cursor is already where the user put it
    };
    const create = (doc: string) =>
      EditorState.create({ doc, extensions: extensions(store, dark.current, onCursor) });
    const view = new EditorView({ parent, state: create('') });
    shown.current = view;

    /**
     * Bring the view in line with the store. Run after the store update, not
     * inside it: typing updates the store from within a CodeMirror update,
     * where dispatching again is not allowed.
     */
    const flush = () => {
      scheduled = false;
      if (destroyed) return;
      const { file, selection, hostDiagnostics } = store.getState();
      if (!file) return;
      const pane = paneText(file.yaml.text);
      if (file.path !== path) {
        // Another scene: a fresh editor state (the store keeps its history).
        path = file.path;
        view.setState(create(pane.doc));
        toReveal = selection !== null;
      } else if (file !== shownFile) {
        const current = view.state.doc.toString();
        const p = diffPatch(current, pane.doc);
        if (p) {
          // Undo, a form or a host changed the text: mirror it, unrecorded.
          view.dispatch({
            changes: { from: p.start, to: p.end, insert: p.insert },
            annotations: [fromStore.of(true)],
          });
        }
      }
      if (file !== shownFile || hostDiagnostics !== shownDiagnostics) {
        shownFile = file;
        shownDiagnostics = hostDiagnostics;
        const marks = lintOf(file, hostDiagnostics, pane);
        view.dispatch(setDiagnostics(view.state, marks));
      }
      if (toReveal) {
        toReveal = false;
        const range = selection === null ? undefined : findNode(file.outline, selection)?.range;
        if (range) {
          const at = pane.toPane(range[0]);
          view.dispatch({
            selection: EditorSelection.cursor(at),
            effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 24 }),
          });
        }
      }
    };
    let scheduled = false;
    let destroyed = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(flush);
    };

    toReveal = store.getState().selection !== null;
    flush();
    const unsubscribe = store.subscribe((state, previous) => {
      // A new selection with the same text comes from outside the pane; one
      // that changes with the text is the edit's mapping of the same node.
      // A click on the tree reveals even an unchanged selection.
      if (
        (state.selection !== previous.selection && state.file === previous.file) ||
        state.revealTick !== previous.revealTick
      ) {
        toReveal = state.selection !== null;
      }
      schedule();
    });
    return () => {
      unsubscribe();
      destroyed = true;
      shown.current = null;
      view.destroy();
    };
  }, [store]);

  return <div ref={host} className="sg-yaml" />;
}
