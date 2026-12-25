/* Seven Eleven: prediction slips with server-side, atomic credit debits. */
(() => {
  'use strict';
  const games = document.getElementById('games');
  if (!games) return;
  const cards = [...games.querySelectorAll('.grid > .card')];
  const types = [
    { id: 'golden-11', name: 'GOLDEN ELEVEN', limit: 10, exact: false, jolly: false },
    { id: 'magic-seven', name: 'MAGIC SEVEN', limit: 6, exact: false, jolly: true },
    { id: 'super-3', name: 'SUPER 3', limit: 3, exact: true, jolly: true }
  ];
  const ticketCost = (type, jolly) => type.id==='golden-11' ? (jolly ? 2 : 1) : type.id==='magic-seven' ? 7 : 3;
  const creditLabel = n => n+' '+(n===1?'credito':'crediti');
  const panel = document.createElement('div');
  panel.className = 'card';
  panel.id = 'se-ticket-panel';
  panel.hidden = true;
  games.append(panel);
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const time = value => Date.parse(String(value).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  const fmt = value => new Intl.DateTimeFormat('it-IT', { timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short' }).format(new Date(time(value)));
  const titleOf = r => 'Serie ' + r.league + ' · ' + r.matchday + 'ª giornata';
  const scroll = () => panel.scrollIntoView({block:'start',behavior:'smooth'});
  let seq = 0;
  let sending = false;
  // Retain a unique request token until the server confirms the receipt.
  const pendingRequests=new Map();
  const pendingKey=(user,type,round)=>['se-ticket-request',user,type.id,round.league,round.season,round.matchday].join(':');
  const remember=(key,value)=>{pendingRequests.set(key,value);try{sessionStorage.setItem(key,JSON.stringify(value));}catch(_){}};
  const recall=key=>{if(pendingRequests.has(key))return pendingRequests.get(key);try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch(_){return null;}};
  const forget=key=>{pendingRequests.delete(key);try{sessionStorage.removeItem(key);}catch(_){}};
  function showError(text, type) {
    panel.replaceChildren(make('p',text));
    const retry=make('button','RIPROVA');
    retry.type='button';
    retry.onclick=()=>openTicket(type);
    panel.append(retry);
  }
  async function openTicket(type) {
    if (sending) return;
    const token=++seq;
    panel.hidden=false;
    panel.replaceChildren(make('h2',type.name),make('p','Caricamento calendario…'));
    scroll();
    try {
      if (typeof supabaseClient==='undefined' || !supabaseClient) throw Error('Connessione non disponibile.');
      const {data,error}=await supabaseClient.from('se_prediction_rounds')
        .select('league,season,matchday,first_kickoff,deadline,matches')
        .gt('first_kickoff',new Date().toISOString()).order('first_kickoff',{ascending:true}).limit(20);
      if (token!==seq) return;
      if (error) throw error;
      const rounds=(data||[]).filter(r=>Array.isArray(r.matches)&&r.matches.length===10&&r.matches.every(m=>m.id&&m.status==='scheduled'));
      const available=rounds.filter(r=>time(r.deadline)>Date.now());
      panel.replaceChildren(make('h2',type.name),make('p',type.id==='golden-11'?'Costo: 1 credito senza Jolly, 2 crediti con Jolly.':'Costo: '+creditLabel(ticketCost(type,false))+'.'));
      if (rounds[0] && time(rounds[0].deadline)<=Date.now()) {
        panel.append(make('p',titleOf(rounds[0])+': iscrizioni chiuse.'));
      }
      if (!available.length) {
        panel.append(make('p','Nessuna giornata aperta nel calendario. Riprova dopo il prossimo aggiornamento.'));
        const retry=make('button','AGGIORNA CALENDARIO'); retry.type='button'; retry.onclick=()=>openTicket(type); panel.append(retry); return;
      }
      const roundLabel=make('label','Giornata ');
      const choose=make('select');
      for (let i=0;i<available.length;i++) choose.add(new Option(titleOf(available[i])+' · '+fmt(available[i].first_kickoff),String(i)));
      roundLabel.append(choose);
      panel.append(roundLabel);
      const content=make('div');
      panel.append(content);
      choose.onchange=()=>renderRound(type,available[Number(choose.value)],content,choose,token);
      renderRound(type,available[0],content,choose,token);
    } catch (e) {
      if (token===seq) showError('Calendario non disponibile. Riprova.',type);
    }
  }
  function renderRound(type, round, content, choose, token) {
    content.replaceChildren();
    content.append(make('p','Chiusura: '+fmt(round.deadline)+' (ora italiana).'));
    const form=make('form');
    const counter=make('p');
    counter.setAttribute('aria-live','polite');
    form.append(counter);
    const fields=[];
    for (const match of round.matches) {
      const row=make('label');
      row.style.cssText='display:block;margin:10px 0;text-align:left;';
      row.append(make('span',match.home_team+' – '+match.away_team+' · '+fmt(match.kickoff_at)));
      const select=make('select');
      select.setAttribute('aria-label',match.home_team+' – '+match.away_team);
      select.add(new Option('Seleziona',''));
      if (type.exact) {
        for(let a=0;a<=4;a++) for(let b=0;b<=4;b++) select.add(new Option(a+'-'+b,a+'-'+b));
        select.add(new Option('Altro','Altro'));
      } else {
        for(const v of ['1','X','2']) select.add(new Option(v,v));
      }
      select.required=type.limit===10;
      row.append(select);
      fields.push({id:match.id,select});
      form.append(row);
    }
    const jollyLabel=make('label','Jolly: partita con più reti'+(type.jolly?' (obbligatorio)':' (facoltativo)'));
    const jolly=make('select');
    jolly.add(new Option('Seleziona Jolly',''));
    for(const match of round.matches) jolly.add(new Option(match.home_team+' – '+match.away_team,match.id));
    jolly.required=type.jolly;
    jollyLabel.append(jolly);
    const submit=make('button','INVIA SCHEDINA');
    submit.type='submit';
    const status=make('p');
    status.setAttribute('role','status');
    const newTicket=make('button','NUOVA SCHEDINA');newTicket.type='button';newTicket.hidden=true;
    let pending=null,confirmed=false;
    newTicket.onclick=()=>{if(!sending&&confirmed&&token===seq)renderRound(type,round,content,choose,token);};
    const account=make('a','ACCEDI AL TUO ACCOUNT');
    account.href='#account'; account.hidden=true;
    const count=()=>fields.filter(f=>f.select.value!=='').length;
    const refresh=()=>{
      const n=count();
      counter.textContent=n+' / '+type.limit+' pronostici selezionati';
      submit.textContent=confirmed?'SCHEDINA REGISTRATA':pending?'VERIFICA / RIPROVA INVIO':'INVIA SCHEDINA · '+creditLabel(ticketCost(type,!!jolly.value));
      submit.disabled=sending||confirmed||(!pending&&(n!==type.limit||(type.jolly&&!jolly.value)||time(round.deadline)<=Date.now()));
      fields.forEach(({select})=>{select.disabled=sending||confirmed||!!pending||(!select.value&&n>=type.limit);});
      jolly.disabled=sending||confirmed||!!pending; choose.disabled=sending||!!pending;
      newTicket.hidden=!confirmed;newTicket.disabled=sending;
    };
    fields.forEach(({select})=>select.addEventListener('change',refresh)); jolly.addEventListener('change',refresh);
    form.append(jollyLabel,submit,status,newTicket,account); content.append(form); refresh();
    form.onsubmit=async e=>{
      e.preventDefault();
      if(sending||confirmed||token!==seq) return;
      if(!pending&&(count()!==type.limit || (type.jolly&&!jolly.value))) {status.textContent='Completa tutti i pronostici richiesti.';return;}
      if(!pending&&time(round.deadline)<=Date.now()) {status.textContent='La giornata è chiusa.';refresh();return;}
      sending=true; refresh(); status.textContent='Invio in corso…';account.hidden=true;
      try {
        const {data:auth,error:authError}=await supabaseClient.auth.getUser();
        if(authError||!auth?.user){status.textContent='Accedi per registrare la schedina.';account.hidden=false;return;}
        const key=pendingKey(auth.user.id,type,round);
        if(pending&&pending.user!==auth.user.id)pending=null;
        const picks=Object.fromEntries(fields.filter(f=>f.select.value).map(f=>[f.id,f.select.value]));
        const current={game:type.id,league:round.league,season:round.season,matchday:round.matchday,picks,jolly:jolly.value||null};
        if(!pending){
          const saved=recall(key);
          if(saved&&saved.user===auth.user.id&&typeof saved.requestId==='string'&&saved.payload?.client_request_id===saved.requestId&&saved.payload.game===type.id&&saved.payload.league===round.league&&saved.payload.season===round.season&&saved.payload.matchday===round.matchday){
            pending=saved;
          }else{
            const requestId=crypto.randomUUID();
            pending={user:auth.user.id,requestId,payload:{...current,client_request_id:requestId}};
            remember(key,pending);
          }
        }
        const restore=()=>{
          fields.forEach(f=>{f.select.value=pending.payload.picks[f.id]||'';});
          jolly.value=pending.payload.jolly||'';
        };
        const receipt=async()=>{
          const {data,error}=await supabaseClient.from('free_sport_tickets').select('id').eq('user_id',auth.user.id).eq('client_request_id',pending.requestId).maybeSingle();
          if(error)throw error;
          return data;
        };
        const complete=async data=>{
          if(!data?.id)throw Error('Ricevuta mancante');
          restore();
          const cost=ticketCost(type,!!pending.payload.jolly);
          forget(key);pending=null;confirmed=true;
          status.textContent='Schedina registrata. Costo addebitato: '+creditLabel(cost)+'. Ricevuta: '+data.id+'.';
          if(typeof loadWallet==='function') { try { await loadWallet({user:auth.user}); } catch (_) {} }
        };
        // A retry first looks for this exact request, never starts a second debit.
        const existing=await receipt();
        if(existing){await complete(existing);return;}
        if(time(round.deadline)<=Date.now()){forget(key);pending=null;status.textContent='La giornata è chiusa; nessuna ricevuta per questo invio.';return;}
        const same=Object.keys(current.picks).length===Object.keys(pending.payload.picks).length&&Object.entries(current.picks).every(([k,v])=>pending.payload.picks[k]===v)&&current.jolly===pending.payload.jolly;
        if(!same){restore();status.textContent='Pronostici del precedente invio ripristinati. Premi VERIFICA / RIPROVA INVIO per completare quella schedina.';return;}
        const {data,error}=await supabaseClient.from('free_sport_tickets').insert(pending.payload).select('id').single();
        if(error) {
          if(error.code==='23505') {const found=await receipt();if(found){await complete(found);return;}throw error;}
          if(error.code==='P0001') {forget(key);pending=null;status.textContent=error.message;return;}
          throw error;
        }
        await complete(data);
      } catch {
        status.textContent='Invio non confermato. Premi VERIFICA / RIPROVA INVIO per recuperare la stessa richiesta senza un secondo addebito.';
      } finally {sending=false;refresh();}
    };
  }
  types.forEach((type,i)=>{
    const button=cards[i]?.querySelector('button');
    if(!button) return;
    button.type='button';button.disabled=false;button.textContent='APRI SCHEDINA';
    button.onclick=()=>openTicket(type);
    const price=make('p',type.id==='golden-11'?'1 credito · 2 con Jolly':creditLabel(ticketCost(type,false)));
    button.before(price);
  });
})();
