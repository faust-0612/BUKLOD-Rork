// Unit tests may inject their own gateways. Never allow an accidental real call.
const denied=()=>{throw Error('Live Supabase access is forbidden in isolated Connect QA');};
module.exports={supabase:new Proxy({}, {get:()=>denied})};
