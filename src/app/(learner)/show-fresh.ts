import { readAgain } from "./actions";

/**
 * Shows the screen as it is on the server now, and gives false when that did not get through: then what is
 * there stays. Use it instead of `router.refresh()`. When that fails, the browser loads the page anew, and
 * offline an error takes the place of everything on it.
 */
export async function showFresh(): Promise<boolean> {
  try {
    await readAgain();
    return true;
  } catch {
    return false;
  }
}
