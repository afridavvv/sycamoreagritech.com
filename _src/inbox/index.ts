// Supabase Edge Function "enquiry". Public for website visitors, insert only.
const origins = new Set(["https://www.sycamoreagritech.com","https://sycamoreagritech.com"]);
const types = ["wheat","sorghum","seed","hire","trade","other"];
const machines: Record<string,string> = {
  lovol:"LOVOL 2204", tk:"TK854", plough:"7-disc plough", sub:"Subsoiler",
  planter:"MUKEN planter", sprayer:"Boom sprayer", combine:"Fengshen 4LZ-13",
  reel:"VODAR irrigator", exc:"MAXPOWER ME80-9"
};
const crops = new Set("pigeonpea groundnut soybean beans cowpea sesame sunflower macadamia cotton rice sorghum maize chilli paprika coffee tea sugar honey cassava mango vegetables".split(" "));
const limits: Record<string, number> = { product:10, crop:16, machine:16, fullname:90, company:120,
  email:200,phone:32,quantity:80,job:100,date:10,place:140,port:140,month:30,spec:200,
  message:1500,lang:2,page:100 };
const encoder = new TextEncoder();
const allowedPath = /^\/(?:zh\/|fr\/|pt\/)?(?:machinery-hire\/|agricultural-products\/(?:groundnuts\/|pigeon-peas\/|sesame-seed\/)?|404\.html)?$/;

function clean(raw: Record<string, unknown>) {
  const data: Record<string,string> = Object.create(null);
  for (const [k, limit] of Object.entries(limits)) {
    if (raw[k] === undefined) continue;
    const value = raw[k];
    if (typeof value !== "string" || value.length > limit || value.includes("\0")) return;
    if (value.trim()) data[k] = value.trim();
  }
  if (!data.fullname || !types.includes(data.product) || (!data.email && !data.phone)) return;
  if (!["zh","en","fr","pt"].includes(data.lang) || !allowedPath.test(data.page || "")) return;
  if (data.email && !/^[^@\s]+@[^@\s]+$/.test(data.email)) return;
  if (data.phone && (!/^[+0-9() .-]+$/.test(data.phone) || data.phone.replace(/\D/g,"").length < 6)) return;
  if (data.machine) {
    if (data.product !== "hire" || !Object.hasOwn(machines, data.machine)) return;
    data.machine = machines[data.machine];
  }
  if (data.crop && (data.product !== "trade" || !crops.has(data.crop))) return;
  if (data.date && (!/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
      !Number.isFinite(Date.parse(data.date)) || new Date(data.date).toISOString().slice(0,10) !== data.date)) return;
  return data;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (!origins.has(origin)) return new Response(null,{status:403});
  const headers = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"content-type",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"3600",
    "Cache-Control":"no-store","Vary":"Origin","Content-Type":"application/json"};
  const reply = (status:number,code:string) => new Response(JSON.stringify(status===200 ?
    {reference:code} : {error:code}),{status,headers});
  if (req.method==="OPTIONS") return new Response(null,{status:204,headers});
  if (req.method!=="POST") return reply(405,"method");
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return reply(415,"format");
  if (Number(req.headers.get("content-length"))>16384 || !req.body) return reply(413,"size");
  let parsed;
  try {
    const reader = req.body.getReader(), decoder = new TextDecoder();
    let bytes=0, text="";
    while(true) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if (bytes>16384) {await reader.cancel();return reply(413,"size");}
      text+=decoder.decode(value,{stream:true});
    }
    parsed=JSON.parse(text+decoder.decode());
  } catch {return reply(400,"format");}
  if (!parsed || typeof parsed.id!=="string" || parsed.website ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.id)) return reply(400,"invalid");
  const fields=clean(parsed);
  if (!fields) return reply(400,"invalid");
  try {
    const salt=Deno.env.get("RATE_SALT");
    if (!salt) throw new Error();
    const ip=req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
      fields.email || fields.phone;
    const key=await crypto.subtle.importKey("raw",encoder.encode(salt),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const sig=await crypto.subtle.sign("HMAC",key,encoder.encode(ip));
    const token=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
    if (!token) throw new Error();
    const auth: Record<string,string> = {apikey:token,"Content-Type":"application/json"};
    if (!token.startsWith("sb_secret_")) auth.Authorization="Bearer "+token;
    const res=await fetch(Deno.env.get("SUPABASE_URL")+"/rest/v1/rpc/receive_enquiry",{
      method:"POST", headers:auth, signal:AbortSignal.timeout(8500),
      body:JSON.stringify({p_id:parsed.id,p_fields:fields,p_bucket:btoa(String.fromCharCode(...new Uint8Array(sig)))})
    });
    if (!res.ok) return reply(503,"unavailable");
    const ref=await res.json();
    if (ref==="limited") return reply(429,"limited");
    if (typeof ref==="string" && /^SAL-[A-F0-9]{12}$/.test(ref)) return reply(200,ref);
  } catch { /* Never record contact details or secrets in logs. */ }
  return reply(503,"unavailable");
});
