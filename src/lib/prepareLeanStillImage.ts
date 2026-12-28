import * as ImageManipulator from 'expo-image-manipulator';
import { base64Bytes, fitLeanImage } from './leanMediaPolicy';

type Still = { uri: string; width?: number; height?: number; mimeType?: string | null };
type Policy = { maxEdge: number; targetBytes: number; jpegQuality: number };

/** Bounded local compression. Preserve alpha (PNG/WebP); never use for animation,
 * video, payment evidence, or original documents. Targets are soft. */
export async function prepareLeanStillImage(asset: Still, policy: Policy, forceJpeg = false) {
  const mime = (asset.mimeType ?? '').toLowerCase();
  const format = forceJpeg || (mime !== 'image/png' && mime !== 'image/webp')
    ? ImageManipulator.SaveFormat.JPEG : ImageManipulator.SaveFormat.PNG;
  const contentType = format === ImageManipulator.SaveFormat.PNG ? 'image/png' : 'image/jpeg';
  const extension = contentType === 'image/png' ? 'png' : 'jpg';
  const quality = format === ImageManipulator.SaveFormat.PNG ? 1 : policy.jpegQuality;
  const initialResize = fitLeanImage(asset.width, asset.height, policy.maxEdge);
  const first = await ImageManipulator.manipulateAsync(asset.uri, initialResize ? [{ resize: initialResize }] : [], {
    format, compress: quality, base64: true,
  });
  if (!first.base64 || !base64Bytes(first.base64)) throw new Error('Could not prepare the selected image.');
  let best = { ...first, base64: first.base64, size: base64Bytes(first.base64), contentType, extension };
  if (best.size > policy.targetBytes || Math.max(first.width, first.height) > policy.maxEdge) {
    const nextEdge = Math.min(policy.maxEdge, Math.round(Math.max(first.width, first.height) * 0.76));
    const resize = fitLeanImage(asset.width || first.width, asset.height || first.height, Math.max(320, nextEdge));
    try {
      const second = await ImageManipulator.manipulateAsync(asset.uri, resize ? [{ resize }] : [], {
        format, compress: format === ImageManipulator.SaveFormat.PNG ? 1 : Math.max(0.60, quality - 0.10), base64: true,
      });
      if (second.base64 && base64Bytes(second.base64) > 0 && (base64Bytes(second.base64) < best.size || Math.max(best.width, best.height) > policy.maxEdge)) {
        best = { ...second, base64: second.base64, size: base64Bytes(second.base64), contentType, extension };
      }
    } catch { /* Keep the first valid result. */ }
  }
  return best;
}
