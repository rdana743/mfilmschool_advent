import {winningTickets,days,previewStart,finishDate,dayStatus,completeDay,discountFor} from './rules.mjs';

const storageKey = 'mshk-kinoadvent-demo-v2';
const $ = id => document.getElementById(id);
const modal = $('modal');
const body = $('modal-body');
const terms = $('terms');
const preview = new URLSearchParams(location.search).has('preview');
const key = preview ? storageKey + '-preview' : storageKey;
let simulated = 21;
let memory = {opened:[],registered:false};
let state;

function clock() {
  const now = preview ? Date.UTC(2026,11,Math.floor(simulated),simulated % 1 ? 17 : 12) : Date.now()+3*3600000;
  const start = Date.UTC(2026,11,21);
  const number = Math.floor((now-start)/86400000)+21;
  const today = Math.max(previewStart,Math.min(finishDate,number));
  return {today,available:number>28 || (number>=21 && new Date(now).getUTCHours()>=12),
    results:now>=Date.UTC(2026,11,28,16)};
}

function readState() {
  let profile = memory;
  try {
    profile = JSON.parse(localStorage.getItem(key)) || memory;
  } catch {
    $('save-status').textContent = 'Хранилище недоступно. Сохраните копию билетов перед закрытием страницы.';
  }
  const opened = days.map(day=>day.date).filter(date=>profile.opened?.includes(date) || memory.opened.includes(date));
  return {...clock(),opened,registered:Boolean(profile.registered || memory.registered || opened.length)};
}

function save(next) {
  memory = {registered:next.registered,opened:[...new Set([...readState().opened,...next.opened])]};
  try {
    localStorage.setItem(key,JSON.stringify(memory));
  } catch {
    $('save-status').textContent = 'Сохраните копию билетов перед закрытием страницы. Браузер не смог записать прогресс.';
  }
  render();
}

function render() {
  state = readState();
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
    : 'Идёт подведение итогов. Здесь появятся номера трёх выигравших билетов.';
  const count=opened.length;
  $('nav-count').textContent=count;
  $('count').textContent=count+' / 7';
  $('ticket-copy').textContent=count?'Каждый билет участвует в розыгрыше.':'Один ответ — один билет.';
  $('meter').replaceChildren(...days.map((day,i)=>{
    const step=document.createElement('span');
    step.classList.toggle('filled',i<count);
    return step;
  }));
  $('discount').textContent=discountFor(count)+'%';
  $('tier-three').classList.toggle('active',count>=3);
  $('tier-six').classList.toggle('active',count>=6);
  const left=count<3?3-count:6-count;
  $('discount-copy').textContent=count>=6?'Вы открыли максимальную скидку!':'Ещё '+left+(left===1?' билет':' билета')+' до скидки '+(count<3?'5%':'10%');
}

function showFinal() {
  render();
  if (!$('final-screen').hidden) $('final-screen').focus();
}

function setDialog(day,title) {
  $('modal-label').textContent = day.date+' декабря';
  $('modal-title').textContent = title;
}

function showGift(day,justOpened) {
  setDialog(day,'Подарок открыт');
  const intro = justOpened ? 'Спасибо за ответ! Билет за этот день начислен.' : 'Билет за этот день уже в вашей коллекции.';
  const code = day.code ? '<div class="code-row"><code>'+day.code+'</code><button type="button" class="text-btn" id="copy-code">Скопировать</button></div><p class="code-feedback note" role="status"></p>' : '';
  const codeNote = day.codeNote ? '<p class="note">'+day.codeNote+'</p>' : '';
  const link = day.href ? '<a href="'+day.href+'">'+day.link+'</a>' : '';
  body.innerHTML = '<p>'+intro+'</p><div class="reward"><strong>'+day.gift+'</strong><p>'+day.tip+'</p>'+
    code+codeNote+link+'</div><p class="note">В предпросмотре письмо не отправляется.</p>'+
    '<form method="dialog"><button class="primary">Вернуться в календарь</button></form>';
  const copy = $('copy-code');
  copy?.addEventListener('click',async () => {
    const feedback = body.querySelector('.code-feedback');
    try {
      await navigator.clipboard.writeText(day.code);
      feedback.textContent = 'Промокод скопирован.';
    } catch {
      feedback.textContent = 'Выделите промокод и скопируйте его вручную.';
    }
  });
  body.querySelector('.primary').focus();
}

