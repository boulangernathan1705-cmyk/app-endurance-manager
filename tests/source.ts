// Some tests check the source itself (a button, a rule that must stay). They compare the code, never its layout:
// spaces, line breaks, quotes and the marks Prettier adds or removes do not count, in the source nor in the pattern.
import assert from 'node:assert/strict';

const sameMarks = (text: string): string => text.replaceAll('"', "'").replace(/,(?=[)\]}])/g, '');

export const compact = (source: string): string => sameMarks(source.replace(/[\s;]+/g, '')).replace(/\((\w+)\)=>/g, '$1=>');

// The pattern without its spaces and semicolons: « \s* », « \s+ », « \n » and plain blanks, except inside a character class ([\s\S]).
export function compactPattern(pattern: RegExp): RegExp {
  const parts = pattern.source.match(/\[(?:\\.|[^\]\\])*\]|\\.|[^[\\]/gs) || [];
  let out = '';
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    if (!/^(?:\\[snrt;]|[\s;])$/.test(part)) {
      out += part;
      continue;
    }
    while (/^[*+?]$/.test(parts[index + 1] || '')) index++;
  }
  const code = out
    .replaceAll('"', "'")
    .replace(/,(?=\\[)\]}])/g, '')
    .replace(/\\\((\w+)\\\)=>/g, '$1=>');
  return new RegExp(code, pattern.flags);
}

export const hasCode = (source: string, pattern: RegExp, message?: string): void =>
  assert.match(compact(source), compactPattern(pattern), message);
export const lacksCode = (source: string, pattern: RegExp, message?: string): void =>
  assert.doesNotMatch(compact(source), compactPattern(pattern), message);
