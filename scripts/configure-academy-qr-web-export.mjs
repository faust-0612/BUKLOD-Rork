import {readFile,writeFile,lstat,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
// Proposed dedicated project hostname, not proof it exists or is controlled.
// Do not invoke this for a publish until ownership, WAF, provider and rollback
// have independently passed the protected release review.
export const reviewedOrigin='https://buklod-academy-qr.vercel.app';
export function configureAcademyQrHtml(html,origin){
 if(origin!==reviewedOrigin)throw Error('Unreviewed QR ingress origin');
 const before='<meta name="buklod-academy-qr-ingress" content="">';
 const csp="connect-src 'none';";
 if(html.split(before).length!==2||html.split(csp).length!==2)throw Error('Expected unconfigured verifier HTML');
 return html.replace(before,'<meta name="buklod-academy-qr-ingress" content="'+origin+'/api/verify-academy-qr">').replace(csp,'connect-src '+origin+';');
}
export async function configureExport(directory,origin){
 const folder=resolve(directory);
 if((await lstat(folder)).isSymbolicLink())throw Error('Export directory must not be a symlink');
 const file=join(folder,'verify-academy-certificate.html');
 if(!(await lstat(file)).isFile()||await realpath(file)!==join(await realpath(folder),'verify-academy-certificate.html'))throw Error('Expected regular exported HTML');
 const template=await readFile(new URL('../public/verify-academy-certificate.html',import.meta.url),'utf8');
 const html=await readFile(file,'utf8');
 if(html!==template)throw Error('Unexpected exported verifier HTML');
 const js=await readFile(join(folder,'verify-academy-certificate.js'),'utf8');
 if(js!==await readFile(new URL('../public/verify-academy-certificate.js',import.meta.url),'utf8'))throw Error('Unexpected exported verifier client');
 await writeFile(file,configureAcademyQrHtml(html,origin));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [directory,origin]=process.argv.slice(2);
 if(!directory||!origin){console.error('Explicit export directory and reviewed ingress origin required');process.exitCode=1;}
 else configureExport(directory,origin).catch(e=>{console.error(e.message);process.exitCode=1;});
}
