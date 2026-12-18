'use strict';
const demo=window.adventPreview;
const tg=document.documentElement.dataset.auth==='telegram';
const codeLabel=tg?'Получить код в Telegram':demo?'Получить тестовый код':'Получить код на почту';
// Presentation only. Dates, rewards and the draw are enforced on the server.
function dayStatus(date,today,opened) {
  return opened.includes(date)?'done':date===today?'today':date<today?'missed':'future';
}

const $ = id => document.getElementById(id);
const modal = $('modal'), body = $('modal-body'), terms = $('terms');
const days = Array.from({length:7},(_,i)=>({date:21+i}));
const finishDate = 28;
let state, version=0;

async function api(route, payload) {
  if(demo)return demo.api(route,payload);
  if(tg && route==='code')route='telegram/start';
  if(tg && route==='verify')route='telegram/verify';
  const res=await fetch('api/'+route,payload ? {
    method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  } : {cache:'no-store'});
  const data=await res.json().catch(()=>({}));
  if (!res.ok || (!data.opened && !data.challenge)) throw Error(data.error||'Сервис временно недоступен. Попробуйте ещё раз.');
  return data;
}

function apply(data) {
  version++;
  if(state?.registered && state.profile!==data.profile && modal.open) modal.close();
  state=data;
  render();
}

async function refresh(){
  const start=version;
  try {
    const data=await api('state');
    if(start!==version) return;
    if(JSON.stringify(data)!==JSON.stringify(state)) apply(data);
    $('retry').hidden=true;
    $('save-status').textContent='';
  } catch {
    if(!state){
      $('hero-open').textContent='Календарь временно недоступен';
      $('account-copy').textContent='Не удалось загрузить билеты.';
    }
    $('save-status').textContent='Не удалось обновить календарь. Проверьте соединение.';
    $('retry').hidden=false;
  }
}

function render() {
  const winningTickets = state.winners || [];
  $('register').hidden=state.registered;
  $('account').hidden=false;
  $('account').textContent=state.registered?'Выйти':tg?'Войти через Telegram':'Войти по почте';
  $('account-copy').textContent=state.registered?'Вы вошли в профиль. Билеты сохраняются автоматически.':'Уже участвовали? Войдите, чтобы увидеть свои билеты.';
  if(demo && state.registered)$('account-copy').textContent='Тестовый профиль · '+state.email;
  $('retry').hidden=true;
  $('save-status').textContent='';
  const {today,available,opened,results} = state;
  const active = available && today>=21;
  const statuses = {today:'Открыть',done:'Мой подарок',missed:'День прошёл',future:'Закрыт'};
  const frames = [...days,{date:finishDate}].map(({date})=>{
    const final = date===finishDate;
    const status = date===today && !available && !opened.includes(date) ? 'future' : dayStatus(date,today,opened);
    const card = document.createElement('button');
    card.className = 'card '+status+(final?' finale':'');
    card.dataset.date = date;
    card.disabled = status==='future' || status==='missed';
    const label = final ? (results?'Итоги':'Поздравление') : statuses[status];
    card.innerHTML = '<strong>'+date+'</strong><span>декабря</span><small>'+label+'</small>';
    card.setAttribute('aria-label',date+' декабря. '+label);
    card.onclick = ()=>final ? showFinal() : openDay(date,card);
    return card;
  });
  $('cards').replaceChildren(...[0,4].map(i=>{
    const row=document.createElement('div');
    row.className='film-row';
    row.append(...frames.slice(i,i+4));
    return row;
  }));
  $('hero-open').textContent = !active ? (today<21?'Первый кадр 21 декабря':'Сегодня с 12:00 мск') :
    today===28 ? 'Открыть финал' : opened.includes(today)?'Посмотреть подарок дня':'Открыть сегодняшний кадр';
  $('hero-open').disabled = !active;
  $('final-screen').hidden = today!==28 || !available;
  $('final-copy').textContent = results ? 'В трёх подарочных наборах — мерч МШК, подарки от партнёров и скидки на обучение.' : 'Сегодня в 16:00 мск мы проводим розыгрыш трёх подарочных наборов с мерчем МШК, подарками от партнёров и скидками на обучение.';
  $('results').hidden=!results;
  $('draw-result').textContent=results && winningTickets.length===3 && new Set(winningTickets).size===3
    ? 'Выигравшие билеты — '+winningTickets.join(', ')
    : state.paused?'Для розыгрыша не набралось трёх участников. О дальнейших действиях сообщит школа.':'Идёт подведение итогов. Здесь появятся номера трёх выигравших билетов.';
  if(demo && results)$('draw-result').textContent=winningTickets.length?'Пример итогов — '+winningTickets.join(', '):'Чтобы увидеть пример итогов, зарегистрируйте три тестовых профиля с билетами.';
  if(!demo && winningTickets.some(n=>Object.values(state.gifts).some(g=>g.number===n))) {
    $('draw-result').textContent+=' Поздравляем, ваш билет выиграл! Мы свяжемся с вами.';
  }
  const count=opened.length;
  $('nav-count').textContent=count;
  $('count').textContent=count+' / 7';
  $('ticket-copy').textContent=count?Object.values(state.gifts).map(g=>'№ '+g.number).join(' · '):'Один ответ — один билет.';
  $('meter').replaceChildren(...days.map((day,i)=>{
    const step=document.createElement('span');
    step.classList.toggle('filled',i<count);
    return step;
  }));
  $('discount').textContent=state.discount+'%';
  $('tier-three').classList.toggle('active',count>=3);
  $('tier-six').classList.toggle('active',count>=6);
  const left=count<3?3-count:6-count;
  $('discount-copy').textContent=count>=6?'Вы открыли максимальную скидку!':'Ещё '+left+(left===1?' билет':' билета')+' до скидки '+(count<3?'5%':'10%');
}

