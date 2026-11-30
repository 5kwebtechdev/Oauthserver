/**
 * A disposable scope for a section's animation runtime.
 *
 * The section runtimes (hero, who, foundations, access, social) are framework-free functions
 * `initX(host) → dispose`. Each one takes its timers, frames, observers and window/document
 * listeners from a scope like this one instead of the globals, so a single `dispose()` (called
 * from the component's ngOnDestroy) stops every loop and releases every listener when the
 * visitor navigates away. Callbacks never fire after dispose.
 *
 *   const scope = smScope(host);
 *   const { setTimeout, requestAnimationFrame, IntersectionObserver } = scope;
 *   …
 *   return scope.dispose;
 */
export interface SmScope {
  readonly host: HTMLElement;
  /** false once disposed */
  readonly alive: boolean;
  setTimeout(fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): number;
  clearTimeout(id?: number): void;
  setInterval(fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): number;
  clearInterval(id?: number): void;
  requestAnimationFrame(fn: FrameRequestCallback): number;
  cancelAnimationFrame(id: number): void;
  IntersectionObserver: typeof IntersectionObserver;
  ResizeObserver: typeof ResizeObserver;
  /** addEventListener that is removed on dispose (window, document, MediaQueryList, …) */
  on(target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions): void;
  /** getElementById, but only inside the section */
  byId(id: string | null): HTMLElement | null;
  dispose(): void;
}

export function smScope(host: HTMLElement): SmScope {
  let alive = true;
  const timers = new Set<number>();
  const intervals = new Set<number>();
  const frames = new Set<number>();
  const observers: Array<{ disconnect(): void }> = [];
  const offs: Array<() => void> = [];

  class ScopedIntersectionObserver extends IntersectionObserver {
    constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
      super((entries, obs) => { if (alive) cb(entries, obs); }, opts);
      observers.push(this);
    }
  }
  class ScopedResizeObserver extends ResizeObserver {
    constructor(cb: ResizeObserverCallback) {
      super((entries, obs) => { if (alive) cb(entries, obs); });
      observers.push(this);
    }
  }

  const scope: SmScope = {
    host,
    get alive() { return alive; },
    setTimeout(fn, ms, ...args) {
      const id = window.setTimeout(() => { timers.delete(id); if (alive) fn(...args); }, ms);
      timers.add(id);
      return id;
    },
    clearTimeout(id) { if (id !== undefined) { window.clearTimeout(id); timers.delete(id); } },
    setInterval(fn, ms, ...args) {
      const id = window.setInterval(() => { if (alive) fn(...args); }, ms);
      intervals.add(id);
      return id;
    },
    clearInterval(id) { if (id !== undefined) { window.clearInterval(id); intervals.delete(id); } },
    requestAnimationFrame(fn) {
      const id = window.requestAnimationFrame((t) => { frames.delete(id); if (alive) fn(t); });
      frames.add(id);
      return id;
    },
    cancelAnimationFrame(id) { window.cancelAnimationFrame(id); frames.delete(id); },
    IntersectionObserver: ScopedIntersectionObserver,
    ResizeObserver: ScopedResizeObserver,
    on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      offs.push(() => target.removeEventListener(type, fn, opts));
    },
    byId(id) {
      return id ? host.querySelector<HTMLElement>(`#${CSS.escape(id)}`) : null;
    },
    dispose() {
      if (!alive) return;
      alive = false;
      timers.forEach((id) => window.clearTimeout(id));
      intervals.forEach((id) => window.clearInterval(id));
      frames.forEach((id) => window.cancelAnimationFrame(id));
      observers.forEach((o) => o.disconnect());
      offs.forEach((off) => off());
      host.getAnimations?.({ subtree: true }).forEach((a) => { if (!(a instanceof CSSAnimation)) a.cancel(); });
    },
  };
  return scope;
}
