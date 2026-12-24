import { createClient } from "jsr:@supabase/supabase-js@2";
import { ticketHash, validated, table } from "./protocol.ts";
import type { Answer } from "./protocol.ts";

export async function receive(req:Request,accept:(hash:string,answer:Answer)=>Promise<boolean>) {
  const end=(status:number)=>new Response(null,{status,headers:{"Cache-Control":"no-store"}});
  if(req.method!=="POST")return end(405);
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return end(415);
  if(!req.body||Number(req.headers.get("content-length"))>8192)return end(413);
  let input;
  try {
    let n=0,s="";
    const dec=new TextDecoder("utf-8",{fatal:true});
    for await(const buf of req.body) {
      n+=buf.length;if(n>8192)return end(413);
      s+=dec.decode(buf,{stream:true});
    }
    input=JSON.parse(s+dec.decode());
  } catch {return end(400)}
  if(!input||typeof input.ticket!=="string"||!/^[a-f0-9]{64}$/.test(input.ticket)||
    Object.keys(input).sort().join()!=="text,ticket,topic")return end(400);
  const a=validated(input.topic,input.text)??{topic:"staff",text:""};
  try {
    return end(await accept(await ticketHash(input.ticket),a)?204:404);
  } catch {return end(503)}
}
if(import.meta.main) {
  const sb=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    {auth:{persistSession:false,autoRefreshToken:false}});
  Deno.serve(req=>receive(req,async (hash,a)=>{
    const {data,error}=await sb.from(table).update({answer:a.text,topic:a.topic})
      .eq("ticket_hash",hash).gt("expires_at",new Date().toISOString()).is("topic",null)
      .select("topic").maybeSingle();
    if(error)throw Error("unavailable");
    return !!data;
  }));
}
