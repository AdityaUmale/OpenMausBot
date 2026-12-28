let pending = 0;
let hasOutbox = false;
let reported = false;

function publish() {
  const unresolved = pending > 0 || hasOutbox;
  if (reported === unresolved) return;
  reported = unresolved;
  const page = (globalThis as { window?: { ogb?: { setUnresolvedSends?(value: boolean): void } } }).window;
  page?.ogb?.setUnresolvedSends?.(unresolved);
}

export function beginComposerSend() {
  pending++;
  publish();
  return () => {
    pending--;
    publish();
  };
}

export function reportFailedSends(anyFailed: boolean) {
  hasOutbox = anyFailed;
  publish();
}
