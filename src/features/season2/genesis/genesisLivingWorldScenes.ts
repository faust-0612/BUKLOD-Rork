import {APPROVED_WORLD_ATLASES,type ApprovedWorldAtlas} from './genesisLivingWorldAtlas.generated';
import type {LivingActor,LivingDirection} from './genesisLivingWorld.mjs';
import {ARENA_VILLAGE_HEROES,type ArenaVillageHero} from './genesisArenaVillageAssets.generated';
export type LivingScene='ambient'|'kingdom'|'village';
const arenaKey=(id:string,action:'idle'|'walk')=>'arena-village:'+id+':'+action;
// Reuse the existing source-owned, front-facing art. These are not distinct
// left/right renders; the same frontal animated WebP is used in both directions.
export const WORLD_SOURCES=Object.fromEntries([
 ...APPROVED_WORLD_ATLASES.map(a=>[a.id,a.source] as const),
 ...ARENA_VILLAGE_HEROES.flatMap(a=>[[arenaKey(a.id,'idle'),a.idle] as const,[arenaKey(a.id,'walk'),a.walk] as const]),
]);
export function isArenaAnimatedWebp(assetId:string){return assetId.startsWith('arena-village:');}
export function worldFrameAspect(assetId:string){return isArenaAnimatedWebp(assetId)?256/384:1;}
const roles=['hero','villager','farmer','builder','guard','animal'];
const paths:Record<string,LivingActor['path']>={
 villager:[{x:.31,y:.43,ms:2800},{x:.36,y:.47,ms:1600,action:'work',direction:'right'},{x:.36,y:.47,ms:2800}],
 farmer:[{x:.44,y:.39,ms:2100},{x:.47,y:.40,ms:2700,action:'harvest',direction:'right'},{x:.47,y:.40,ms:2100}],
 builder:[{x:.43,y:.64,ms:2500},{x:.49,y:.61,ms:3200,action:'build',direction:'right'},{x:.49,y:.61,ms:2500,action:'carry'}],
 guard:[{x:.64,y:.82,ms:3200},{x:.77,y:.73,ms:3200}],
 animal:[{x:.15,y:.73,ms:2500},{x:.23,y:.70,ms:3000,action:'graze',direction:'right'},{x:.23,y:.70,ms:2500}],
 hero:[{x:.64,y:.88,ms:3300},{x:.62,y:.75,ms:1800,action:'idle',direction:'left'},{x:.62,y:.75,ms:3300}],
};
function assemble(rows:readonly ApprovedWorldAtlas[],index:number):LivingActor|null{
 const first=rows[0];if(!first)return null;
 const mutable:Record<string,Partial<Record<LivingDirection,{assetId:string;clip:{columns:number;rows:number;frames:number;fps:number}}>>>={};
 for(const a of rows){
  (mutable[a.action]??={})[a.direction]={assetId:a.id,clip:{columns:a.columns,rows:a.rows,frames:a.frames,fps:a.fps}};
 }
 const idle=mutable.idle?.right;
 if(!idle||!mutable.idle?.left||!mutable.walk?.right||!mutable.walk?.left||!paths[first.role])return null;
 return {id:first.actorId,assetId:idle.assetId,clip:idle.clip,animations:mutable,offsetMs:index*713,size:first.role==='animal'?24:first.role==='hero'?36:26,opacity:1,path:paths[first.role]};
}
function arenaActor(hero:ArenaVillageHero,index:number):LivingActor{
 // Native/browser animated image playback owns the eight actual frames.
 const clip={columns:1,rows:1,frames:1,fps:1};
 const idle={assetId:arenaKey(hero.id,'idle'),clip},walk={assetId:arenaKey(hero.id,'walk'),clip};
 return {id:hero.id,assetId:idle.assetId,clip,animations:{idle:{left:idle,right:idle},walk:{left:walk,right:walk}},
  offsetMs:index*713,size:46,opacity:1,path:paths.hero};
}
// Rotate the featured hero and available NPC variants by explicit scene page, not by hidden timers.
export function buildVillageActors(variant:number):LivingActor[]{
 const byRole=new Map<string,Map<string,ApprovedWorldAtlas[]>>();
 for(const a of APPROVED_WORLD_ATLASES){
  if(!roles.includes(a.role))continue;
  const group=byRole.get(a.role)??new Map<string,ApprovedWorldAtlas[]>();
  const list=group.get(a.actorId)??[];list.push(a);group.set(a.actorId,list);byRole.set(a.role,group);
 }
 const page=Number.isFinite(variant)?Math.max(0,Math.floor(variant)):0;
 const others=roles.slice(1),shift=page%others.length;
 const order=['hero',...others.slice(shift),...others.slice(0,shift)];
 return order.map((role,index)=>{
  const group=byRole.get(role);
  if(role==='hero'){
   const choices=[...new Set([...(group?.keys()??[]),...ARENA_VILLAGE_HEROES.map(a=>a.id)])].sort();
   if(!choices.length)return null;
   const id=choices[page%choices.length];
   const approved=assemble(group?.get(id)??[],index);
   const existing=ARENA_VILLAGE_HEROES.find(a=>a.id===id);
   return approved??(existing?arenaActor(existing,index):null);
  }
  if(!group?.size)return null;
  const choices=[...group.keys()].sort();
  const i=((page%choices.length)+choices.length)%choices.length;
  return assemble(group.get(choices[i])??[],index);
 }).filter((a):a is LivingActor=>a!==null);
}
export function getVillageHeroCount(){return new Set([...APPROVED_WORLD_ATLASES.filter(a=>a.role==='hero').map(a=>a.actorId),...ARENA_VILLAGE_HEROES.map(a=>a.id)]).size;}
