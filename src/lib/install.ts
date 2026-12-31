/**
 * Installing the app. Chromium offers a prompt we can show from a button; iOS offers nothing,
 * so there the person has to be told where the menu item is.
 */

export type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** The browser fires its event once, early, so this must be listening before any page asks. */
export function captureInstallPrompt(target: EventTarget): void {
  target.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    changed();
  });
  target.addEventListener("appinstalled", () => {
    deferred = null;
    changed();
  });
}

export const installPrompt = () => deferred;

export function onInstallPromptChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A prompt event can be used once. */
export async function showInstallPrompt(): Promise<void> {
  const event = deferred;
  if (!event) return;
  deferred = null;
  changed();
  await event.prompt();
  await event.userChoice;
}

/** iPadOS reports itself as a Mac, so touch support tells them apart. */
export function isIos({ userAgent, maxTouchPoints }: Navigator): boolean {
  return /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** True when launched from the Home Screen or as an installed app. */
export function isStandalone(view: Window): boolean {
  return (
    view.matchMedia?.("(display-mode: standalone)").matches === true ||
    (view.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
