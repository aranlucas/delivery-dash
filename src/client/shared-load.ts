/**
 * Share one in-flight load between callers, but forget a failed attempt so the
 * next caller (for example React.lazy after a failed hover prefetch) retries.
 */
export function sharedLoad<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;

  return () => {
    if (pending) {
      return pending;
    }

    const attempt = load();

    pending = attempt;
    attempt.catch(() => {
      if (pending === attempt) {
        pending = undefined;
      }
    });

    return attempt;
  };
}
