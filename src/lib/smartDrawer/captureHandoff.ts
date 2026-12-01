import * as Crypto from 'expo-crypto';
type Capture={key:string;owner:string;uri:string;width:number;height:number;expires:number};
let current:Capture|null=null;
export function putDrawerCapture(owner:string,uri:string,width:number,height:number){
 if(!owner||!uri)throw new Error('Sign in before capturing.');
 current={key:Crypto.randomUUID(),owner,uri,width,height,expires:Date.now()+15*60*1000};
 return current.key;
}
export function getDrawerCapture(owner:string,key:string){
 if(current&&current.expires<Date.now())current=null;
 return current?.owner===owner&&current.key===key?current:null;
}
