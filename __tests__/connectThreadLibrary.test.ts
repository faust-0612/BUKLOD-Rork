import {connectLibraryRows} from '../src/lib/connectThreadLibrary';
const row=(id:string,body:string,extra:any={})=>({id,sender_id:'u',body,created_at:'2026-12-01T00:00:00Z',...extra});
test('search, media, files and links exclude deleted and unsent content',()=>{
 const messages=[row('1','hello'),row('2','https://example.org'),row('3','',{attachment_path:'photo',attachment_mime:'image/jpeg'}),row('4','',{attachment_path:'doc',attachment_name:'report.pdf',attachment_mime:'application/pdf'}),row('local-x','hello'),row('5','hello',{deleted_at:'2026-12-01'})];
 expect(connectLibraryRows(messages,'search','HELLO').map(x=>x.row.id)).toEqual(['1']);
 expect(connectLibraryRows(messages,'media','').map(x=>x.row.id)).toEqual(['3']);
 expect(connectLibraryRows(messages,'files','report').map(x=>x.row.id)).toEqual(['4']);
 expect(connectLibraryRows(messages,'links','').map(x=>x.row.id)).toEqual(['2']);
});