function showFinal() {
  if (!$('final-screen').hidden) $('final-screen').focus();
}

function setDialog(day,title) {
  $('modal-label').textContent = day.date+' декабря';
  $('modal-title').textContent = title;
}

function showGift(day) {
  setDialog(day,'Подарок открыт');
  body.innerHTML=`<p id="number"></p><div class="reward"><strong></strong><p></p>
    <div class="code-row" hidden><code></code><button class="text-btn" type="button">Скопировать</button></div>
    <a hidden target="_blank" rel="noopener"></a></div>
    <p class="note">Копию подарка отправим на почту. Подарок также доступен в этом кадре.</p>
    <form method="dialog"><button class="primary">Вернуться в календарь</button></form>`;
  if(tg)body.querySelector('.note').textContent='Ваш подарок сохранён. Чтобы посмотреть его снова, откройте этот кадр.';
  if(demo)body.querySelector('.note').textContent='Тестовый подарок. Письмо не отправляется, промокод не действует.';
  $('number').textContent='Ваш билет № '+day.number;
  body.querySelector('strong').textContent=day.gift;
  body.querySelector('.reward p').textContent=day.tip;
  if(day.code){
    const row=body.querySelector('.code-row');
    row.hidden=false;
    row.querySelector('code').textContent=day.code;
    row.querySelector('button').onclick=async e=>{
      const btn=e.currentTarget;
      try{await navigator.clipboard.writeText(day.code);btn.textContent='Скопировано';}
      catch{btn.textContent='Выделите код и скопируйте вручную';}
    };
  }
  if(day.href){
    const link=body.querySelector('a');
    link.href=day.href;link.textContent=day.link;link.hidden=false;
  }
  body.querySelector('.primary').focus();
}

const emailField='<label>Электронная почта<input type="email" name="email" autocomplete="email" maxlength="254" required></label>';
const signup=`<div class="sample-fields">
  <label>ФИО<input name="name" autocomplete="name" minlength="2" maxlength="120" required></label>
  <label>Телефон<input type="tel" name="phone" autocomplete="tel" maxlength="32" required></label>
  ${emailField}</div>
  <label class="checks"><input name="consent" type="checkbox" required><span>Принимаю <button type="button" class="text-btn" id="read-terms">правила акции</button> и согласен на <a href="https://moscowfilmschool.ru/privacy-policy/" target="_blank" rel="noopener">обработку персональных данных</a></span></label>
  <label class="checks"><input name="marketing" type="checkbox">Хочу получать рассылку Московской школы кино</label>`;

