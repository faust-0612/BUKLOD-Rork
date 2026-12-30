/** Local still-image processing; no paid Storage transforms. */
export function fitLeanImage(width: number | undefined, height: number | undefined, maxEdge: number) {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  if (scale >= 1) return null;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
export function base64Bytes(value: string): number {
  return Math.max(0, Math.floor(value.length * 3 / 4) - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0));
}
export const LEAN_IMAGE_POLICY = {
  connect: { maxEdge: 1440, targetBytes: 400 * 1024, jpegQuality: 0.74 },
  kl: { maxEdge: 1600, targetBytes: 650 * 1024, jpegQuality: 0.78 },
  ad: { maxEdge: 1440, targetBytes: 500 * 1024, jpegQuality: 0.76 },
  avatar: { maxEdge: 512, targetBytes: 150 * 1024, jpegQuality: 0.72 },
  cover: { maxEdge: 1100, targetBytes: 300 * 1024, jpegQuality: 0.76 },
} as const;
