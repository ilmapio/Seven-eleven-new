export const symbols=['7','11','Jolly','SE'];
export function promotionalReward(plan,reels){
 if(!Array.isArray(reels)||reels.length!==3||reels.some(x=>!symbols.includes(x)))return null;
 const key=reels.join('|');
 const rules={registered:['7|7|7',1],subscriber:['11|11|11',3],premium:['7|Jolly|11',5],platinum:['SE|SE|SE',0]};
 const rule=rules[plan];
 if(!rule||key!==rule[0])return null;
 return {promotionalPoints:rule[1],ebook:plan==='platinum',convertible:false,expiresAfterHours:24};
}
export function dailyKey(now=new Date()){
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
