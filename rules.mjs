export const winningTickets = []; // Три номера после подтверждения результатов
export const days = [
  {
    date:21,
    question:'Каким фильмам и сериалам вы поставили в этом году 10 на Кинопоиске?',
    gift:'Три месяца мультиподписки Яндекс Плюс',
    tip:'Активируйте персональный промокод до 31 мая 2027 года.',
    codeNote:'Индивидуальный код появится здесь после подключения выдачи.',
  },
  {
    date:22,
    question:'Какой фильм, выпущенный A-ONE в 2026 году, стал вашим любимым?',
    gift:'Открытка и стикеры от A-ONE',
    tip:'К выходу фильма «Дневник Бриджит Джонс» в прокат. Способ получения уточняется.',
  },
  {
    date:23,
    question:'Какой фильм идеально подошёл бы для вечера с чашкой кофе от Скуратов?',
    gift:'Скидка 10% на покупку в Скуратов',
    tip:'Назовите промокод при покупке. Действует только 23 декабря.',
    code:'MOSCOWFILM',
  },
  {
    date:24,
    question:'Назовите лучшую экранизацию 2026 года, на ваш взгляд.',
    gift:'Скидка 30% на весь ассортимент «Альпины»',
    tip:'Введите промокод при оформлении заказа на сайте издательства.',
    code:'MSHK202730',
    href:'https://alpinabook.ru/',
    link:'На сайт «Альпины»',
  },
  {
    date:25,
    question:'Какой фильм стал для вас открытием 2026 года?',
    gift:'Скидка 20% от журнала ORNAMENT',
    tip:'Введите промокод при покупке. Скидка действует до 31 января 2027 года на всё, кроме сетов.',
    code:'CINEMADAY',
    href:'https://ornament-mag.com/',
    link:'На сайт ORNAMENT',
  },
  {
    date:26,
    question:'В каком фильме или сериале фигурируют известные здания Москвы?',
    gift:'Скидка 10% на экскурсии «Глазами инженера»',
    tip:'Введите промокод при оформлении заказа.',
    code:'MSK10',
    href:'https://engineer-history.ru/',
    link:'На сайт «Глазами инженера»',
  },
  {
    date:27,
    question:'Какой фильм 2026 года вам хотелось бы снять самим?',
    gift:'Подарок последнего дня',
    tip:'Инструкция появится после согласования подарка.',
    provisional:true,
  },
];

export const previewStart = days[0].date - 1;

export const finishDate = days.at(-1).date + 1;

export function dayStatus(date, today, opened) {
  if (opened.includes(date)) return 'done';
  if (date === today) return 'today';
  return date < today ? 'missed' : 'future';
}

export function completeDay(profile, date, today, answer) {
  if (!profile.registered || !answer.trim() || !days.some(day => day.date === date)) return profile;
  if (dayStatus(date, today, profile.opened) !== 'today') return profile;
  return {...profile, opened:[...profile.opened, date]};
}

export function discountFor(count) {
  if (count >= 6) return 10;
  return count >= 3 ? 5 : 0;
}

const samples = [
  {name:'Участник А', opened:[21,22,23,24,25,26,27]},
  {name:'Участник Б', opened:[21,24,26]},
  {name:'Участник В', opened:[27]},
];

export function ticketsFor(opened) {
  return [...samples,{name:'Ваш демо-профиль',opened}].flatMap(({name,opened}) =>
    opened.map(date => ({name,date})));
}

function randomIndex(size, random) {
  const sample = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % size);
  do { random.getRandomValues(sample); } while (sample[0] >= limit);
  return sample[0] % size;
}

export function drawBoxes(opened, random = crypto) {
  let eligible = ticketsFor(opened);
  const total = eligible.length;
  const winners = [];
  for (let box = 0; box < 3; box++) {
    const ticket = eligible[randomIndex(eligible.length,random)];
    winners.push(ticket);
    eligible = eligible.filter(entry => entry.name !== ticket.name);
  }
  return {winners,total};
}
