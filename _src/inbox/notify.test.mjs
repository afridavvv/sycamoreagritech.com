// Run with Node 22.13+ from the repository root. No external services used.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";
const source=stripTypeScriptTypes(readFileSync(new URL("./notify.ts",import.meta.url),"utf8"));
const id="SAL-000000000000";
const key="a".repeat(52);
const config={SAL_NOTIFY_KEY:key,SUPABASE_SERVICE_ROLE_KEY:"mock-credential",
 SUPABASE_URL:"https://warehouse.invalid",SAL_SMTP_PASSWORD:"mock-password",
 SAL_WA_TOKEN:"mock-oauth",SAL_WA_PHONE_ID:"123456789012345",SAL_WA_TEMPLATE:"sal_enquiry",SAL_WA_LANGUAGE:"en_US"};
const request=(auth=key)=>new Request("https://ignored.invalid",{method:"POST",headers:{"x-sal-job":auth}});
function worker(overrides={},smtp=250,meta=200) {
 const values={...config,...overrides}, saved=[],commands=[],messages=[],calls=[];
 const Deno={env:{get:k=>values[k]},serve:()=>{},connectTls:async opts=>{
   assert.equal(opts.hostname,"smtp.qiye.aliyun.com");assert.equal(opts.port,465);
   const greeting=["220 OK","250-test\r\n250 AUTH LOGIN","334 Login","334 Password","235 OK","250 OK","250 OK","354 OK",smtp+" message"];
   return {async read(buf){const line=greeting.shift();if(!line||line.startsWith("0 "))return null;
     const bytes=new TextEncoder().encode(line+"\r\n");buf.set(bytes);return bytes.length;},
    async write(bytes){commands.push(new TextDecoder().decode(bytes));return bytes.length;},close(){}};
 }};
 const fetch=async(url,req)=>{
   const body=JSON.parse(req.body);calls.push(url);
   if(url.endsWith("sal_claim_notifications")){
     const jobs=["email","whatsapp"].filter(ch=>body["p_"+ch]).map(ch=>({channel:ch,lease:ch,reference:id,category:"trade",language:"pt",created:"2026-12-28T00:00:00Z"}));
     return Response.json(jobs);
   }
   if(url.endsWith("sal_record_notification")){saved.push(body);return Response.json(true);}
   if(url.startsWith("https://graph.facebook.com/")){
     messages.push(body);
     return Response.json(meta===200?{messages:[{id:"wamid.mock"}]}:{error:{code:meta}},{status:meta});
   }
   throw new Error("unexpected endpoint");
 };
 const run=new Function("Deno","fetch",source+";return handle;")(Deno,fetch);
 return {run,saved,commands,messages,calls};
}
test("private endpoint rejects unauthorised calls",async()=>{
 const w=worker();assert.equal((await w.run(request("invalid"))).status,403);assert.equal(w.calls.length,0);
});
test("no credentials means no outbound sends",async()=>{
 const w=worker({SAL_SMTP_PASSWORD:"",SAL_WA_TOKEN:""});const res=await w.run(request());
 assert.deepEqual(await res.json(),{processed:0,emailConfigured:false,whatsappConfigured:false});
 assert.equal(w.calls.length,1);assert.equal(w.commands.length,0);
});
test("independent configured channels use fixed recipients and return provider acceptance",async()=>{
 const w=worker();assert.equal((await w.run(request())).status,200);
 assert(w.commands.includes("RCPT TO:<reception@sycamoreagritech.com>\r\n"));
 assert(w.commands.at(-1).includes(id));assert.equal(w.messages[0].to,"265999947228");
 assert.deepEqual(w.messages[0].template.components[0].parameters,[{type:"text",text:id}]);
 assert.equal(w.saved.length,2);assert(w.saved.every(item=>item.p_state==="accepted"));
});
test("temporary errors and ambiguous SMTP handoff are classified separately",async()=>{
 for(const [smtp,meta,a,b] of [[451,200,"retry","accepted"],[0,429,"uncertain","retry"],[250,400,"accepted","failed"]]){
   const w=worker({},smtp,meta);assert.equal((await w.run(request())).status,200);
   const statuses=Object.fromEntries(w.saved.map(v=>[v.p_lease,v.p_state]));
   assert.deepEqual(statuses,{email:a,whatsapp:b});
 }
});
test("email works without WhatsApp credentials",async()=>{
 const w=worker({SAL_WA_TOKEN:""});assert.equal((await w.run(request())).status,200);
 assert.equal(w.saved.length,1);assert.equal(w.saved[0].p_lease,"email");
});
