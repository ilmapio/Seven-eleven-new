/* Seven Eleven: non-monetary prediction slips backed by the existing fixture calendar. */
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
      const {data,error}=await supabaseClient.from('se_a_prediction_rounds')
        .select('league,season,matchday,first_kickoff,deadline,matches,active_count,void_count')
        .eq('league','A')
        .gt('first_kickoff',new Date().toISOString()).order('first_kickoff',{ascending:true}).limit(20);
      if (token!==seq) return;
      if (error) throw error;
      const rounds=(data||[]).filter(r=>r.league==='A' && Array.isArray(r.matches) && r.matches.length>0 && r.matches.length<=10 && r.matches.length===Number(r.active_count) && r.matches.every(m=>m.id&&m.status==='scheduled'));
      const available=rounds.filter(r=>time(r.deadline)>Date.now());
      panel.replaceChildren(make('h2',type.name),make('p','Pronostici senza crediti o premi monetari.'));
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
    const limit=Math.min(type.limit,round.matches.length);
    content.append(make('p','Chiusura: '+fmt(round.deadline)+' (ora italiana).'));
    content.append(make('p',round.matches.length+' partite di Serie A valide · '+limit+' pronostici + Jolly'+(Number(round.void_count)>0?' · '+round.void_count+' partite rinviate/annullate escluse.':'')+'.'));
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
      select.required=limit===round.matches.length;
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
    const account=make('a','ACCEDI AL TUO ACCOUNT');
    account.href='#account'; account.hidden=true;
    const count=()=>fields.filter(f=>f.select.value!=='').length;
    const refresh=()=>{
      const n=count();
      counter.textContent=n+' / '+limit+' pronostici selezionati';
      submit.disabled=sending||n!==limit||(type.jolly&&!jolly.value)||time(round.deadline)<=Date.now();
      fields.forEach(({select})=>{select.disabled=sending||(!select.value&&n>=limit);});
      jolly.disabled=sending; choose.disabled=sending;
    };
    fields.forEach(({select})=>select.addEventListener('change',refresh)); jolly.addEventListener('change',refresh);
    form.append(jollyLabel,submit,status,account); content.append(form); refresh();
    form.onsubmit=async e=>{
      e.preventDefault();
      if(sending||token!==seq) return;
      if(count()!==limit || (type.jolly&&!jolly.value)) {status.textContent='Completa tutti i pronostici richiesti.';return;}
      if(time(round.deadline)<=Date.now()) {status.textContent='La giornata è chiusa.';refresh();return;}
      sending=true; refresh(); status.textContent='Invio in corso…';account.hidden=true;
      try {
        const {data:auth,error:authError}=await supabaseClient.auth.getUser();
        if(authError||!auth?.user){status.textContent='Accedi per registrare la schedina.';account.hidden=false;return;}
        const picks=Object.fromEntries(fields.filter(f=>f.select.value).map(f=>[f.id,f.select.value]));
        const payload={game:type.id,league:round.league,season:round.season,matchday:round.matchday,picks,jolly:jolly.value||null};
        const {data,error}=await supabaseClient.from('se_a_free_tickets').insert(payload).select('id').single();
        if(error) {
          if(error.code==='23505') {status.textContent='Hai già inviato una schedina per questa sfida e giornata.';return;}
          if(error.code==='P0001') {status.textContent=error.message;return;}
          throw error;
        }
        if(!data?.id) throw Error('Ricevuta mancante');
        status.textContent='Schedina registrata. Ricevuta: '+data.id+'. Nessun credito addebitato.';
      } catch {
        status.textContent='Invio non confermato. Riprova: non verrà registrato un duplicato.';
      } finally {sending=false;refresh();}
    };
  }
  async function showMyTickets() {
    if (sending) return;
    const token=++seq;
    panel.hidden=false;
    panel.replaceChildren(make('h2','I miei pronostici'),make('p','Caricamento…'));
    scroll();
    try {
      const session=await supabaseClient.auth.getUser();
      if(token!==seq) return;
      if(session.error || !session.data?.user) {
        const a=make('a','ACCEDI AL TUO ACCOUNT'); a.href='#account';
        panel.replaceChildren(make('h2','I miei pronostici'),make('p','Accedi per consultare le tue schedine.'),a);
        return;
      }
      const result=await supabaseClient.from('se_a_my_ticket_scores')
        .select('id,game,league,season,matchday,created_at,selected_count,graded_count,correct_count,details,jolly_status,score_status,countable_count,void_count,round_valid_count,round_void_count')
        .eq('league','A').order('created_at',{ascending:false}).limit(50);
      if(token!==seq) return;
      if(result.error) throw result.error;
      panel.replaceChildren(make('h2','I miei pronostici'));
      if(!(result.data||[]).length) panel.append(make('p','Non hai ancora inviato schedine.'));
      for(const ticket of result.data||[]) {
        const card=make('div'); card.className='card'; card.style.marginTop='12px';
        const type=types.find(x=>x.id===ticket.game);
        card.append(make('h3',(type?.name||ticket.game)+' — Serie '+ticket.league+' · '+ticket.matchday+'ª giornata'));
        card.append(make('p',ticket.score_status==='complete'?'Risultati definitivi':'Risultati in aggiornamento'));
        card.append(make('p',ticket.correct_count+' / '+ticket.countable_count+' pronostici validi · '+ticket.graded_count+' verificati'));
        if(Number(ticket.round_void_count)>0) card.append(make('p','Giornata ridotta: '+ticket.round_valid_count+' partite valide; '+ticket.round_void_count+' rinviate/annullate.'));
        if(Number(ticket.void_count)>0)card.append(make('p',ticket.void_count+' pronostici annullati, esclusi dal punteggio.'));
        if(type?.id==='golden-11') card.append(make('p','Punteggio massimo: '+ticket.countable_count+' + 1 Jolly (se valido).'));
        if(ticket.jolly_status!=='not_selected') card.append(make('p','Jolly: '+({correct:'corretto',incorrect:'non corretto',pending:'in attesa',void:'annullato (partita rinviata/annullata, nessun punto)'}[ticket.jolly_status]||'in attesa')));
        const details=make('details'); details.append(make('summary','Dettaglio pronostici'));
        for(const m of ticket.details||[]) {
          const hasScore=Number.isInteger(m.home_goals)&&Number.isInteger(m.away_goals);
          details.append(make('p',(m.home_team||'Partita')+' – '+(m.away_team||'')+' | Pronostico: '+m.prediction+' | '+(m.void_reason?'Annullato: escluso dal punteggio':hasScore?'Risultato: '+m.home_goals+'–'+m.away_goals:'In attesa del risultato')));
        }
        card.append(details,make('p','Ricevuta: '+ticket.id)); panel.append(card);
      }
    } catch {
      if(token!==seq)return;
      const retry=make('button','RIPROVA'); retry.type='button'; retry.onclick=showMyTickets;
      panel.replaceChildren(make('h2','I miei pronostici'),make('p','Non è stato possibile recuperare le schedine.'),retry);
    }
  }
  const history=make('button','I MIEI PRONOSTICI'); history.type='button';
  history.style.cssText='display:block;margin:16px auto;';
  history.onclick=showMyTickets; games.insertBefore(history,panel);
  // Read configured jackpots directly from the server; display does not activate cash prizes.
  const jackpotLabels=new Map();
  const currency=new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR',maximumFractionDigits:0,useGrouping:'always'});
  types.forEach((type,i)=>{
    const card=cards[i]; if(!card)return;
    const label=make('p','Jackpot: aggiornamento…');
    label.setAttribute('aria-live','polite');
    const button=card.querySelector('button');
    if(button)card.insertBefore(label,button); else card.append(label);
    jackpotLabels.set(type.id,label);
  });
  let jackpotLoading=false;
  async function loadJackpots(){
    if(jackpotLoading)return;
    jackpotLoading=true;
    try{
      const {data,error}=await supabaseClient.from('jackpot_settings')
        .select('game,current_value,weekly_increment').in('game',types.map(t=>t.id));
      if(error)throw error;
      for(const type of types){
        const label=jackpotLabels.get(type.id);if(!label)continue;
        const row=(data||[]).find(x=>x.game===type.id);
        const value=row?.current_value;
        if(value==null||!Number.isFinite(Number(value))||Number(value)<0){label.textContent='Jackpot: dato non disponibile';continue;}
        label.textContent='Jackpot configurato: '+currency.format(Number(value))+' — non attivo per premi in denaro';
      }
    } catch {for(const label of jackpotLabels.values())label.textContent='Jackpot: aggiornamento non disponibile';}
    finally{jackpotLoading=false;}
  }
  loadJackpots();
  window.addEventListener('hashchange',()=>{if(location.hash==='#games')loadJackpots();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&location.hash==='#games')loadJackpots();});
  types.forEach((type,i)=>{
    const button=cards[i]?.querySelector('button');
    if(!button) return;
    button.type='button';button.disabled=false;button.textContent='APRI SCHEDINA';
    button.onclick=()=>openTicket(type);
  });
})();
