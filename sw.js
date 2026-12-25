/* Seven Eleven: notifications only; no caching of account or payment data. */
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 let p={};try{p=event.data?.json()||{};}catch{}
 const title=typeof p.title==='string'?p.title.slice(0,100):'Seven Eleven · Nuova richiesta';
 const body=typeof p.body==='string'?p.body.slice(0,250):'Apri l’area amministratore per consultare le richieste.';
 const tag=typeof p.tag==='string'?p.tag.slice(0,100):'se-seven-eleven';
 event.waitUntil(self.registration.showNotification(title,{body,tag,renotify:false,data:{url:'/#admin'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const url=new URL('/#admin',self.location.origin).href;
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){if(new URL(client.url).origin===self.location.origin){try{await client.navigate(url);await client.focus();return;}catch{}}}
  await self.clients.openWindow(url);
 })());
});