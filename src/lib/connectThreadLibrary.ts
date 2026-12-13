import { parseConnectReplyBody, isConnectDeletedMessage } from '@/lib/connectMessageActions';
import { parseConnectAlbumBody, getConnectMessageImagePaths } from '@/lib/connectAlbumBody';
import { splitConnectMessageLinks } from '@/lib/connectMessageLinks';
export type ConnectLibraryMode = 'search' | 'media' | 'files' | 'links';
export type ConnectLibraryMessage = { id: string; sender_id: string; body: string; created_at: string; deleted_at?: string | null; attachment_path?: string | null; attachment_name?: string | null; attachment_mime?: string | null; delivery_state?: 'pending' | 'sent' | 'not_sent' };
export function connectLibraryRows(messages: readonly ConnectLibraryMessage[], mode: ConnectLibraryMode, query: string) {
  const needle = query.trim().toLocaleLowerCase();
  return messages.filter(row => !row.id.startsWith('local-') && row.delivery_state !== 'pending' && row.delivery_state !== 'not_sent' && !isConnectDeletedMessage(row))
    .map(row => {
      const plain = parseConnectAlbumBody(parseConnectReplyBody(row.body).text).caption;
      const mime = String(row.attachment_mime ?? '').toLowerCase();
      const media = getConnectMessageImagePaths(row).length > 0 || (!!row.attachment_path && /^(image|video|audio)\//.test(mime));
      const file = !!row.attachment_path && !media;
      const links = splitConnectMessageLinks(plain).filter(part => part.href).map(part => part.text);
      return { row, plain, media, file, links };
    })
    .filter(item => (mode === 'search' ? !!needle : mode === 'media' ? item.media : mode === 'files' ? item.file : item.links.length > 0) &&
      (!needle || [item.plain, item.row.attachment_name ?? '', ...item.links].join(' ').toLocaleLowerCase().includes(needle)))
    .reverse();
}
