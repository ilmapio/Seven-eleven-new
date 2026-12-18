export function monthlyRanking(entries, month) {
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Mese non valido');
 const users=new Map(), seen=new Set();
 for(const e of entries){
 if(e.game!=='golden11'||e.final!==true||typeof e.roundDate!=='string'||e.roundDate.slice(0,7)!==month)continue;
 if(!e.userId||!e.entryId||!Number.isInteger(e.correct)||e.correct<0||e.correct>10)continue;
 if(seen.has(e.entryId))continue;
 seen.add(e.entryId);
 const u=users.get(e.userId)||{userId:e.userId,points:0,entries:0};
 u.points+=e.correct;u.entries++;users.set(e.userId,u);
 }
 const rows=[...users.values()].sort((a,b)=>b.points-a.points||String(a.userId).localeCompare(String(b.userId)));
 return rows.map((r,i)=>({...r,rank:i&&rows[i-1].points===r.points?rows.findIndex(x=>x.points===r.points)+1:i+1}));
}