function formView(content, label, action) {
  body.innerHTML='<form class="form-stack">'+content+'<p class="error" role="alert"></p><button class="primary">'+label+'</button></form>';
  const form=body.querySelector('form');
  const btn=form.querySelector('button.primary');
  form.onsubmit=async e=>{
    e.preventDefault();
    if(btn.disabled)return;
    const values=Object.fromEntries(new FormData(form));
    btn.disabled=true;
    form.querySelector('.error').textContent='';
    try {await action(values,form);}
    catch(err){form.querySelector('.error').textContent=err instanceof TypeError?'Проверьте соединение и повторите попытку.':err.message;}
    finally{btn.disabled=false;}
  };
  if(demo && form.elements.namedItem('email')){
    form.insertAdjacentHTML('afterbegin','<p class="note">Тестовая регистрация. Укажите вымышленные данные. Они сохраняются только в этом браузере. Код появится на экране.</p>');
    for(const [name,value] of Object.entries({email:'demo@example.test',name:'Тестовый участник',phone:'+7 000 000 00 00'})){
      const input=form.elements.namedItem(name);
      if(input){input.placeholder=value;input.autocomplete='off';}
    }
  }
  form.querySelector('textarea,input')?.focus();
  return form;
}

async function submitAnswer(day,answer,form){
  const next=await api('claim',{day,answer,profile:form.dataset.profile});
  apply(next);
  if(form.isConnected && modal.open)showGift(next.gifts[day]);
}

async function requestCode(values,form,date){
  const {challenge}=await api('code',tg?{}:{email:values.email.trim()});
  if(!form.isConnected||!modal.open)return;
  $('modal-title').textContent='Проверьте почту';
  const pinForm=formView(`<p id="sent"></p>
    <label>${tg?'Код из Telegram':'Код из письма'}<input name="pin" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <button class="text-btn" type="button" id="resend">Отправить ещё раз</button>
    <button class="text-btn" type="button" id="change">Изменить данные</button>`,
    date?'Подтвердить и получить подарок':'Войти',async ({pin},current)=>{
      const next=await api('verify',{challenge,pin,email:values.email,name:values.name,phone:values.phone,
        consent:!!values.consent,marketing:!!values.marketing});
      apply(next);
      if(!current.isConnected||!modal.open)return;
      if(!date){
        $('modal-title').textContent='Вы вошли';
        body.innerHTML='<p>Профиль готов. За каждый ответ в открытом кадре вы получите один билет.</p><form method="dialog"><button class="primary">К календарю</button></form>';
        body.querySelector('button').focus();
        return;
      }
      if(next.gifts[date]){showGift(next.gifts[date]);return;}
      answerForm(date,values.answer);
      body.querySelector('form').requestSubmit();
    });
  $('sent').textContent='Отправляем код на '+values.email+'. Он действует 10 минут.';
  if(tg){
    $('modal-title').textContent='Вход через Telegram';
    $('sent').textContent='Откройте бота, нажмите «Запустить» и вернитесь сюда с шестизначным кодом.';
    const link=document.createElement('a');
    link.className='primary';link.textContent='Открыть бота МШК ↗';link.target='_blank';link.rel='noopener noreferrer';
    link.href='https://t.me/moscowfilmschooladvent_bot?start='+challenge;
    $('sent').after(link);
    $('resend').textContent='Получить новую ссылку';
    link.focus();
  }
  if(demo){
    $('modal-title').textContent='Тестовый вход';
    $('sent').textContent='Введите код '+demo.pin+'. Письмо не отправляется.';
    $('resend').hidden=true;
  }
  $('change').onclick=()=>{
    if(date && values.name)answerForm(date,values.answer);
    else if(values.name)registration();
    else login(date,values.answer);
    for(const key of ['name','email','phone'])if(values[key])body.querySelector('form').elements.namedItem(key).value=values[key];
  };
  $('resend').onclick=async()=>{
    try{await requestCode(values,pinForm,date);}
    catch(err){pinForm.querySelector('.error').textContent=err.message;}
  };
}

