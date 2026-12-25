export function scorePredictions(predictions, matches) {
 const byId = new Map(matches.map(m => [String(m.id),m]));
 if(byId.size!==matches.length) throw new Error('Calendario con partite duplicate');
 const seen = new Set();
 let correct=0, pending=0;
 for(const p of predictions){
 if(!p || p.id==null) throw new Error('Pronostico non valido');
 const id=String(p.id);
 if(seen.has(id)) throw new Error('Partita duplicata');
 seen.add(id);
 const m=byId.get(id);
 if(!m || !m.final || m.homeScore==null || m.awayScore==null){pending++;continue;}
 const h=Number(m.homeScore), a=Number(m.awayScore);
 if(!Number.isInteger(h)||!Number.isInteger(a)||h<0||a<0){pending++;continue;}
 const outcome=h>a?'1':h<a?'2':'X';
 const exact=h>4||a>4?'Altro':h+'-'+a;
 if(p.type==='exact'?p.value===exact:p.value===outcome)correct++;
 }
 return {correct,pending,total:predictions.length};
}
export function evaluateJolly(id,matches){
 if(!matches.length||matches.some(m=>!m.final||m.homeScore==null||m.awayScore==null||!Number.isInteger(Number(m.homeScore))||!Number.isInteger(Number(m.awayScore))||Number(m.homeScore)<0||Number(m.awayScore)<0))return null;
 const totals=matches.map(m=>({id:String(m.id),goals:Number(m.homeScore)+Number(m.awayScore)}));
 return totals.some(m=>m.id===String(id)&&m.goals===Math.max(...totals.map(t=>t.goals)));
}
export function golden11BasePrize(score){
 if(score.total!==10||score.pending!==0)return null;
 return {credits:score.correct===10?250:0,ebook:false};
}

export function prizeTier(game, score, jollyCorrect) {
 const required = game==='golden-11'?10:game==='magic-seven'?6:0;
 if (!required || !score || score.total!==required) return 'none';
 if (score.pending!==0 || typeof jollyCorrect!=='boolean') return 'pending';
 if (score.correct!==required) return 'none';
 return jollyCorrect?'jackpot':'ordinary';
}
