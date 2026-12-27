import {sizeChanged, type Size} from "./layout";

/** Deduplicate measurements, retry transient IPC failures, and ignore superseded replies. */
export function sizeReporter(
  send: (size: Size, revision: number) => Promise<void>,
  acknowledged: (revision: number) => void,
  failed: (error: unknown) => void,
): {report: (size: Size, force?: boolean) => void; dispose: () => void} {
  let requested: Size | undefined, revision = 0, disposed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const attempt = (size: Size, remaining: number): void => {
    const current = ++revision;
    void send(size, current).then(() => {
      if (!disposed && current === revision) acknowledged(current);
    }).catch(error => {
      if (disposed || current !== revision) return;
      if (remaining > 0) {
        retry = setTimeout(() => attempt(size, remaining - 1), 100);
      } else {
        requested = undefined; // A later measurement can recover; never cache a failed size.
        failed(error);
      }
    });
  };

  return {
    report(size, force = false) {
      if (disposed || !sizeChanged(undefined, size) || (!force && !sizeChanged(requested, size))) return;
      clearTimeout(retry);
      requested = {...size};
      attempt(requested, 2);
    },
    dispose() { disposed = true; clearTimeout(retry); },
  };
}
