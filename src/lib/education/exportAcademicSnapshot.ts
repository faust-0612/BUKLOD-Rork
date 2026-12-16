import { supabase } from '@/lib/supabase';
import { loadXlsxModule, shareWorkbook } from '@/lib/reports/export';

import { academicSheets } from '../../../supabase/functions/_shared/academicWorkbook';

/** Candidate export only; a share dialog or download initiation is not proof of delivery. */
export async function exportAcademicSnapshot(classroomId: string, classroomName: string) {
 const prepared = await supabase.rpc('buklod_classroom_prepare_academic_snapshot_v1', {p_classroom_id: classroomId});
 if (prepared.error) throw prepared.error;
 const id = prepared.data?.snapshot_id;
 if (typeof id !== 'string' || !id) throw new Error('Snapshot was not created.');
 const loaded = await supabase.rpc('buklod_classroom_read_academic_snapshot_v1', {p_snapshot_id:id});
 if (loaded.error) throw loaded.error;
 const payload = loaded.data;
 const sheets = academicSheets(payload,id,classroomId);
 const XLSX = await loadXlsxModule();
 const workbook = XLSX.utils.book_new();
 for(const {name,rows} of sheets) XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(rows),name);
 const safe = classroomName.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,50) || 'class';
 await shareWorkbook('BUKLOD_'+safe+'_snapshot_'+id.slice(0,8)+'.xlsx',workbook);
 return {snapshotId:id,retirementAllowed:false as const};
}

export async function downloadAcademicArchive(classroomId:string) {
 const {data,error}=await supabase.rpc('buklod_classroom_archive_v1',{p_classroom_id:classroomId});
 if(error || !data?.workbook) throw Error('No verified workbook available.');
 const XLSX=await loadXlsxModule();
 await shareWorkbook('BUKLOD_archive_'+data.snapshot_id+'.xlsx',XLSX.read(data.workbook,{type:'base64'}));
}
