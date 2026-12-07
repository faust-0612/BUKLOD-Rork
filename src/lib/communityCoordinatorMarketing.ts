/** Consolidated source standby. Do not enable until backend, policy and runtime gates are verified. */
export const COORDINATOR_RELEASE_ENABLED: boolean = false;
export const CAMPAIGN_KINDS = ['PROMOTION','ONBOARDING','PARTNERSHIP','COMMUNITY_EVENT','DIGITAL_CAMPAIGN'] as const;
export const MARKETING_MATERIALS = [
 {id:'intro',label:'Community introduction',message:'Join BUKLOD, a community platform where people can connect, collaborate and grow. Different People. One Community.'},
 {id:'partner',label:'Organization invitation',message:'Discover how BUKLOD can help your organization connect with its community, share updates and organize meaningful activities.'},
 {id:'demo',label:'Community demo invitation',message:'Explore BUKLOD with us. Learn how to connect with your community, discover activities and get started at your own pace.'}
 ,{id:'barangay',label:'Barangay outreach',message:'BUKLOD brings neighbors together to share opportunities, useful information and community activities. Joining is voluntary.'},
 {id:'business',label:'Local business partnership',message:'Invite local businesses to explore community partnerships with BUKLOD. Discuss mutual benefits transparently, without promising income or requiring purchases.'},
 {id:'volunteer',label:'Volunteer invitation',message:'Help introduce BUKLOD to your community at your own pace. Share information responsibly and respect everyone’s choice.'}
] as const;
export function buildCoordinatorInviteUrl(inviteCode:string):string|null {
 const code=inviteCode.trim().toUpperCase();
 return /^[A-Z0-9]{8,16}$/.test(code)?'https://buklod.expo.app/register?ref='+encodeURIComponent(code):null;
}
export function buildCoordinatorShareMessage(materialId:string,inviteCode:string):string|null {
 const material=MARKETING_MATERIALS.find(item=>item.id===materialId);
 const url=buildCoordinatorInviteUrl(inviteCode);
 if(!material||!url)return null;
 return material.message+' Register at '+url;
}
export function canPlanCampaign(status:string|undefined):boolean{return status==='ACTIVE';}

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
