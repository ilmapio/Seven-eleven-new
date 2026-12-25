const isVoid = m => !!m && (m.status==='postponed'||m.status==='cancelled'||m.void_reason==='postponed'||m.void_reason==='cancelled');
export function scorePredictions(predictions, matches) {
 const byId = new Map(matches.map(m => [String(m.id),m]));
 if(byId.size!==matches.length) throw new Error('Calendario con partite duplicate');
 const seen = new Set();
 let correct=0, pending=0, voidCount=0;
 for(const p of predictions){
 if(!p || p.id==null) throw new Error('Pronostico non valido');
 const id=String(p.id);
 if(seen.has(id)) throw new Error('Partita duplicata');
 seen.add(id);
 const m=byId.get(id);
 if(isVoid(m)){voidCount++;continue;}
 if(!m || !m.final || m.homeScore==null || m.awayScore==null){pending++;continue;}
 const h=Number(m.homeScore), a=Number(m.awayScore);
 if(!Number.isInteger(h)||!Number.isInteger(a)||h<0||a<0){pending++;continue;}
 const outcome=h>a?'1':h<a?'2':'X';
 const exact=h>4||a>4?'Altro':h+'-'+a;
 if(p.type==='exact'?p.value===exact:p.value===outcome)correct++;
 }
 return {correct,pending,total:predictions.length-voidCount,voidCount};
}
export function evaluateJolly(id,matches){
 if(matches.some(m=>String(m.id)===String(id)&&isVoid(m))) return false;
 matches=matches.filter(m=>!isVoid(m));
 if(!matches.length||matches.some(m=>!m.final||m.homeScore==null||m.awayScore==null||!Number.isInteger(Number(m.homeScore))||!Number.isInteger(Number(m.awayScore))||Number(m.homeScore)<0||Number(m.awayScore)<0))return null;
 const totals=matches.map(m=>({id:String(m.id),goals:Number(m.homeScore)+Number(m.awayScore)}));
 return totals.some(m=>m.id===String(id)&&m.goals===Math.max(...totals.map(t=>t.goals)));
}
export function golden11BasePrize(score){
 if(score.total!==10||score.pending!==0)return null;
 return {credits:({10:250,9:100,8:50})[score.correct]||0,ebook:score.correct===7};
}
