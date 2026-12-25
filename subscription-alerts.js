/* Seven Eleven: admin-only pending subscription alerts; no credit writes. */
(() => {
  'use strict';
  const client=typeof supabaseClient!=='undefined'?supabaseClient:null;
  const adminSection=document.getElementById('admin');
  const chatToggle=document.getElementById('liveChatToggle');
  const chatBox=chatToggle?.parentElement;
  const chatPanel=document.getElementById('liveChatPanel');
  // Never leave administration controls floating above public pages.
  if(chatBox)chatBox.hidden=true;
  if(!client||!adminSection)return;
  const toolbar=document.createElement('div');
  toolbar.id='se-admin-notification-controls';
  toolbar.style.cssText='display:flex;flex-wrap:wrap;align-items:flex-start;gap:12px;margin:12px 0 20px;max-width:100%;';
  const heading=adminSection.querySelector('h2');
  if(heading)heading.after(toolbar);else adminSection.prepend(toolbar);
  if(chatBox){
    chatBox.style.cssText='position:static;max-width:100%;font:16px sans-serif;';
    if(chatPanel)chatPanel.style.maxWidth='100%';
  }
  const panel=document.createElement('aside');
  panel.id='se-subscription-alert';
  panel.hidden=true;
  panel.setAttribute('aria-label','Avvisi abbonamenti amministratore');
  panel.style.cssText='position:static;max-width:min(100%,310px);background:#161616;color:white;padding:8px;border:1px solid #d4af37;border-radius:10px;box-shadow:0 3px 14px #0008;';
  const bell=document.createElement('button');
  bell.type='button';bell.textContent='🔔';
  bell.style.cssText='display:block;width:100%;min-width:44px;min-height:44px;padding:8px;background:#333;color:#fff;border:1px solid #777;border-radius:7px;font-size:18px;line-height:1.2;';
  bell.setAttribute('aria-label','Apri notifiche amministratore');
  bell.setAttribute('aria-controls','se-subscription-alert-details');
  bell.setAttribute('aria-expanded','false');
  const details=document.createElement('div');
  details.id='se-subscription-alert-details';
  details.hidden=true;
  const summary=document.createElement('button');
  summary.type='button';
  summary.style.cssText='display:block;width:100%;margin:0 0 6px;padding:10px;border-radius:7px;background:#333;color:#fff;text-align:left;';
  summary.setAttribute('aria-live','polite');
  const sound=document.createElement('button');
  sound.type='button';sound.textContent='ATTIVA ALLARME SONORO';
  sound.style.cssText='display:block;width:100%;margin:0;padding:7px;background:#292929;color:#fff;border:1px solid #777;border-radius:6px;font-size:12px;';
  const information=document.createElement('p');
  information.style.cssText='font-size:11px;margin:6px 0 0;line-height:1.25;';
  information.textContent='Controllo automatico ogni 12 secondi.';
  details.append(summary,sound,information);
  panel.append(bell,details);
  function setExpanded(expanded){
    details.hidden=!expanded;
    bell.setAttribute('aria-expanded',String(expanded));
    bell.setAttribute('aria-label',expanded?'Chiudi notifiche amministratore':'Apri notifiche amministratore');
    bell.style.marginBottom=expanded?'6px':'0';
  }
  bell.addEventListener('click',()=>{if(administrator)setExpanded(details.hidden);});
  document.addEventListener('pointerdown',event=>{
    if(administrator&&!details.hidden&&!panel.contains(event.target))setExpanded(false);
  },true);
  document.addEventListener('click',event=>{
    if(administrator&&!details.hidden&&!panel.contains(event.target))setExpanded(false);
  },true);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&administrator&&!details.hidden)setExpanded(false);
  });
  toolbar.append(panel);
  if(chatBox)toolbar.append(chatBox);
  const adminList=()=>document.getElementById('adminSubscriptionList');
  const load=()=>document.getElementById('loadSubscriptions');
  let activeUser=null,administrator=false,busy=false,generation=0,lastIds=null,lastCount=null,context=null,soundEnabled=false;
  function paint(count,error=false){
    summary.textContent=error?'⚠️ AVVISI NON DISPONIBILI':count===null?'RICHIESTE · CONTROLLO…':count===0?'ABBONAMENTI · 0 RICHIESTE':('🔔 '+count+' '+(count===1?'RICHIESTA IN ATTESA':'RICHIESTE IN ATTESA'));
    bell.textContent=error?'🔔 !':count>0?'🔔 '+count:'🔔';
    bell.style.background=error?'#975b13':count>0?'#b91c1c':'#333';
    summary.style.background=error?'#975b13':count>0?'#b91c1c':'#333';
    panel.style.borderColor=error?'#efb458':count>0?'#ff6464':'#d4af37';
    const link=document.getElementById('adminLink');
    if(link)link.textContent=count>0?'Amministratore · '+count+' in attesa':'Amministratore';
  }
  function audioLabel(){
    const working=soundEnabled&&context?.state==='running';
    sound.textContent=working?'DISATTIVA ALLARME SONORO':'ATTIVA ALLARME SONORO';
    sound.setAttribute('aria-pressed',String(!!working));
    information.textContent=working?'Allarme attivo mentre il sito è aperto.':'Premi per abilitare il suono. Controllo ogni 12 secondi.';
  }
  function beep(){
    if(!soundEnabled||!context||context.state!=='running'){audioLabel();return false;}
    try{
      const t=context.currentTime;
      for(const offset of [0,.28]){
        const osc=context.createOscillator(),gain=context.createGain();
        osc.type='sine';osc.frequency.value=780;
        gain.gain.setValueAtTime(0,t+offset);
        gain.gain.linearRampToValueAtTime(.12,t+offset+.025);
        gain.gain.exponentialRampToValueAtTime(.001,t+offset+.19);
        osc.connect(gain);gain.connect(context.destination);
        osc.start(t+offset);osc.stop(t+offset+.20);
      }
      return true;
    }catch{audioLabel();return false;}
  }
  sound.addEventListener('click',async()=>{
    if(!administrator)return;
    if(soundEnabled&&context?.state==='running'){soundEnabled=false;audioLabel();return;}
    try{
      const AudioContextCtor=window.AudioContext||window.webkitAudioContext;
      if(!AudioContextCtor)throw Error('Audio non supportato');
      if(!context||context.state==='closed')context=new AudioContextCtor();
      await context.resume();
      if(!administrator)return;
      soundEnabled=context.state==='running';
      audioLabel();if(!beep())information.textContent='Suono non disponibile; verifica volume e permessi del browser.';
    }catch{soundEnabled=false;audioLabel();information.textContent='Suono non disponibile; l’avviso visivo rimane attivo.';}
  });
  function reset(){
    administrator=false;activeUser=null;lastIds=null;lastCount=null;soundEnabled=false;panel.hidden=true;if(chatBox)chatBox.hidden=true;if(chatPanel)chatPanel.hidden=true;setExpanded(false);bell.textContent='🔔';bell.style.background='#333';audioLabel();
    const link=document.getElementById('adminLink');if(link)link.textContent='Amministratore';
  }
  function refreshList(){
    const button=load(),list=adminList();
    if(button&&list&&!button.disabled&&!list.querySelector('button:disabled'))button.click();
  }
  async function poll(force=false){
    if(busy||(!force&&!administrator))return;
    busy=true;const token=generation;
    try{
      const {data:auth,error:authError}=await client.auth.getUser();
      if(token!==generation)return;
      if(authError||!auth?.user||auth.user.app_metadata?.role!=='admin'){reset();return;}
      if(activeUser!==auth.user.id){lastIds=null;lastCount=null;soundEnabled=false;activeUser=auth.user.id;setExpanded(false);}
      administrator=true;panel.hidden=false;if(chatBox)chatBox.hidden=false;audioLabel();
      const {data,count,error}=await client.from('subscriptions').select('id,created_at',{count:'exact'}).eq('status','pending').order('created_at',{ascending:false}).limit(100);
      if(token!==generation||!administrator)return;
      if(error)throw error;
      const ids=new Set((data||[]).map(row=>row.id));
      const total=typeof count==='number'?count:ids.size;
      const first=lastIds===null;
      const arrived=!first&&(total>lastCount||[...ids].some(id=>!lastIds.has(id)));
      const changed=first||total!==lastCount||[...ids].some(id=>!lastIds.has(id));
      lastIds=ids;lastCount=total;paint(total);
      if(arrived)beep();
      if(changed&&location.hash==='#admin')refreshList();
    }catch{
      if(token===generation&&administrator)paint(lastCount,true);
    }finally{
      busy=false;
      if(token!==generation)setTimeout(()=>poll(true),0);
    }
  }
  summary.addEventListener('click',()=>{
    if(!administrator)return;
    window.go?.('admin');refreshList();poll();
  });
  window.addEventListener('hashchange',()=>{if(location.hash!=='#admin'){setExpanded(false);if(chatPanel)chatPanel.hidden=true;}else if(administrator){refreshList();poll();}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll(true);});
  window.addEventListener('online',()=>poll(true));
  window.addEventListener('se-subscriptions-updated',()=>poll());
  client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||session?.user?.id!==activeUser){
      ++generation;reset();
    }
    setTimeout(()=>poll(true),0);
  });
  setInterval(()=>poll(),12000);
  setTimeout(()=>poll(true),0);
})();
