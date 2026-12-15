import {days,previewStart,finishDate,dayStatus,completeDay,discountFor,drawBoxes} from './rules.mjs';

const storageKey = 'mshk-kinoadvent-demo-v2';
const blank = {today:21,registered:false,opened:[],draw:null};
const $ = id => document.getElementById(id);
const modal = $('modal');
const body = $('modal-body');
const terms = $('terms');
let sessionState = {...blank};

function readState() {
  try {
    return {...blank,...JSON.parse(localStorage.getItem(storageKey)) ?? sessionState};
  } catch {
    return sessionState;
  }
}

let state = readState();

function save(next) {
  sessionState = next;
  state = next;
  try {
    localStorage.setItem(storageKey,JSON.stringify(state));
  } catch {
    // A session still works when browser storage is disabled.
  }
  render();
}

function render() {
  const labels = {today:'Открыть кадр',done:'Подарок открыт',missed:'Пропущен',future:'Закрыт'};
  const frames = days.map(({date},index) => {
    const status = dayStatus(date,state.today,state.opened);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card ' + status;
    card.dataset.date = date;
    card.disabled = status === 'missed' || status === 'future';
    card.innerHTML = '<img class="frame-photo" src="frame-'+(index+1)+'.jpg" alt="">'+
      '<span class="frame-date"><strong>'+date+'</strong><small> / 12</small></span>'+
      '<span class="card-status">'+labels[status]+'</span>';
    card.setAttribute('aria-label',date+' декабря. '+labels[status]);
    card.addEventListener('click',() => openDay(date,card));
    return card;
  });
  const strips = [frames.slice(0,3),frames.slice(3,5),frames.slice(5)];
  $('cards').replaceChildren(...strips.map(framesInStrip => {
    const strip = document.createElement('div');
    strip.className = 'film-row';
    strip.append(...framesInStrip);
    return strip;
  }));
  const count = state.opened.length;
  const discount = discountFor(count);
  const active = days.find(({date}) => date === state.today);
  const isFinal = state.today >= finishDate;
  $('hero-open').textContent = active
    ? (state.opened.includes(state.today) ? 'Посмотреть подарок дня' : 'Открыть сегодняшний кадр')
    : (isFinal ? 'Смотреть финал' : 'Смотреть календарь');
  $('nav-count').textContent = count;
  $('count').innerHTML = count+' <small>/ 7</small>';
  $('discount').textContent = discount+'%';
  $('meter').replaceChildren(...days.map((_,index) => {
    const step = document.createElement('span');
    step.classList.toggle('filled',index < count);
    return step;
  }));
  $('tier-three').classList.toggle('active',count >= 3);
  $('tier-six').classList.toggle('active',count >= 6);
  $('discount-copy').textContent = count >= 6 ? 'Открыта максимальная ступень в этом демо.'
    : (count >= 3 ? 'Следующая ступень откроется за 6 кадров.' : 'Первая ступень откроется за 3 кадра.');
  $('ticket-copy').textContent = count ? 'Все полученные билеты участвуют в финале.'
    : (isFinal ? 'За эту киноленту билетов не набралось.' : 'Первый билет ждёт в кадре дня.');
  $('demo-day').value = state.today;
  $('filmstrip').hidden = isFinal;
  $('final-screen').hidden = !isFinal;
  $('calendar-title').textContent = isFinal ? 'Финал киноленты' : 'Семь кадров до премьеры';
  $('calendar-description').hidden = isFinal;
  $('draw').disabled = !isFinal || Boolean(state.draw);
  $('reset-draw').hidden = !isFinal || !state.draw;
  const result = $('draw-result');
  result.textContent = isFinal ? '' : 'Для проверки выберите 28 декабря в календаре.';
  if (isFinal && state.draw) {
    const title = document.createElement('p');
    title.textContent = 'Билетов в начале розыгрыша: '+state.draw.total+'.';
    const list = document.createElement('ol');
    for (const winner of state.draw.winners) {
      const entry = document.createElement('li');
      entry.textContent = winner.name+' · билет за '+winner.date+' декабря';
      list.append(entry);
    }
    result.replaceChildren(title,list);
  }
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
  if (!day) return;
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

$('demo-day').add(new Option(previewStart+' декабря · до старта',previewStart));
for (const {date} of days) $('demo-day').add(new Option(date+' декабря',date));
$('demo-day').add(new Option(finishDate+' декабря · после финала',finishDate));
$('demo-day').addEventListener('change',event => save({...readState(),today:Number(event.target.value)}));
$('hero-open').addEventListener('click',event => {
  const {today} = readState();
  if (today === previewStart) $('calendar').scrollIntoView();
  else if (today < finishDate) openDay(today,event.currentTarget);
  else $('final-screen').scrollIntoView({block:'center'});
});
modal.addEventListener('close',() => {
  const card = $('cards').querySelector('[data-date="'+modal.dataset.returnDate+'"]');
  (modal.dataset.returnHero === 'true' || !card || card.disabled || $('filmstrip').hidden ? $('hero-open') : card).focus();
});
$('draw').addEventListener('click',() => {
  const latest = readState();
  if (latest.today < finishDate || latest.draw) return;
  save({...latest,draw:drawBoxes(latest.opened)});
});
$('final-raffle').addEventListener('click',() => { $('raffle').open = true; });
$('open-terms').addEventListener('click',() => terms.showModal());
$('reset-draw').addEventListener('click',() => save({...readState(),draw:null}));
window.addEventListener('storage',event => {
  if (event.key !== storageKey) return;
  if (modal.open) modal.close();
  state = readState();
  render();
});
render();
