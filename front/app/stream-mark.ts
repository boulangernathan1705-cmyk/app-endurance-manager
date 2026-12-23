// The mark of a stream, in front of its hours: Twitch, YouTube, or a screen for another platform. Without a link it is
// Twitch, where the communities stream (Nathan 2026-12-22): a card keeps the same mark before its channel is filled in.
import {streamPlatform} from '../../shared/stream.ts';

const MARKS: Record<string, string> = {
  Twitch:
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M11.571 4.714h1.715v5.143h-1.715zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/></svg>',
  YouTube:
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path fill-rule="evenodd" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.376.505A3.016 3.016 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.376-.505a3.016 3.016 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814ZM9.545 15.568V8.432L15.818 12l-6.273 3.568Z"/></svg>'
};
const SCREEN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10 8 5 3-5 3zM8 21h8"/></svg>';
export const streamMark = (url = '') => (url ? MARKS[streamPlatform(url)] || SCREEN : MARKS.Twitch);
// The same mark in a line of a form.
export const streamIcon = (url = '') => `<i class="stream-mark">${streamMark(url)}</i>`;
