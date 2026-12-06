export const CAMPAIGN_KINDS = ['PROMOTION','ONBOARDING','PARTNERSHIP','COMMUNITY_EVENT','DIGITAL_CAMPAIGN'] as const;
export const MARKETING_MATERIALS = [
 {id:'intro',label:'Community introduction',message:'Join BUKLOD, a community platform where people can connect, collaborate and grow. Different People. One Community.'},
 {id:'partner',label:'Organization invitation',message:'Discover how BUKLOD can help your organization connect with its community, share updates and organize meaningful activities.'},
 {id:'demo',label:'Community demo invitation',message:'Explore BUKLOD with us. Learn how to connect with your community, discover activities and get started at your own pace.'}
] as const;
export function buildCoordinatorShareMessage(materialId:string,inviteCode:string):string|null {
 const material=MARKETING_MATERIALS.find(item=>item.id===materialId);
 const code=inviteCode.trim().toUpperCase();
 if(!material||!/^[A-Z0-9]{8,16}$/.test(code))return null;
 return material.message+' Register at https://buklod.expo.app/register?ref='+encodeURIComponent(code);
}
export function canPlanCampaign(status:string|undefined):boolean{return status==='ACTIVE';}
