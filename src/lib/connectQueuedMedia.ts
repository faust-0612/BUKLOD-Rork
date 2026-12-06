import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { insertConnectMessage } from '@/lib/connectSendReceipt';
import { optimizeConnectImageFile, type ConnectPickedFile } from '@/lib/buklodConnect';
import { encodeConnectAlbumBody } from '@/lib/connectAlbumBody';
import { parseConnectReplyBody, buildConnectReplyBody } from '@/lib/connectMessageActions';
import { getConnectTextOutboxRow, storeConnectTextOutbox, removeConnectTextOutbox, type ConnectTextOutboxContext, type ConnectTextOutboxRow, type ConnectQueuedReceipt } from '@/lib/connectTextOutbox';
import { CONNECT_MEDIA_FILE_LIMIT, CONNECT_MEDIA_ACCOUNT_LIMIT, isConnectMediaIdentity, connectMediaSafeName, validConnectMediaManifest, connectMediaObjectPath, sameConnectMediaBytes, type ConnectMediaFile } from '@/lib/connectMediaManifest.mjs';

const stageTails = new Map<string, Promise<unknown>>();
function accountDirectory(c: ConnectTextOutboxContext, id: string) {
  if (!isConnectMediaIdentity(c,id) || Platform.OS === 'web') throw Error('Native attachment storage is unavailable.');
  return new Directory(Paths.document, 'buklod-connect-outbox-v1', c.userId);
}
function messageDirectory(c: ConnectTextOutboxContext, id: string) {
  return new Directory(accountDirectory(c,id), c.mode+'-'+c.containerId, id.slice(6));
}
function localFile(c: ConnectTextOutboxContext,id:string,index:number,file:ConnectMediaFile) {
  if (!Number.isInteger(index) || index < 0 || index >= 12 || !validConnectMediaManifest([file])) throw Error('Invalid queued attachment.');
  const ext = /\.([a-z0-9]{1,10})$/i.exec(file.name)?.[1] ?? 'bin';
  return new File(messageDirectory(c,id), index+'.'+ext);
}
function bytesUsed(dir: Directory): number {
  if (!dir.exists) return 0;
  let size = 0;
  for (const child of dir.list()) {
    size += child instanceof Directory ? bytesUsed(child) : Number(child.size ?? 0);
    if (size >= CONNECT_MEDIA_ACCOUNT_LIMIT) break;
  }
  return size;
}
function cleanup(c:ConnectTextOutboxContext,id:string) {
  try { const dir=messageDirectory(c,id); if(dir.exists) dir.delete(); } catch { /* Never remove another message's files. */ }
}
export function queuedMediaPreview(c:ConnectTextOutboxContext,row:ConnectTextOutboxRow):ConnectPickedFile[] {
  if (!row.media || Platform.OS==='web' || !validConnectMediaManifest(row.media)) return [];
  return row.media.map((f,i)=>({ ...f,uri:localFile(c,row.id,i,f).uri,prepared:true }));
}
/** Copy into private durable document storage before acknowledging the send.
 * Files are never stored as base64 in AsyncStorage or referenced by picker URI. */
