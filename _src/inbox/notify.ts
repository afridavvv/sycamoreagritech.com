// Private worker for the independent website inbox. No user input controls recipients.
const address = "reception@sycamoreagritech.com";
const whatsapp = "265999947228";
const inbox = "https://supabase.com/dashboard/project/yibtunwkafcboeyonkdf/editor/17664";
const env = (k: string) => Deno.env.get(k)?.trim() || "";
const encode = (s: string) => new TextEncoder().encode(s);
const b64 = (s: string) => btoa(String.fromCharCode(...encode(s)));
type Job = {reference:string,channel:"email"|"whatsapp",lease:string,category:string,language:string,created:string};
type Outcome = {state:"accepted"|"retry"|"failed"|"uncertain",code:string,provider?:string};

function compose(job: Job) {
  const id = job.reference;
  const body = [
    "A new website enquiry is waiting for follow-up.",
    "", "Reference: "+id, "Category: "+job.category, "Language: "+job.language,
    "Received (UTC): "+new Date(job.created).toISOString(), "",
    "Sign in to the Sycamore website inbox and filter by reference.",
    inbox, "", "Sycamore Agritech Limited"
  ].join("\r\n");
  return [
    "From: Sycamore Agritech Limited <"+address+">","To: "+address,
    "Date: "+new Date().toUTCString(),"Message-ID: <"+id+"@sycamoreagritech.com>",
    "Subject: New website enquiry - "+id,"MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8","Content-Transfer-Encoding: base64","",
    b64(body).match(/.{1,76}/g)!.join("\r\n"),"."
  ].join("\r\n");
}

// Fixed Alibaba Mail endpoint with implicit TLS. Replies and credentials are never logged.
async function email(job: Job, password:string): Promise<Outcome> {
  let socket: Deno.TlsConn | undefined;
  let expired=false, submitted=false;
  const timeout=setTimeout(()=>{expired=true;try{socket?.close();}catch{}},18000);
  try {
    socket=await Deno.connectTls({hostname:"smtp.qiye.aliyun.com",port:465});
    if (expired) return {state:"retry",code:"smtp_connect_timeout"};
    const conn=socket;
    let pending="";
    const decoder=new TextDecoder(),buf=new Uint8Array(4096);
    async function exchange(line:string|null, codes:number[]) {
      if(line!==null){
        let bytes=encode(line+"\r\n");
        while(bytes.length){
          const n=await conn.write(bytes);
          if(!n)throw new Error();
          bytes=bytes.subarray(n);
        }
      }
      for(let i=0;i<64;i++){
        while(!pending.includes("\n")){
          const n=await conn.read(buf);
          if(!n || pending.length>16384) throw new Error();
          pending+=decoder.decode(buf.subarray(0,n),{stream:true});
        }
        const end=pending.indexOf("\n")+1;
        const reply=pending.slice(0,end);
        pending=pending.slice(end);
        const m=/^(\d{3})([ -])/.exec(reply);
        if(!m)throw new Error();
        if(m[2]==="-")continue;
        const code=Number(m[1]);
        if(!codes.includes(code))throw code;
        return;
      }
      throw new Error();
    }
    await exchange(null,[220]);
    await exchange("EHLO www.sycamoreagritech.com",[250]);
    await exchange("AUTH LOGIN",[334]);
    await exchange(b64(address),[334]);
    await exchange(b64(password),[235]);
    await exchange("MAIL FROM:<"+address+">",[250]);
    await exchange("RCPT TO:<"+address+">",[250,251]);
    await exchange("DATA",[354]);
    submitted=true;
    await exchange(compose(job),[250]);
    return {state:"accepted",code:"smtp_250",provider:job.reference+"@sycamoreagritech.com"};
  } catch(error){
    if(typeof error==="number")return {state:error>=400&&error<500?"retry":"failed",code:"smtp_"+error};
    return {state:submitted?"uncertain":"retry",code:"smtp_network"};
  } finally {
    clearTimeout(timeout);
    try{socket?.close();}catch{}
  }
}

async function meta(job:Job, cfg:{token:string,id:string,name:string,language:string}): Promise<Outcome> {
  try {
    const res=await fetch("https://graph.facebook.com/v25.0/"+cfg.id+"/messages",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"Authorization":"Bearer "+cfg.token,"Content-Type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",to:whatsapp,type:"template",
        template:{name:cfg.name,language:{code:cfg.language},components:[
          {type:"body",parameters:[{type:"text",text:job.reference}]}
        ]}})
    });
    const data=await res.json().catch(()=>({}));
    if(!res.ok){
      const error=Number(data?.error?.code)||res.status;
      return {state:res.status===429||res.status>=500?"retry":"failed",code:"meta_"+error};
    }
    const id=data?.messages?.[0]?.id;
    return typeof id==="string"&&id.length>0 ? {state:"accepted",code:"meta_accepted",provider:id} :
      {state:"uncertain",code:"meta_no_message_id"};
  } catch {
    return {state:"uncertain",code:"meta_network"};
  }
}

async function rpc(method:string, args:Record<string,unknown>) {
  const token=env("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(env("SUPABASE_SECRET_KEYS")||"{}").default;
  if(!token)throw new Error();
  const headers:Record<string,string>={"Content-Type":"application/json",apikey:token};
  if(!token.startsWith("sb_secret_"))headers.Authorization="Bearer "+token;
  const res=await fetch(env("SUPABASE_URL")+"/rest/v1/rpc/"+method,{
    method:"POST",headers,body:JSON.stringify(args),signal:AbortSignal.timeout(6000)
  });
  if(!res.ok)throw new Error();
  return await res.json();
}

async function handle(req:Request){
  const secret=env("SAL_NOTIFY_KEY");
  if(req.method!=="POST" || secret.length<40 || req.headers.get("x-sal-job")!==secret)
    return new Response(null,{status:403});
  const password=env("SAL_SMTP_PASSWORD");
  const cfg={token:env("SAL_WA_TOKEN"),id:env("SAL_WA_PHONE_ID"),name:env("SAL_WA_TEMPLATE"),language:env("SAL_WA_LANGUAGE")};
  const whatsappReady=!!cfg.token && /^\d{6,25}$/.test(cfg.id) && /^[a-z0-9_]{1,512}$/.test(cfg.name)
    && /^[a-z]{2,3}(_[A-Z]{2})?$/.test(cfg.language) && cfg.id!==whatsapp;
  try{
    const jobs:Job[]=await rpc("sal_claim_notifications",{p_email:!!password,p_whatsapp:whatsappReady});
    const results=await Promise.allSettled(jobs.map(async job=>{
      if(!/^SAL-[0-9A-F]{12}$/.test(job.reference))throw new Error();
      const r=job.channel==="email"?await email(job,password):await meta(job,cfg);
      const saved=await rpc("sal_record_notification",{p_lease:job.lease,p_state:r.state,p_code:r.code,p_provider:r.provider||null});
      if(saved!==true)throw new Error();
    }));
    if(results.some(r=>r.status==="rejected"))throw new Error();
    return Response.json({processed:jobs.length,emailConfigured:!!password,whatsappConfigured:whatsappReady});
  } catch {
    return new Response(null,{status:503});
  }
}
Deno.serve(handle);
