// The words kept on one facet of a fact ("outcomes", "role") can come from
// several of the owner's answers, one after the other with a blank line
// between them. These two put an answer's words in and take them out again,
// so a yes loses nothing and a taken-back, held or forgotten answer takes only
// its own words with it.

/** The value on file, then the new words. */
export const joinWords = (value: string | null | undefined, words: string): string => (value?.trim() ? `${value.trim()}\n\n${words.trim()}` : words.trim());

/** The value without one answer's words (its last place, when they are there twice). Null when nothing is left. */
export function withoutWords(value: string | null, words: string): string | null {
  if (value === null) return null;
  const padded = `\n\n${value.trim()}\n\n`;
  const block = `\n\n${words.trim()}\n\n`;
  const at = padded.lastIndexOf(block);
  if (at < 0) return value;
  return `${padded.slice(0, at)}\n\n${padded.slice(at + block.length)}`.trim() || null;
}
