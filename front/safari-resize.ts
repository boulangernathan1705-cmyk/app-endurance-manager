// Safari keeps the former layout when its window crosses a width step (a tablet turned, a window made narrow) on a page
// that has container queries: the step is read, the elements are not drawn again. A passing rule on every element,
// which changes nothing, makes it look at them again. Chrome and Firefox do not need it.
if (/AppleWebKit(?!.*Chrom)/.test(globalThis.navigator?.userAgent)) {
  let width = innerWidth,
    timer = 0;
  addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const style = document.createElement('style');
      style.textContent = '*{orphans:2}';
      document.head.append(style);
      requestAnimationFrame(() => style.remove());
    }, 60);
  });
}
