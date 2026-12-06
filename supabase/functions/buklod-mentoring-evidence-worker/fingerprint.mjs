// Deterministic, bounded 64-bit difference hash. No facial recognition or metadata extraction.
// Accepts decoded RGB only. Near-duplicate detection is a review signal, not identity proof.
export function fingerprintRgb(data,width,height){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<32||height<32||width*height>4000000||data.length!==width*height*3)throw Error('invalid_dimensions');
 const vals=[];
 for(let y=0;y<8;y++)for(let x=0;x<9;x++){
  let sum=0;
  for(let sy=0;sy<4;sy++)for(let sx=0;sx<4;sx++){
   const px=Math.min(width-1,Math.floor((x+(sx+.5)/4)*width/9));
   const py=Math.min(height-1,Math.floor((y+(sy+.5)/4)*height/8));
   const i=3*(py*width+px);
   sum+=Math.round((299*data[i]+587*data[i+1]+114*data[i+2])/1000);
  }
  vals.push(Math.round(sum/16));
 }
 let hash='';
 for(let y=0;y<8;y++)for(let x=0;x<8;x++)hash+=vals[y*9+x]>vals[y*9+x+1]?'1':'0';
 return {hash,contrast:Math.max(...vals)-Math.min(...vals)};
}
