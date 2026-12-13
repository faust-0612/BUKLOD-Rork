import {checkRateLimit} from '@vercel/firewall';
import {createAcademyQrIngress} from '../academy-qr-ingress.mjs';
const handle=createAcademyQrIngress({
  env:process.env,
  rateLimit:request=>checkRateLimit('buklod-academy-qr-proof-v1',{request,timeoutMs:1200})
});
export default {fetch:handle};