export function stageConnectMedia(c:ConnectTextOutboxContext, row:ConnectTextOutboxRow, picks:ConnectPickedFile[], stillCurrent:()=>boolean):Promise<ConnectTextOutboxRow> {
  const work = async () => {
    if (!stillCurrent() || !picks.length || picks.length>12) throw Error('Attachment selection changed.');
    const account=accountDirectory(c,row.id);
    const dir=messageDirectory(c,row.id);
    if (dir.exists || await getConnectTextOutboxRow(c,row.id)) throw Error('Attachment identity already exists.');
    let used=bytesUsed(account);
    const media:ConnectMediaFile[]=[];
    let committed=false;
    try {
      dir.create({intermediates:true,idempotent:true});
      for (const pick of picks) {
        if (!stillCurrent()) throw Error('Conversation changed.');
        if (!/^(file:|content:)/i.test(pick.uri)) throw Error('Choose the original local file again.');
        const prepared=await optimizeConnectImageFile(pick);
        if (!stillCurrent()) throw Error('Conversation changed.');
        const source=new File(prepared.uri);
        const size=Number(source.size ?? 0);
        const info={name:connectMediaSafeName(prepared.name),mimeType:prepared.mimeType.toLowerCase(),size};
        if (!validConnectMediaManifest([info]) || size>CONNECT_MEDIA_FILE_LIMIT || used+size>CONNECT_MEDIA_ACCOUNT_LIMIT) throw Error('Offline attachment storage limit reached (25 MB/file, 200 MB/account).');
        const dest=localFile(c,row.id,media.length,info);
        source.copy(dest);
        if (!dest.exists || Number(dest.size)!==size) throw Error('Attachment copy incomplete.');
        media.push(info);used+=size;
      }
      if (!stillCurrent() || !validConnectMediaManifest(media)) throw Error('Attachment selection changed or unsupported album.');
      const durable={...row,media};
      await storeConnectTextOutbox(c,durable);
      committed=true;
      return durable;
    } finally {
      if (!committed) {
        // An ambiguous metadata write must not destroy its files.
        try { if (!(await getConnectTextOutboxRow(c,row.id))) cleanup(c,row.id); } catch {}
      }
    }
  };
  const result=(stageTails.get(c.userId)??Promise.resolve()).catch(()=>undefined).then(work);
  stageTails.set(c.userId,result);
  void result.then(()=>{if(stageTails.get(c.userId)===result)stageTails.delete(c.userId);},()=>{if(stageTails.get(c.userId)===result)stageTails.delete(c.userId);});
  return result;
}
export async function removeConnectQueuedMessage(c:ConnectTextOutboxContext,id:string) {
  const row=await getConnectTextOutboxRow(c,id);
  await removeConnectTextOutbox(c,id);
  if(row?.media) cleanup(c,id);
}
async function authorize(c:ConnectTextOutboxContext,stillCurrent:()=>boolean) {
  if (!stillCurrent()) throw Error('Connection or account changed.');
  const auth=await withBuklodTimeout(supabase.auth.getSession(),8000,'Connect attachment auth');
  if(auth.error || auth.data.session?.user.id!==c.userId || !stillCurrent()) throw Error('Connection or account changed.');
}
/** Idempotent media replay: stable object paths, no upsert, byte verification
 * after an ambiguous upload; message receipt remains the existing UUID/RLS gate. */
export async function sendConnectQueuedMessage(c:ConnectTextOutboxContext,row:ConnectTextOutboxRow,stillCurrent:()=>boolean):Promise<ConnectQueuedReceipt> {
  const table=c.mode==='direct'?'buklod_connect_direct_messages':'buklod_connect_scope_messages';
  const container=c.mode==='direct'?{thread_id:c.containerId}:{scope_id:c.containerId};
  await authorize(c,stillCurrent);
  if(!row.media) return insertConnectMessage(supabase,table,{...container,sender_id:c.userId,body:row.body,attachment_path:null,attachment_name:null,attachment_mime:null,attachment_size:null},row.id);
  if(!validConnectMediaManifest(row.media)) throw Error('Invalid queued attachment.');
  const paths:string[]=[];
  for(let i=0;i<row.media.length;i++) {
    const meta=row.media[i];
    const file=localFile(c,row.id,i,meta);
    if(!file.exists || Number(file.size)!==meta.size) throw Error('Saved attachment unavailable.');
    const bytes=await file.bytes();
    if(bytes.byteLength!==meta.size) throw Error('Saved attachment is incomplete.');
    const path=connectMediaObjectPath(c,row.id,i,meta);
    await authorize(c,stillCurrent);
    const bucket=supabase.storage.from('connect-files');
    try {
      const upload=await withBuklodTimeout(bucket.upload(path,bytes,{contentType:meta.mimeType,upsert:false}),60000,'Connect queued upload');
      if(upload.error)throw upload.error;
    } catch(error) {
      await authorize(c,stillCurrent);
      const existing=await withBuklodTimeout(bucket.download(path),30000,'Connect queued upload confirmation');
      if(existing.error || !existing.data || existing.data.size!==meta.size ||
        !sameConnectMediaBytes(bytes,new Uint8Array(await existing.data.arrayBuffer()))) throw error;
    }
    paths.push(path);
  }
  await authorize(c,stillCurrent);
  const reply=parseConnectReplyBody(row.body);
  const albumBody=encodeConnectAlbumBody(paths,reply.text);
  const first=row.media[0];
  const message={body:reply.replyToId?buildConnectReplyBody(reply.replyToId,albumBody):albumBody,attachment_path:paths[0],attachment_name:first.name,attachment_mime:first.mimeType,attachment_size:first.size};
  const receipt=await insertConnectMessage(supabase,table,{...container,sender_id:c.userId,...message},row.id);
  return {...receipt,message};
}
