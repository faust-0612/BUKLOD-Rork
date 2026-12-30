/** Text-only Wall preview. Limits rendering only; persisted post text is unchanged. */
export const WALL_TEXT_PREVIEW_MAX_CHARS = 600;
export const WALL_TEXT_PREVIEW_MAX_LINES = 12;

export function wallTextPostPreview(text: string): { text: string; truncated: boolean } {
  const fullText = String(text ?? '').trim();
  const codepoints = Array.from(fullText);
  const capped = codepoints.slice(0, WALL_TEXT_PREVIEW_MAX_CHARS).join('');
  const lines = capped.split(/\r\n|\r|\n/);
  const truncated =
    codepoints.length > WALL_TEXT_PREVIEW_MAX_CHARS || lines.length > WALL_TEXT_PREVIEW_MAX_LINES;
  return {
    text: truncated ? lines.slice(0, WALL_TEXT_PREVIEW_MAX_LINES).join('\n').trimEnd() + '…' : fullText,
    truncated,
  };
}
