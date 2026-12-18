export function isBeforeDeadline(roundThursday, now = new Date()) {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(roundThursday)) throw new Error('Data non valida');
 const d=new Date(roundThursday+'T00:00:00Z');
 if(d.getUTCDay()!==4||d.toISOString().slice(0,10)!==roundThursday) throw new Error('Indicare il giovedì della giornata');
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day<=roundThursday;
}
