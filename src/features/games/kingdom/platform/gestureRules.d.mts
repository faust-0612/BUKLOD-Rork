export type KingdomSwipeDirection='left'|'right'|'up'|'down';
export function kingdomSwipeDirection(dx:number,dy:number,minimum?:number):KingdomSwipeDirection|null;

export function kingdomDropCell(x:number,y:number,rect:{x:number;y:number;width:number;height:number}|null,size:number,padding?:number,gap?:number):{row:number;col:number}|null;

export function kingdomTraceCells(from:{x:number;y:number},to:{x:number;y:number},rect:{x:number;y:number;width:number;height:number},size:number,padding?:number,gap?:number):{row:number;col:number}[];
