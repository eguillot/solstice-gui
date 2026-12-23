# ADR 0008 — Saving into the project folder

**Status:** accepted (2026-12)

## Context
The app only downloads the edited YAML (_Export_): the user then replaces the
file by hand. A web page can write into a folder the user picks, with the
File System Access API, but only in Chrome and Edge, over HTTPS or on
localhost. Firefox and Safari offer nothing equivalent.

## Decision
- **Where the API exists**, "Open folder…" and drag and drop keep the file
  handles, and the toolbar gains **Save** (also Ctrl+S) and **Reload**.
  Without a file to write (an example, "Open files…", another browser), Save
  is disabled and its tooltip says why; Export works as before. No dependency: the API is
  wrapped in `src/io/project.ts`.
- **The folder is opened read-only.** The browser asks for the right to write
  at the first Save.
- **Save writes the open scene only**, as its current text in UTF-8, so the
  round trip of ADR 0002 holds on the disk. STL and PPM files are never
  written.
- **Nothing is overwritten unseen.** Save first compares the file with what
  was read or saved last; if another program changed it, it asks. A scene
  read from a file that is not valid UTF-8 is never written, even to
  overwrite: that would change other bytes.
- **Reload reads the folder again** on request, not in the background. The
  scene's new text is an edit like any other, so Undo brings the old one back
  (ADR 0007). It asks before replacing unsaved edits, and keeps
  a scene that has some when its file is gone. The camera stays.
- Where Save is offered, Export no longer counts as a save: the file on the
  disk is still the old one.

## Consequences
- The folder has to be opened again after the page is reloaded: handles are
  not kept.
- An embedding host is not concerned: it owns the files (ADR 0006), and
  handles only come from the editor's own open buttons.
- "Open files…" gives no handle, so no Save; dropping the same files does.
- In a page embedded from another site, the browser refuses the dialog:
  "Open folder…" then works as in the other browsers, without Save.
- Between the comparison and the write, another program could still change
  the file; the API has no lock against other programs.
