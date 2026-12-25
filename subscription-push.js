/* Seven Eleven: opt-in, per-device admin push. No automatic credit changes. */
(() => {
 'use strict';
 const client=typeof supabaseClient!=='undefined'?supabaseClient:null;
 const panel=document.getElementById('se-push-settings');
 if(!client||!panel)return;
 const enable=document.getElementById('se-push-enable'),test=document.getElementById('se-push-test'),disable=document.getElementById('se-push-disable'),status=document.getElementById('se-push-status');
 let admin=false,registered=false,current=null,busy=false,generation=0;
 const supported=()=>window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 const message=t=>{status.textContent=t;};
 function paint(){
  panel.hidden=!admin;
  enable.hidden=registered;
  test.hidden=!registered;
  disable.hidden=!registered&&!current;
  enable.disabled=busy||!supported();test.disabled=busy;disable.disabled=busy;
 }
 async function call(body){
  const response=await client.functions.invoke('se-subscription-push',{body});
  if(response.error)throw response.error;
  if(response.data?.error)throw Error(response.data.error);
  return response.data;
 }
 function decodeKey(key){
  const base=(key+'='.repeat((4-key.length%4)%4)).replaceAll('-','+').replaceAll('_','/');
  return Uint8Array.from(atob(base),c=>c.charCodeAt(0));
 }
 async function registration(){
  await navigator.serviceWorker.register('/sw.js',{scope:'/'});
  return Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('service_worker_timeout')),12000))]);
 }
 async function inspect(){
  const token=++generation;
  try{
   const {data,error}=await client.auth.getUser();
   if(token!==generation)return;
   admin=!error&&data.user?.app_metadata?.role==='admin';
   if(!admin){registered=false;current=null;paint();return;}
   if(!supported()){paint();message('Apri Seven Eleven con Chrome su Android: questo browser non supporta le notifiche push.');return;}
   const reg=await navigator.serviceWorker.getRegistration('/');
   const subscription=reg?await reg.pushManager.getSubscription():null;
   if(token!==generation)return;
   current=subscription;registered=false;
   if(current){const r=await call({action:'status',endpoint:current.endpoint});if(token!==generation)return;registered=!!r.registered;}
   if(Notification.permission==='denied')message('Notifiche bloccate. Abilitale nelle impostazioni del sito del tuo browser, poi aggiorna la pagina.');
   else message(registered?'Notifiche attive su questo dispositivo. Puoi inviare una prova.':'Premi Attiva notifiche push per collegare questo telefono.');
   paint();
  }catch{if(token===generation&&admin){paint();message('Impossibile verificare lo stato delle notifiche. Riprova.');}}
 }
 enable.addEventListener('click',async()=>{
  if(!admin||busy||!supported())return;
  busy=true;paint();
  try{
   // Request permission in the direct click gesture, before doing any network work.
   const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
   if(permission!=='granted'){message('Permesso non concesso. Consenti le notifiche nelle impostazioni del browser, poi riprova.');return;}
   message('Collegamento del telefono…');
   const {publicKey}=await call({action:'publicKey'});
   if(typeof publicKey!=='string')throw Error('missing_public_key');
   const reg=await registration(),key=decodeKey(publicKey);
   current=await reg.pushManager.getSubscription();
   if(current){
    const old=current.options?.applicationServerKey;
    if(old){const a=new Uint8Array(old);if(a.length!==key.length||a.some((x,i)=>x!==key[i])){await current.unsubscribe();current=null;}}
   }
   if(!current)current=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   const result=await call({action:'register',subscription:current.toJSON()});
   if(!result.registered)throw Error('register_failed');
   registered=true;message('Telefono collegato. Premi INVIA NOTIFICA DI PROVA per verificare la ricezione.');
  }catch{message('Attivazione non riuscita. Controlla che le notifiche siano consentite e riprova da Chrome.');}
  finally{busy=false;paint();}
 });
 test.addEventListener('click',async()=>{
  if(!admin||busy||!registered||!current)return;
  busy=true;paint();message('Invio notifica di prova…');
  try{const r=await call({action:'test',endpoint:current.endpoint});message(r.accepted?'Notifica di prova accettata dal servizio push. Controlla il telefono.':'Invio non confermato.');}
  catch{message('Notifica di prova non inviata. Disattiva e riattiva le notifiche se necessario.');}
  finally{busy=false;paint();}
 });
 disable.addEventListener('click',async()=>{
  if(!admin||busy||!current)return;
  busy=true;paint();
  try{await call({action:'unregister',endpoint:current.endpoint});await current.unsubscribe();current=null;registered=false;message('Notifiche disattivate su questo dispositivo.');}
  catch{message('Disattivazione non riuscita. Riprova.');}
  finally{busy=false;paint();}
 });
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||!session){++generation;admin=false;registered=false;current=null;paint();}
  if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='USER_UPDATED')setTimeout(inspect,0);
 });
 setTimeout(inspect,0);
})();