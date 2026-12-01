/** Pure game-gesture adapter; engine, scoring, retry and reward authority stay unchanged. */
export function kingdomSwipeDirection(dx,dy,minimum=27){
  if(!Number.isFinite(dx)||!Number.isFinite(dy)||!Number.isFinite(minimum)||
     minimum<12||minimum>200)return null;
  const x=Math.abs(dx),y=Math.abs(dy);
  if(Math.max(x,y)<minimum||Math.max(x,y)<Math.min(x,y)*1.22)return null;
  return x>y?(dx>0?'right':'left'):(dy>0?'down':'up');
}

/** Map a screen-space release to a board cell. Reject padding, gaps and off-board drops. */
export function kingdomDropCell(x,y,rect,size,padding=7,gap=3){
  if(!rect||![x,y,rect.x,rect.y,rect.width,rect.height,size,padding,gap].every(Number.isFinite)||!Number.isInteger(size)||size<1||padding<0||gap<0)return null;
  const w=(rect.width-2*padding-(size-1)*gap)/size;
  const h=(rect.height-2*padding-(size-1)*gap)/size;
  if(w<=0||h<=0)return null;
  const dx=x-rect.x-padding,dy=y-rect.y-padding;
  if(dx<0||dy<0)return null;
  const col=Math.floor(dx/(w+gap)),row=Math.floor(dy/(h+gap));
  if(row>=size||col>=size||dx-col*(w+gap)>=w||dy-row*(h+gap)>=h)return null;
  return {row,col};
}
