// The device's « less motion » setting, for scripts (CSS follows it in styles/tokens.css).
export function scrollBehavior() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
