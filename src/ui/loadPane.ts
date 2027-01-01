/**
 * The code of a pane did not arrive. Trying again is no use: `lazy` keeps the
 * failure, and a new version of the app has other file names.
 */
export class PaneNotLoaded extends Error {}

/** What `lazy` takes, from the import of a pane: a failure is then told from one of the pane's own. */
export async function loadPane<M, T>(file: Promise<M>, component: (module: M) => T) {
  const module = await file.catch((cause: unknown) => {
    throw new PaneNotLoaded('the file of this pane could not be loaded', { cause });
  });
  return { default: component(module) };
}
