import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import postgres from "npm:postgres@3.4.7";
import webpush from "npm:web-push@3.6.7";
const sql=postgres(Deno.env.get("SUPABASE_DB_URL")!,{max:1,prepare:false,idle_timeout:5,connect_timeout:10});
const allowedOrigins=new Set(["https://www.7elevensport.com","https://7elevensport.com"]);
const plans:Record<string,[string,number]>={daily:["Giornaliero",10],monthly:["Mensile",30],quarterly:["Trimestrale",60],semiannual:["Semestrale",80],annual:["Annuale",250],premium:["Premium",500],platinum:["Platinum",1000]};
async function secrets(){
 const rows=await sql`select name,decrypted_secret from vault.decrypted_secrets where name in ('se_push_vapid_public','se_push_vapid_private','se_push_dispatch_token')`;
 return Object.fromEntries(rows.map(r=>[r.name,r.decrypted_secret]));
}
function response(data:unknown,status:number,origin:string|null){
 const headers:Record<string,string>={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
 if(origin&&allowedOrigins.has(origin)){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Headers"]="authorization, apikey, content-type, x-client-info";headers["Access-Control-Allow-Methods"]="POST, OPTIONS";}
 return new Response(JSON.stringify(data),{status,headers});
}
function isEndpoint(value:unknown):value is string{
 if(typeof value!=="string"||value.length>2048)return false;
 try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&(u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com"||u.hostname==="web.push.apple.com"||u.hostname.endsWith(".push.apple.com")||u.hostname.endsWith(".notify.windows.com"));}catch{return false;}
}
function keyLength(value:unknown,len:number){
 if(typeof value!=="string"||!/^[a-zA-Z0-9_-]+$/.test(value))return false;
 try{return atob(value.replaceAll("-","+").replaceAll("_","/")+"=".repeat((4-value.length%4)%4)).length===len;}catch{return false;}
}
async function authenticate(req:Request){
 const header=req.headers.get("authorization");
 if(!header?.startsWith("Bearer "))return null;
 const key=Deno.env.get("SUPABASE_ANON_KEY")||JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}").default;
 if(!key)return null;
 const res=await fetch(Deno.env.get("SUPABASE_URL")+"/auth/v1/user",{headers:{authorization:header,apikey:key}});
 if(!res.ok)return null;
 const user=await res.json();
 return user?.app_metadata?.role==="admin"?user:null;
}
function safeEqual(a:string,b:string){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
async function deliver(device:any,payload:any,keys:Record<string,string>){
 if(!isEndpoint(device.endpoint))throw new Error("invalid_endpoint");
 await webpush.sendNotification({endpoint:device.endpoint,keys:{p256dh:device.p256dh,auth:device.auth_key}},JSON.stringify(payload),{TTL:3600,urgency:"high",timeout:6000,vapidDetails:{subject:"https://www.7elevensport.com",publicKey:keys.se_push_vapid_public,privateKey:keys.se_push_vapid_private}});
}
async function dispatch(keys:Record<string,string>){
 const jobs=await sql`
 WITH picked AS (
  SELECT j.id FROM private.se_push_jobs j
  JOIN private.se_push_devices d ON d.id=j.device_id JOIN auth.users u ON u.id=d.user_id
  WHERE j.sent_at IS NULL AND j.attempts<8 AND j.next_attempt_at<=now()
  AND (j.lease_until IS NULL OR j.lease_until<=now()) AND j.created_at>now()-interval '24 hours'
  AND u.raw_app_meta_data->>'role'='admin'
  ORDER BY j.created_at LIMIT 12 FOR UPDATE OF j SKIP LOCKED
 ), claimed AS (
  UPDATE private.se_push_jobs j SET lease_until=now()+interval '2 minutes',attempts=j.attempts+1
  FROM picked WHERE j.id=picked.id RETURNING j.*
 )
 SELECT c.id,c.subscription_id,c.device_id,c.attempts,d.endpoint,d.p256dh,d.auth_key,s.plan,s.user_id,
 coalesce(nullif(trim(p.full_name),''),nullif(trim(p.username),''),'Cliente') as customer
 FROM claimed c JOIN private.se_push_devices d ON d.id=c.device_id
 JOIN public.subscriptions s ON s.id=c.subscription_id LEFT JOIN public.profiles p ON p.id=s.user_id`;
 let sent=0,failed=0;
 await Promise.all(jobs.map(async job=>{
  try{
   const plan=plans[job.plan]||[job.plan,0];
   const customer=String(job.customer).slice(0,65);
   await deliver(job,{title:"Seven Eleven · Nuova richiesta",body:customer+" — "+plan[0]+" · €"+plan[1]+". Pagamento da verificare.",tag:"se-sub-"+job.subscription_id,url:"/#admin"},keys);
   await sql`update private.se_push_jobs set sent_at=now(),lease_until=null,last_error=null where id=${job.id}`;
   sent++;
  }catch(e:any){
   const code=Number(e?.statusCode);
   if(code===404||code===410){await sql`delete from private.se_push_devices where id=${job.device_id}`;}
   else{await sql`update private.se_push_jobs set lease_until=null,next_attempt_at=now()+make_interval(mins=>least(60,attempts*2)),last_error=${Number.isInteger(code)?'provider_'+code:'send_failed'} where id=${job.id}`;}
   failed++;
  }
 }));
 return {claimed:jobs.length,sent,failed};
}
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin");
 if(origin&&!allowedOrigins.has(origin))return response({error:"origin_not_allowed"},403,null);
 if(req.method==="OPTIONS")return response({},200,origin);
 if(req.method!=="POST")return response({error:"method_not_allowed"},405,origin);
 try{
  const body=await req.json();
  if(body.action==="dispatch"){
   const supplied=req.headers.get("x-se-push-token")||"";
   if(supplied.length!==64)return response({error:"unauthorized"},401,origin);
   const keys=await secrets();
   if(!keys.se_push_dispatch_token||!safeEqual(supplied,keys.se_push_dispatch_token))return response({error:"unauthorized"},401,origin);
   return response(await dispatch(keys),200,origin);
  }
  const user=await authenticate(req);
  if(!user)return response({error:"admin_required"},403,origin);
  if(body.action==="publicKey"){const keys=await secrets();return response({publicKey:keys.se_push_vapid_public},200,origin);}
  if(body.action==="register"){
   const s=body.subscription;
   if(!s||!isEndpoint(s.endpoint)||!keyLength(s.keys?.p256dh,65)||!keyLength(s.keys?.auth,16))return response({error:"invalid_subscription"},400,origin);
   const saved=await sql`insert into private.se_push_devices(user_id,endpoint,p256dh,auth_key) values(${user.id},${s.endpoint},${s.keys.p256dh},${s.keys.auth}) on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now() where private.se_push_devices.user_id=excluded.user_id returning id`;
   if(!saved.length)return response({error:"device_owned_by_another_admin"},409,origin);
   return response({registered:true},200,origin);
  }
  if(body.action==="status"||body.action==="test"||body.action==="unregister"){
   if(!isEndpoint(body.endpoint))return response({error:"invalid_endpoint"},400,origin);
   if(body.action==="unregister"){await sql`delete from private.se_push_devices where user_id=${user.id} and endpoint=${body.endpoint}`;return response({unregistered:true},200,origin);}
   const [device]=await sql`select id,endpoint,p256dh,auth_key from private.se_push_devices where user_id=${user.id} and endpoint=${body.endpoint}`;
   if(body.action==="status")return response({registered:!!device},200,origin);
   if(!device)return response({error:"device_not_registered"},404,origin);
   const keys=await secrets();
   try{await deliver(device,{title:"Seven Eleven · Notifica di prova",body:"Il telefono è collegato alle richieste di abbonamento.",tag:"se-push-test",url:"/#admin"},keys);return response({accepted:true},200,origin);}
   catch(e:any){if(e?.statusCode===404||e?.statusCode===410){await sql`delete from private.se_push_devices where id=${device.id}`;return response({error:"device_expired"},410,origin);}return response({error:"push_provider_error"},502,origin);}
  }
  return response({error:"unknown_action"},400,origin);
 }catch{return response({error:"operation_failed"},500,origin);}
});