function answerForm(date,answer=''){
  setDialog({date},'Кадр дня');
  const signed=state.registered;
  const form=formView(`<label class="question"><span></span><textarea name="answer" required maxlength="500" placeholder="Ваш ответ"></textarea></label>
    ${signed?'':'<button type="button" id="existing" class="text-btn">Уже участвовали? Войти по почте</button>'+signup}`,
    signed?'Получить подарок и билет':codeLabel, async(values,current)=>{
      if(!values.answer.trim())throw Error('Напишите ответ.');
      if(signed)return submitAnswer(date,values.answer,current);
      if(!/^[+0-9 ()-]+$/.test(values.phone)||!/^\d{10,15}$/.test(values.phone.replace(/\D/g,'')))throw Error('Проверьте номер телефона.');
      if(values.name.trim().length<2)throw Error('Проверьте имя.');
      return requestCode(values,current,date);
    });
  form.dataset.profile=state.profile||'';
  form.querySelector('.question span').textContent=state.question||'Ваш ответ';
  form.elements.answer.value=answer;
  if(!signed){
    if(tg)$('existing').textContent='Уже участвовали? Войти через Telegram';
    $('read-terms').onclick=()=>terms.showModal();
    $('existing').onclick=()=>login(date,form.elements.answer.value);
  }
}

function registration(){
  if(!modal.open)modal.showModal();
  $('modal-label').textContent='Кинолента МШК';
  $('modal-title').textContent='Регистрация';
  formView(signup+'<button type="button" class="text-btn" id="existing">Уже есть профиль? Войти</button>',
    codeLabel,async(values,current)=>{
      if(!/^[+0-9 ()-]+$/.test(values.phone)||!/^\d{10,15}$/.test(values.phone.replace(/\D/g,'')))throw Error('Проверьте номер телефона.');
      if(values.name.trim().length<2)throw Error('Проверьте имя.');
      return requestCode(values,current,null);
    });
  $('read-terms').onclick=()=>terms.showModal();
  $('existing').onclick=()=>login();
}
$('register').onclick=registration;

function login(date,answer){
  if(!modal.open)modal.showModal();
  $('modal-label').textContent='Кинолента МШК';
  if(tg){
    $('modal-title').textContent='Вход через Telegram';
    formView('<p>Войдите с аккаунта Telegram, с которым участвовали в акции.</p><button id="new-profile" type="button" class="text-btn">Зарегистрироваться</button>',codeLabel,
      (_,form)=>requestCode({answer},form,answer?.trim()?date:null));
    $('new-profile').onclick=()=>date?answerForm(date,answer):registration();
    return;
  }
  $('modal-title').textContent='Вход по почте';
  formView(emailField+'<button id="new-profile" type="button" class="text-btn">Зарегистрироваться</button>',
    'Получить код',(values,form)=>requestCode({...values,answer},form,answer?.trim()?date:null));
  $('new-profile').onclick=()=>date?answerForm(date,answer):registration();
}

function openDay(date){
  if(!state.gifts[date]&&(!state.available||state.today!==date))return;
  modal.showModal();
  if(state.gifts[date])showGift(state.gifts[date]);
  else answerForm(date);
}

$('account').onclick=async()=>{
  if(!state.registered)return login();
  try{apply(await api('logout',{}));}
  catch{$('save-status').textContent='Не удалось выйти. Попробуйте ещё раз.';}
};
$('hero-open').onclick=()=>state.today===28?showFinal():openDay(state.today);
$('open-terms').onclick=()=>terms.showModal();
$('retry').onclick=refresh;
modal.onclose=()=>body.replaceChildren();
if(demo)demo.start(apply);
else {
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
setInterval(()=>{if(!document.hidden)refresh();},15000);
}
refresh();
