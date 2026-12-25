type Registrar = Pick<ServiceWorkerContainer, "register">;

interface RegisterOptions {
  /** `navigator.serviceWorker`, or undefined where the browser has none. */
  container: Registrar | undefined;
  /** Off in development, where a cache in front of hot reload only causes confusion. */
  enabled: boolean;
  /** Deployment id. A new value installs a new worker with a fresh cache. */
  version: string;
}

/**
 * Registers public/sw.js. Resolves to whether registration succeeded and never rejects: the app
 * works without a worker, it just has no offline fallback.
 */
export async function registerServiceWorker({
  container,
  enabled,
  version,
}: RegisterOptions): Promise<boolean> {
  if (!enabled || !container) return false;
  try {
    await container.register(`/sw.js?v=${encodeURIComponent(version)}`, { scope: "/" });
    return true;
  } catch (error) {
    console.warn("Service worker registration failed", error);
    return false;
  }
}
