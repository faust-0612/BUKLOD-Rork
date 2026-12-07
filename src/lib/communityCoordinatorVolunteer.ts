import {buildCoordinatorInviteUrl} from './communityCoordinatorMarketing.ts';
export const VOLUNTEER_ROLES=['WELCOME','DEMO','PARTNERSHIP','EVENT_SUPPORT','DIGITAL_OUTREACH'] as const;
export function parseVolunteerCode(value:string):string|null{
 const code=value.trim().replace(/^BUKLOD-VOLUNTEER:/i,'').toLowerCase();
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(code)?code:null;
}
// Print-ready static SVG; only validated canonical invite link and a locally generated QR matrix.
export function buildCoordinatorPoster(code:string,matrix:{size:number;data:ArrayLike<number>}):string|null{
 const url=buildCoordinatorInviteUrl(code),n=matrix.size;
 if(!url||!Number.isInteger(n)||n<21||n>177||matrix.data.length!==n*n)return null;
 const cell=8,extent=(n+8)*cell;const x=(720-extent)/2,y=300; 
 if(extent>560)return null;
 let path='';
 for(let row=0;row<n;row++)for(let col=0;col<n;col++)if(matrix.data[row*n+col])path+='M'+((col+4)*cell)+' '+((row+4)*cell)+'h8v8h-8z';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1040" viewBox="0 0 720 1040"><rect width="720" height="1040" fill="#f1f8ef"/><rect width="720" height="220" fill="#124c35"/><g font-family="sans-serif" text-anchor="middle"><text x="360" y="92" font-size="58" font-weight="bold" fill="#fff">BUKLOD</text><text x="360" y="154" font-size="26" fill="#fff">Different People. One Community.</text><text x="360" y="270" font-size="30" font-weight="bold" fill="#124c35">Connect. Collaborate. Grow.</text></g><g transform="translate('+x+' '+y+')"><rect width="'+extent+'" height="'+extent+'" fill="#fff"/><path d="'+path+'" fill="#000"/></g><g font-family="sans-serif" text-anchor="middle" fill="#124c35"><text x="360" y="900" font-size="25" font-weight="bold">Scan to explore BUKLOD</text><text x="360" y="945" font-size="17">'+url+'</text><text x="360" y="990" font-size="18">Participation is voluntary.</text></g></svg>';
}
