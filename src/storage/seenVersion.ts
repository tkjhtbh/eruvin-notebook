import { isOtzariaHost, loadOtzariaSeenVersion, saveOtzariaSeenVersion } from "../otzaria/api";

const STORAGE_KEY = "eruvin-notebook.seen-version.v1";

/** The version whose news were last shown (D-170). Inside Otzaria it is kept by Otzaria, elsewhere by the program itself. */
export async function loadSeenVersion(): Promise<string | undefined> {
  if (isOtzariaHost()) return loadOtzariaSeenVersion();
  return window.localStorage.getItem(STORAGE_KEY) ?? undefined;
}

export async function saveSeenVersion(version: string): Promise<void> {
  if (isOtzariaHost()) return saveOtzariaSeenVersion(version);
  window.localStorage.setItem(STORAGE_KEY, version);
}
