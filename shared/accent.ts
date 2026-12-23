// The colour a community chooses, always readable: the exact colour fills the buttons, with black or white text on it;
// a lighter tint of it writes the texts and the lines on the site's dark background.
const SURFACE = '#1c2427'; // the lightest dark surface a text of the site sits on
const INK = '#071012';
const READABLE = 4.5; // contrast of a normal text (WCAG AA)

const channels = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const hexOf = (values: number[]) => `#${values.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
function luminance(hex: string) {
  const [red, green, blue] = channels(hex).map(value => {
    const share = value / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
export function contrast(first: string, second: string) {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

export function accentLook(colour: string) {
  let text = colour.toLowerCase();
  for (let white = 0.04; contrast(text, SURFACE) < READABLE; white += 0.04)
    text = hexOf(channels(colour).map(value => value + (255 - value) * white));
  const onFill = contrast(colour, INK) >= READABLE || contrast(colour, INK) >= contrast(colour, '#ffffff') ? INK : '#ffffff';
  return {text, fill: colour.toLowerCase(), onFill};
}

// The variables of styles/tokens.css, on the page (server/community-look.ts, front/account-menu.ts) or on the preview.
export function accentVariables(colour: string): Record<string, string> {
  const {text, fill, onFill} = accentLook(colour);
  return {'--community-accent': text, '--community-fill': fill, '--community-on-fill': onFill};
}
