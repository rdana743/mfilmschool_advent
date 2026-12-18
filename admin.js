'use strict';
const byId=id=>document.getElementById(id);
const demo=window.adventPreview;
const tg=document.documentElement.dataset.auth==='telegram';
const bot=document.createElement('a');
bot.target='_blank';bot.rel='noopener noreferrer';bot.textContent='Открыть бота МШК ↗';bot.hidden=true;

const auth=byId('auth'), dashboard=byId('dashboard'), search=byId('search');
auth.querySelector('h1').after(bot);
if(tg){
  auth.elements.email.required=false;
  auth.elements.email.parentElement.hidden=true;
}
let challenge=null, page=1, q='', seq=0;
const date=ts=>new Date(ts*1000).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
function add(parent,tag,text,cls){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  parent.append(el);
  return el;
}
function clear(){
  seq++;
  dashboard.hidden=true;
  byId('logout').hidden=true;
  for(const id of ['rows','winners','result','total','tickets','active','found'])byId(id).replaceChildren();
  search.reset();q='';page=1;
}
function reset(){
  challenge=null;bot.hidden=true;
  auth.hidden=false;
  auth.reset();
  auth.elements.email.readOnly=false;
  auth.elements.pin.required=false;
  byId('pin-label').hidden=byId('restart').hidden=true;
  auth.querySelector('.primary').textContent=tg?'Получить код в Telegram':'Получить код';
}
async function request(route,payload={}){
  if(demo)return demo.report(payload);
  let path='api/admin/'+route;
  if(tg && route==='code'){path='api/telegram/start';payload={admin:true};}
  if(tg && route==='verify')path='api/telegram/verify';
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(payload)});
  if(response.status===401){clear();reset();throw Error(tg?'Войдите через Telegram администратора.':'Войдите с почты администратора.');}
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Запрос отклонён.');
  return data;
}
function render(data){
  auth.hidden=true;dashboard.hidden=false;byId('logout').hidden=!!demo;
  for(const id of ['total','active','tickets'])byId(id).textContent=data[id];
  byId('result').textContent=data.winners.length?(demo?'Пример результатов на тестовых профилях.':'Проведён '+date(data.drawn)+' мск'):
    data.due?'Для выбора победителей нужны три разных участника с билетами. Если они уже есть, обновите страницу через минуту.':'Розыгрыш ещё не проводился.';
  byId('winners').replaceChildren();
  for(const w of data.winners){
    const block=add(byId('winners'),'div');
    add(block,'strong','№ '+w.number);add(block,'b',w.name);add(block,'p',w.email);add(block,'p',w.phone);
  }
  byId('found').textContent=data.matched?'Найдено участников · '+data.matched:q?'Ничего не найдено':'Здесь появятся зарегистрированные участники.';
  byId('rows').replaceChildren();
  for(const u of data.rows){
    const item=add(byId('rows'),'details'),line=add(item,'summary',null,'grid');
    const contact=add(line,'span');
    add(contact,'b',u.name);add(contact,'small',u.email);add(contact,'small',u.phone);
    add(line,'span',date(u.created));add(line,'span',u.tickets.length+' / 7');add(line,'span',u.discount+'%');
    add(line,'span','Ответы ↓');
    const answers=add(item,'div',null,'answers');
    if(u.telegram)add(answers,'small','Telegram ID · '+u.telegram);
    add(answers,'small','Согласие на рассылку · '+(u.marketing?'да':'нет'));
    if(!u.tickets.length)add(answers,'p','Ответов пока нет.');
    for(const t of u.tickets){
      const block=add(answers,'article');
      add(block,'small',t.day+' декабря · № '+t.number+' · '+date(t.created)+' мск');
      add(block,'b',data.questions[t.day]);add(block,'p',t.answer);
    }
  }
  const pages=Math.max(1,Math.ceil(data.matched/25));
  byId('page').textContent=page+' / '+pages;
  byId('prev').disabled=page===1;byId('next').disabled=page>=pages;
}
async function load(){
  const n=++seq;
  try{
    const report=await request('report',{page,q});
    if(seq!==n)return;
    byId('message').textContent='';
    render(report);
  }catch(e){byId('message').textContent=e.message;}
}
auth.onsubmit=async e=>{
  e.preventDefault();
  const btn=auth.querySelector('.primary');
  btn.disabled=true;
  try{
    if(!challenge){
      challenge=(await request('code',{email:auth.elements.email.value})).challenge;
      auth.elements.email.readOnly=true;
      byId('pin-label').hidden=byId('restart').hidden=false;
      auth.elements.pin.required=true;
      auth.elements.pin.focus();
      btn.textContent='Войти';
      byId('message').textContent='Если адресу открыт доступ, на него придёт код. Он действует 10 минут.';
      if(tg){
        bot.href='https://t.me/moscowfilmschooladvent_bot?start='+challenge;
        bot.hidden=false;
        byId('message').textContent='Откройте бота, нажмите «Запустить» и введите полученный код. Узнать свой Telegram ID можно командой /id.';
        byId('pin-label').firstChild.textContent='Код из Telegram';
      }
    }else{
      await request('verify',{challenge,pin:auth.elements.pin.value});
      auth.reset();await load();
    }
  }catch(err){byId('message').textContent=err.message;}
  finally{btn.disabled=false;}
};
byId('restart').onclick=reset;
byId('logout').onclick=async()=>{
  clear();
  try{await request('logout');reset();byId('message').textContent='Вы вышли.';}
  catch{byId('message').textContent='Не удалось завершить сеанс. Перезагрузите страницу и повторите выход.';}
};
search.onsubmit=e=>{e.preventDefault();q=search.querySelector('input').value;page=1;load();};
byId('refresh').onclick=load;
byId('prev').onclick=()=>{page--;load();};
byId('next').onclick=()=>{page++;load();};
byId('demo').hidden=!demo;
if(demo)addEventListener('storage',e=>{if(e.key===demo.key)load();});
else {
  addEventListener('pagehide',clear);
  addEventListener('pageshow',e=>{if(e.persisted)load();});
  setInterval(()=>{if(!dashboard.hidden)load();},60000);
}
load();
