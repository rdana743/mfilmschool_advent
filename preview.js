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
  const pin='123456';
  const key='mshk:static:2026:profiles';
  const select=document.getElementById('demo-day');
  const storageWarning=document.getElementById('memory-only');
  const slots=['20-12','21-11','21-12','22-12','23-12','24-12','25-12','26-12','27-12','28-12','28-16'];
  const now=()=>Math.floor(Date.now()/1000);
  function load(){
    try{return JSON.parse(localStorage.getItem(key))||{users:[]};}
    catch{return {users:[]};}
  }
  let data=load();
  function save(){
    try{localStorage.setItem(key,JSON.stringify(data));}
    catch{if(storageWarning)storageWarning.hidden=false;}
  }
  const discount=n=>n>=6?10:n>=3?5:0;
  function winners(){
    if(data.slot!=='28-16')return [];
    const pool=data.users.flatMap(u=>u.tickets.map(t=>({id:u.id,name:u.name,email:u.email,phone:u.phone,number:t.number})));
    const selected=[];
    // Stable illustrative selection, separate from the server draw.
    for(const entry of pool){
      if(!selected.some(w=>w.id===entry.id))selected.push(entry);
      if(selected.length===3)return selected;
    }
    return [];
  }
  function report({q,page}){
    data=load();
    const matches=data.users.slice().reverse().filter(u=>[u.name,u.email,u.phone,...u.tickets.flatMap(t=>[t.answer,t.number])].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
    const rows=matches.slice((page-1)*25,page*25).map(u=>({...u,discount:discount(u.tickets.length)}));
    return {rows,matched:matches.length,total:data.users.length,active:data.users.filter(u=>u.tickets.length).length,
      tickets:data.users.reduce((n,u)=>n+u.tickets.length,0),questions:Object.fromEntries(fixtures.map(d=>[d.date,d.question])),
      winners:winners(),due:data.slot==='28-16'};
  }
  if(!select)return {report,key};
  for(const slot of slots){
    const [day,hour]=slot.split('-');
    select.add(new Option(day+' декабря · '+hour+':00',slot));
  }
  select.value=slots.includes(data.slot)?data.slot:'21-12';
  const currentUser=()=>data.users.find(u=>u.id===data.uid);
  function gift({day,number}){
    const item={...fixtures.find(d=>d.date===day),number};
    if(day===22)item.tip='Пример подарка партнёра. Инструкция появится перед запуском.';
    else if(day===27)Object.assign(item,{gift:'Подарок финального дня',tip:'Пример подарка для предпросмотра.'});
    else item.code='TEST-'+day;
    return item;
  }
  function snapshot(){
    const [today,hour]=select.value.split('-').map(Number);
    const available=today>=21&&hour>=12;
    const results=today===28&&hour>=16;
    const user=currentUser();
    const tickets=(user?.tickets||[]).filter(t=>t.day<today||(t.day===today&&available));
    const opened=tickets.map(t=>t.day);
    const numbers=winners().map(w=>w.number);
    return {today,available,results,opened,registered:!!user,profile:user?.id,email:user?.email,
      gifts:Object.fromEntries(tickets.map(t=>[t.day,gift(t)])),
      question:available?fixtures.find(d=>d.date===today)?.question:null,
      discount:discount(tickets.length),winners:numbers,paused:results&&!numbers.length};
  }
  function api(route,payload){
    if(route==='state')return snapshot();
    if(route==='code')return {challenge:payload.email.trim().toLowerCase()};
    if(route==='verify'){
      if(payload.pin!==pin)throw Error('Для предпросмотра введите '+pin+'.');
      let user=data.users.find(u=>u.email===payload.challenge);
      if(!user){
        if(!payload.consent||!payload.name)throw Error('Такого профиля нет. Сначала зарегистрируйтесь.');
        user={id:data.users.length+1,name:payload.name.trim(),phone:payload.phone,email:payload.challenge,
          marketing:payload.marketing,created:now(),tickets:[]};
        data.users.push(user);
      }
      data.uid=user.id;
    }else if(route==='logout')data.uid=null;
    else if(route==='claim'){
      const current=snapshot(),u=currentUser(),day=payload.day;
      if(!u||!current.available||current.today!==day||day>27||!payload.answer.trim())throw Error('Этот кадр закрыт.');
      if(!u.tickets.some(t=>t.day===day))u.tickets.push({day,answer:payload.answer.trim(),number:'DEMO-'+u.id+'-'+day,created:now()});
    }else throw Error('Неизвестный запрос');
    save();
    return snapshot();
  }
  function start(update){
    document.getElementById('preview-tools').hidden=false;
    select.onchange=()=>{data.slot=select.value;save();update(snapshot());};
    document.getElementById('reset-preview').onclick=()=>{
      if(data.users.length&&!confirm('Удалить все тестовые профили, ответы и билеты этого браузера?'))return;
      data={users:[]};select.value='21-12';save();update(snapshot());
    };
    addEventListener('storage',e=>{if(e.key===key){data=load();select.value=data.slot||'21-12';update(snapshot());}});
  }
  return {api,start,pin};
})();
