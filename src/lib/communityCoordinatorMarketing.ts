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
