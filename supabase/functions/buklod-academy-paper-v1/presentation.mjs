const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function academyCertificateNumber(awardId) {
  if (typeof awardId !== 'string' || !UUID.test(awardId)) throw new Error('Invalid Academy award identifier');
  return 'BUKLOD-' + awardId.toUpperCase();
}

export function fitAcademyImage(image, box) {
  const {width,height}=image;
  if (!(width>0 && height>0) || !Number.isFinite(width*height)) throw new Error('Invalid Academy issuer artwork');
  const scale=Math.min(box.width/width,box.height/height);
  return {x:box.x+(box.width-width*scale)/2,y:box.y+(box.height-height*scale)/2,width:width*scale,height:height*scale};
}

export async function embedAcademyLogo(pdf, bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length>2_000_000) return null;
  try {return await pdf.embedPng(bytes);} catch {return null;}
}

export function academyIssuerLogoBoxes(pageWidth) {
  if (!Number.isFinite(pageWidth) || pageWidth < 256) throw new Error('Invalid Academy paper width');
  return {mzb:{x:pageWidth/2-79,y:530,width:56,height:30},buklod:{x:pageWidth/2+23,y:530,width:56,height:30}};
}
