const origins=['https://huma.marketing','https://huma.marketing:8443'];
export default {
  async fetch(request,env){
    if(request.method!=='POST'||new URL(request.url).pathname!=='/hook')return new Response(null,{status:404});
    const secret=request.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if(!secret||!env.KEY_HASH)return new Response(null,{status:403});
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
    if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==env.KEY_HASH)
      return new Response(null,{status:403});
    const {message:m}=await request.json();
    if(!m||m.chat?.type!=='private'||!m.from?.id||m.from.id!==m.chat.id)return new Response(null,{status:204});
    const id=m.from.id;
    const text=(m.text||'').trim();
    const reply=text=>Response.json({method:'sendMessage',chat_id:id,text});
    if(text==='/id')return reply('Ваш Telegram ID: '+id);
    if(!/^\/start [A-Za-z0-9_-]{32}$/.test(text))
      return reply('Кинолента МШК · войдите через кнопку на сайте https://huma.marketing/mshk-advent/\nЧтобы узнать свой Telegram ID, отправьте /id.');
    const body=JSON.stringify({message:{chat:{type:'private',id},from:{id},text}});
    for(const origin of origins){
      try{
        const response=await fetch(origin+'/mshk-advent/api/telegram/webhook',{
          method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret,'Content-Type':'application/json'},
          redirect:'manual',body,signal:AbortSignal.timeout(3800)
        });
        if(response.ok)return Response.json(await response.json());
      }catch{}
    }
    return new Response(null,{status:503});
  }
};
