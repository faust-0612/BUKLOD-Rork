import * as XLSX from 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
import { academicSheets } from '../_shared/academicWorkbook.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => Response.json(body, { headers, status });

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, {headers});
  if (request.method !== 'POST') return reply({},405);
  const auth = request.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return reply({},401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const userHeaders = {Authorization: auth, apikey: Deno.env.get('SUPABASE_ANON_KEY')!, 'Content-Type':'application/json'};
  try {
    const {snapshotId,classroomId} = await request.json();
    if (typeof snapshotId !== 'string' || typeof classroomId !== 'string') return reply({},400);
    const user = await fetch(url+'/auth/v1/user',{headers:userHeaders});
    if (!user.ok) return reply({},401);
    const {id} = await user.json();
    const read = await fetch(url+'/rest/v1/rpc/buklod_classroom_read_academic_snapshot_v1',{
      method:'POST',headers:userHeaders,body:JSON.stringify({p_snapshot_id:snapshotId}),
    });
    if (!read.ok) return reply({},403);
    const sheets = academicSheets(await read.json(),snapshotId,classroomId);
    const book = XLSX.utils.book_new();
    for (const {name,rows} of sheets) XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),name);
    const bytes = XLSX.write(book,{type:'base64',bookType:'xlsx',compression:true});
    // Verify every exported value before authorizing the atomic archive write.
    const check = XLSX.read(bytes,{type:'base64'});
    for (const {name,rows} of sheets) {
      const values = XLSX.utils.sheet_to_json(check.Sheets[name],{header:1,defval:'',raw:true});
      if (JSON.stringify(values)!==JSON.stringify(rows)) throw Error('Invalid workbook');
    }
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const committed = await fetch(url+'/rest/v1/rpc/buklod_classroom_commit_archive_v1',{
      method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},
      body:JSON.stringify({p_snapshot_id:snapshotId,p_owner:id,p_workbook:bytes}),
    });
    if (!committed.ok || await committed.json()!==snapshotId) return reply({},409);
    return reply({snapshotId});
  } catch {
    return reply({},422);
  }
});