function claim(day,answer) {
  const latest = readState();
  if (!latest.available || latest.today!==day.date) { modal.close(); render(); return; }
  const next = completeDay(latest,day.date,latest.today,answer);
  if (!next.opened.includes(day.date)) {
    setDialog(day,'Кадр закрыт');
    body.textContent = 'Ответить можно только на вопрос текущего дня.';
    return;
  }
  save(next);
  showGift(day,true);
}

function openDay(date,trigger) {
  state = readState();
  const day = days.find(item => item.date === date);
  if (!day || (!state.available && !state.opened.includes(date))) return;
  const status = dayStatus(date,state.today,state.opened);
  if (status !== 'today' && status !== 'done') return;
  modal.dataset.returnDate = String(date);
  modal.dataset.returnHero = String(trigger === $('hero-open'));
  modal.showModal();
  if (status === 'done') {
    showGift(day,false);
    return;
  }
  setDialog(day,'Кадр дня');
  const fields = `<div class="sample-fields">
    <label>ФИО<input type="text" value="Тестовый участник МШК" readonly></label>
    <label>Телефон<input type="tel" value="+7 000 000-00-00" readonly></label>
    <label>E-mail<input type="email" value="demo@example.com" readonly></label>
    </div>
    <p class="note">Для предпросмотра подставлены тестовые данные.</p>
    <label class="checks"><input type="checkbox" required>Согласен на обработку персональных данных и принимаю правила акции</label>
    <label class="checks"><input type="checkbox">Хочу получать рассылку Московской школы кино</label>`;
  body.innerHTML = '<form class="form-stack"><label class="question">'+day.question+
    '<textarea name="answer" required maxlength="500" placeholder="Ваш ответ"></textarea></label>'+
    (day.provisional ? '<p class="note">Временный вопрос для черновика.</p>' : '')+
    (state.registered ? '' : fields)+
    '<p class="error" role="status" hidden>Напишите ответ, чтобы открыть кадр.</p>'+
    '<button class="primary">Получить подарок и билет</button></form>';
  const form = body.querySelector('form');
  form.addEventListener('submit',event => {
    event.preventDefault();
    const answer = new FormData(form).get('answer').trim();
    if (!answer) {
      form.querySelector('.error').hidden = false;
      return;
    }
    const latest = readState();
    if (latest.today === date && !latest.registered) save({...latest,registered:true});
    claim(day,answer);
  });
  form.querySelector('textarea').focus();
}

if (preview) {
  document.querySelector('.demo-bar').hidden=false;
  for (const date of [20,21,22,23,24,25,26,27,28,28.5]) {
    $('demo-day').add(new Option(Math.floor(date)+' декабря · '+(date%1?'17:00':'12:00'),date));
  }
  $('demo-day').value='21';
  $('demo-day').onchange=event=>{simulated=Number(event.target.value);render();};
}
$('hero-open').onclick=event=>{
  const current=clock();
  if(current.today===28) showFinal();
  else openDay(current.today,event.currentTarget);
};
modal.addEventListener('close',()=>{
  const card=$('cards').querySelector('[data-date="'+modal.dataset.returnDate+'"]');
  (modal.dataset.returnHero==='true'||!card||card.disabled?$('hero-open'):card).focus();
});
$('open-terms').onclick=()=>terms.showModal();
$('export').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify({campaign:'mshk-2026',opened:readState().opened})],{type:'application/json'}));
  link.download='mshk-2026.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$('import').onclick=()=>$('backup-file').click();
$('backup-file').onchange=async event=>{
  const file=event.target.files[0];
  if(!file)return;
  try {
    if(file.size>4096)throw Error();
    const backup=JSON.parse(await file.text());
    if(backup.campaign!=='mshk-2026'||!Array.isArray(backup.opened)||backup.opened.some(date=>!days.some(day=>day.date===date)))throw Error();
    const latest=readState();
    const valid=backup.opened.filter(date=>date<latest.today || (date===latest.today && latest.available));
    $('save-status').textContent='Копия загружена. Повторные билеты учтены один раз.';
    save({...latest,opened:[...latest.opened,...valid]});
  } catch {
    $('save-status').textContent='Выберите файл копии билетов Киноленты 2026.';
  }
  event.target.value='';
};
window.addEventListener('storage',e=>{if(e.key===key)render();});
function checkTime(){
  const time=clock();
  if(time.today!==state.today || time.available!==state.available || time.results!==state.results)render();
}
setInterval(checkTime,1000);
document.addEventListener('visibilitychange',checkTime);
render();
