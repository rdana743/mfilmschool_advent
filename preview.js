// Only loaded by the static landing. No network requests or contact storage.
window.adventPreview = (() => {
  const fixtures = [
  {
    "date": 21,
    "question": "Каким фильмам и сериалам вы поставили в этом году 10 на Кинопоиске?",
    "gift": "Три месяца мультиподписки Яндекс Плюс",
    "tip": "Активируйте персональный промокод до 31 мая 2027 года."
  },
  {
    "date": 22,
    "question": "Какой фильм, выпущенный A-ONE в 2026 году, стал вашим любимым?",
    "gift": "Открытка и стикеры от A-ONE"
  },
  {
    "date": 23,
    "question": "Какой фильм идеально подошёл бы для вечера с чашкой кофе от Скуратов?",
    "gift": "Скидка 10% на покупку в Скуратов",
    "tip": "Назовите промокод при покупке. Действует только 23 декабря."
  },
  {
    "date": 24,
    "question": "Назовите лучшую экранизацию 2026 года, на ваш взгляд.",
    "gift": "Скидка 30% на весь ассортимент «Альпины»",
    "tip": "Введите промокод при оформлении заказа на сайте издательства.",
    "href": "https://alpinabook.ru/",
    "link": "На сайт «Альпины»"
  },
  {
    "date": 25,
    "question": "Какой фильм стал для вас открытием 2026 года?",
    "gift": "Скидка 20% от журнала ORNAMENT",
    "tip": "Введите промокод при покупке. Скидка действует до 31 января 2027 года на всё, кроме сетов.",
    "href": "https://ornament-mag.com/",
    "link": "На сайт ORNAMENT"
  },
  {
    "date": 26,
    "question": "В каком фильме или сериале фигурируют известные здания Москвы?",
    "gift": "Скидка 10% на экскурсии «Глазами инженера»",
    "tip": "Введите промокод при оформлении заказа.",
    "href": "https://engineer-history.ru/",
    "link": "На сайт «Глазами инженера»"
  },
  {
    "date": 27,
    "question": "Какой фильм 2026 года вам хотелось бы снять самим?"
  }
];
  const key='mshk:static:2026:v1';
  const pin='123456';
  const select=document.getElementById('demo-day');
  const storageWarning=document.getElementById('memory-only');
  const slots=['20-12','21-11','21-12','22-12','23-12','24-12','25-12','26-12','27-12','28-12','28-16'];
  for(const slot of slots){
    const [day,hour]=slot.split('-');
    select.add(new Option(day+' декабря · '+hour+':00',slot));
  }
  let saved={};
  try {saved=JSON.parse(localStorage.getItem(key))||{};} catch {storageWarning.hidden=false;}
  select.value=slots.includes(saved.slot)?saved.slot:'21-12';
  const tickets=new Set(fixtures.map(d=>d.date).filter(day=>Array.isArray(saved.days)&&saved.days.includes(day)));
  let signed=!!saved.signed;
  function save(){
    try {localStorage.setItem(key,JSON.stringify({slot:select.value,days:[...tickets],signed}));}
    catch {storageWarning.hidden=false;}
  }
  function gift(day){
    const item={...fixtures.find(d=>d.date===day),number:'DEMO-'+day};
    if(day===22)item.tip='Пример подарка партнёра. Инструкция появится перед запуском.';
    else if(day===27)Object.assign(item,{gift:'Подарок финального дня',tip:'Пример подарка для предпросмотра.'});
    else item.code='TEST-'+day;
    return item;
  }
  function snapshot(){
    const [today,hour]=select.value.split('-').map(Number);
    const available=today>=21&&hour>=12;
    const results=today===28&&hour>=16;
    const opened=signed?[...tickets].filter(d=>d<today||(d===today&&available)).sort():[];
    return {today,available,results,opened,registered:signed,profile:signed?'demo':null,
      gifts:Object.fromEntries(opened.map(d=>[d,gift(d)])),
      question:available?fixtures.find(d=>d.date===today)?.question:null,
      discount:opened.length>=6?10:opened.length>=3?5:0,
      winners:results?['DEMO-104','DEMO-215','DEMO-327']:null};
  }
  function api(route,payload){
    if(route==='state')return snapshot();
    if(route==='code')return {challenge:'demo'};
    if(route==='verify'){
      if(payload.pin!==pin)throw Error('Для предпросмотра введите '+pin+'.');
      signed=true;
    }else if(route==='logout')signed=false;
    else if(route==='claim'){
      const current=snapshot();
      if(!signed||!current.available||current.today!==payload.day||payload.day>27||!payload.answer.trim())throw Error('Этот кадр закрыт.');
      tickets.add(payload.day);
    }else throw Error('Неизвестный запрос');
    save();
    return snapshot();
  }
  function start(update){
    document.getElementById('preview-tools').hidden=false;
    select.onchange=()=>{save();update(snapshot());};
    document.getElementById('reset-preview').onclick=()=>{
      tickets.clear();signed=false;select.value='21-12';save();update(snapshot());
    };
  }
  return {api,start,pin};
})();
