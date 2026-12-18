#!/bin/bash
set -euo pipefail
umask 077
cd /opt/mshk-advent
exec 9>/run/lock/mshk-release.lock
flock -n 9
units=(mshk-advent mshk-advent-worker)
for unit in "${units[@]}"; do systemctl is-active --quiet "$unit"; done
files=(server.py app.js style.css index.html admin.js admin.css admin.html)
base=$(mktemp -d /root/mshk-backup.XXXXXXXX)
echo "Каталог копии $base"
mkdir "$base/old" "$base/new"
cp -p "${files[@]}" "$base/old/"
cp "${files[@]}" "$base/new/"
cp /etc/mshk-advent/app.env "$base/app.env"
patch --batch --forward -F0 -d "$base/new" -p0 <<'DELTA' || { echo 'Версии отличаются. Рабочие файлы не изменены.'; exit 1; }
--- server.py
+++ server.py
@@ -99,3 +99,3 @@
                 opened=list(gifts), discount=discount(len(gifts)),
-                winners=json.loads(result[0]) if result else None)
+                winners=[g['number'] for g in gifts.values() if g['number'] in json.loads(result[0])] if result else None)
 
@@ -112,3 +112,9 @@
             abort(404)
-        if not app.config['ORIGIN'] or request.headers.get('Origin') != app.config['ORIGIN']:
+        origin = request.headers.get('Origin')
+        staff = app.config['ORIGIN']
+        public = os.getenv('LANDING_ORIGIN') or staff
+        if not origin or origin not in (staff, public):
+            abort(403)
+        if origin != staff and (request.path.startswith('/api/admin/') or
+                                request.path not in ('/api/claim','/api/logout','/api/telegram/start','/api/telegram/verify','/api/code','/api/verify')):
             abort(403)
@@ -138,4 +144,5 @@
         html=html.replace('<html lang="ru">','<html lang="ru" data-auth="telegram">')
-        html=html.replace('Один подтверждённый адрес почты','Один аккаунт Telegram')
-    return re.sub(r'<script defer src="preview[.]js[^"]*"></script>', '',html)
+    elif request.path == '/':
+        html=html.replace(' data-auth="telegram"', '').replace('Один аккаунт Telegram','Один подтверждённый адрес почты')
+    return re.sub(r'<script src="pages[.]js[^"]*"></script>', '',html)
 
@@ -357,2 +364,4 @@
     admin=request.json.get('admin') is True
+    if admin and request.headers.get('Origin') != app.config['ORIGIN']:
+        abort(403)
     with db(True) as c:
@@ -411,2 +420,4 @@
         if row['admin']:
+            if request.headers.get('Origin') != app.config['ORIGIN']:
+                abort(403)
             if not allowed(uid):
--- app.js
+++ app.js
@@ -1,5 +1,4 @@
 'use strict';
-const demo=window.adventPreview;
 const tg=document.documentElement.dataset.auth==='telegram';
-const codeLabel=tg?'Получить код в Telegram':demo?'Получить тестовый код':'Получить код на почту';
+const codeLabel=tg?'Получить код в Telegram':'Получить код на почту';
 // Presentation only. Dates, rewards and the draw are enforced on the server.
@@ -16,3 +15,2 @@
 async function api(route, payload) {
-  if(demo)return demo.api(route,payload);
   if(tg && route==='code')route='telegram/start';
@@ -58,3 +56,2 @@
   $('account-copy').textContent=state.registered?'Вы вошли в профиль. Билеты сохраняются автоматически.':'Уже участвовали? Войдите, чтобы увидеть свои билеты.';
-  if(demo && state.registered)$('account-copy').textContent='Тестовый профиль · '+state.email;
   $('retry').hidden=true;
@@ -89,9 +86,7 @@
   $('results').hidden=!results;
-  $('draw-result').textContent=results && winningTickets.length===3 && new Set(winningTickets).size===3
-    ? 'Выигравшие билеты — '+winningTickets.join(', ')
-    : state.paused?'Для розыгрыша не набралось трёх участников. О дальнейших действиях сообщит школа.':'Идёт подведение итогов. Здесь появятся номера трёх выигравших билетов.';
-  if(demo && results)$('draw-result').textContent=winningTickets.length?'Пример итогов — '+winningTickets.join(', '):'Чтобы увидеть пример итогов, зарегистрируйте три тестовых профиля с билетами.';
-  if(!demo && winningTickets.some(n=>Object.values(state.gifts).some(g=>g.number===n))) {
-    $('draw-result').textContent+=' Поздравляем, ваш билет выиграл! Мы свяжемся с вами.';
-  }
+  $('draw-result').textContent = !state.registered ? 'Войдите, чтобы узнать свой результат.'
+    : state.paused ? 'Розыгрыш отложен. О дальнейших действиях сообщит школа.'
+    : !state.winners ? 'Идёт подведение итогов.'
+    : winningTickets.length ? 'Ваш билет № '+winningTickets[0]+' выиграл! Мы свяжемся с вами.'
+    : opened.length ? 'В этот раз ваши билеты не выиграли. Спасибо за участие!' : 'У вас нет билетов на розыгрыш.';
   const count=opened.length;
@@ -129,4 +124,4 @@
   if(tg)body.querySelector('.note').textContent='Ваш подарок сохранён. Чтобы посмотреть его снова, откройте этот кадр.';
-  if(demo)body.querySelector('.note').textContent='Тестовый подарок. Письмо не отправляется, промокод не действует.';
   if(day.pending)body.querySelector('.note').hidden=true;
+
   $('number').textContent='Ваш билет № '+day.number;
@@ -156,2 +151,3 @@
   ${emailField}</div>
+  ${tg?'<p class="note">Почта и телефон нужны для связи. Вход — через Telegram-бота МШК.</p>':''}
   <label class="checks"><input name="consent" type="checkbox" required><span>Принимаю <button type="button" class="text-btn" id="read-terms">правила акции</button> и согласен на <a href="https://moscowfilmschool.ru/privacy-policy/" target="_blank" rel="noopener">обработку персональных данных</a></span></label>
@@ -173,9 +169,2 @@
   };
-  if(demo && form.elements.namedItem('email')){
-    form.insertAdjacentHTML('afterbegin','<p class="note">Тестовая регистрация. Укажите вымышленные данные. Они сохраняются только в этом браузере. Код появится на экране.</p>');
-    for(const [name,value] of Object.entries({email:'demo@example.test',name:'Тестовый участник',phone:'+7 000 000 00 00'})){
-      const input=form.elements.namedItem(name);
-      if(input){input.placeholder=value;input.autocomplete='off';}
-    }
-  }
   form.querySelector('textarea,input')?.focus();
@@ -224,7 +213,2 @@
   }
-  if(demo){
-    $('modal-title').textContent='Тестовый вход';
-    $('sent').textContent='Введите код '+demo.pin+'. Письмо не отправляется.';
-    $('resend').hidden=true;
-  }
   $('change').onclick=()=>{
@@ -310,7 +294,4 @@
 modal.onclose=()=>body.replaceChildren();
-if(demo)demo.start(apply);
-else {
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 setInterval(()=>{if(!document.hidden)refresh();},15000);
-}
 refresh();
--- index.html
+++ index.html
@@ -1,3 +1,3 @@
 <!doctype html>
-<html lang="ru">
+<html lang="ru" data-auth="telegram">
 <head>
@@ -8,5 +8,4 @@
 <title>Кинолента 2026 — Адвент Московской школы кино</title>
-<link rel="stylesheet" href="style.css?v=admin1">
-<script defer src="preview.js?v=admin1"></script>
-<script defer src="app.js?v=admin1"></script>
+<link rel="stylesheet" href="style.css?v=live4">
+<script defer src="app.js?v=live4"></script>
 </head>
@@ -33,9 +32,2 @@
     <section class="calendar" id="calendar" aria-labelledby="calendar-title">
-      <div class="wrap preview-tools" id="preview-tools" hidden>
-        <div><strong>Предпросмотр</strong><p>Данные видны только в этом браузере. Используйте вымышленные контакты.</p>
-        <p id="memory-only" hidden>Хранилище недоступно. Прогресс сохранится только до перезагрузки.</p></div>
-        <a href="admin.html">Админка</a>
-        <select id="demo-day" aria-label="Дата в предпросмотре"></select>
-        <button class="text-btn" type="button" id="reset-preview">Сбросить демо</button>
-      </div>
       <div class="wrap film-guide">
@@ -72,3 +64,3 @@
         <p id="account-copy">Загружаем билеты…</p>
-        <button class="text-btn" id="account" hidden>Войти по почте</button>
+        <button class="text-btn" id="account" hidden>Войти через Telegram</button>
         <button class="text-btn" id="retry" hidden>Попробовать снова</button>
@@ -157,3 +149,3 @@
     </ul>
-    <p class="note">Один подтверждённый адрес почты — один профиль. Если участников меньше трёх, автоматический розыгрыш приостанавливается.</p>
+    <p class="note">Один аккаунт Telegram — один профиль. Если участников меньше трёх, автоматический розыгрыш приостанавливается.</p>
   </div>
--- style.css
+++ style.css
@@ -255,8 +255,2 @@
 .form-stack .error:empty{display:none}
-.preview-tools{display:flex;align-items:center;gap:12px 20px;flex-wrap:wrap;background:#202830;border-left:3px solid #3aaded;padding:14px 18px;margin-block:0 22px;font-size:.92rem}
-.preview-tools div{flex:1 1 310px}
-.preview-tools strong{color:#86d3ff}
-.preview-tools select{max-width:100%;border:1px solid #8997a2;background:#181e24;color:#fff;padding:9px}
-.preview-tools button{padding-block:7px}
-@media(max-width:540px){.preview-tools{padding:10px 12px;font-size:.84rem;gap:6px 12px}}
 .auth-nav{display:flex;align-items:center;gap:18px;font-size:.94rem}
--- admin.html
+++ admin.html
@@ -7,10 +7,8 @@
 <title>Участники · Кинолента МШК</title>
-<link rel="stylesheet" href="admin.css?v=admin1">
-<script defer src="preview.js?v=admin1"></script>
-<script defer src="admin.js?v=admin1"></script>
+<link rel="stylesheet" href="admin.css?v=staff2">
+<script defer src="admin.js?v=staff2"></script>
 </head>
 <body>
-<header><div class="wrap bar"><img src="mshk.svg" alt="МШК" width="70" height="42"><strong>Кинолента 2026</strong><a href="./">К календарю ↗</a><button id="logout" hidden>Выйти</button></div></header>
+<header><div class="wrap bar"><img src="mshk.svg" alt="МШК" width="70" height="42"><strong>Кинолента 2026</strong><button id="logout" hidden>Выйти</button></div></header>
 <main class="wrap">
-<p id="demo" hidden>Предпросмотр · Здесь только тестовые регистрации из этого браузера. Данные не отправляются на сервер.</p>
 <p id="message" role="status"></p>
--- admin.js
+++ admin.js
@@ -2,3 +2,2 @@
 const byId=id=>document.getElementById(id);
-const demo=window.adventPreview;
 const tg=document.documentElement.dataset.auth==='telegram';
@@ -39,3 +38,2 @@
 async function request(route,payload={}){
-  if(demo)return demo.report(payload);
   let path='api/admin/'+route;
@@ -50,5 +48,5 @@
 function render(data){
-  auth.hidden=true;dashboard.hidden=false;byId('logout').hidden=!!demo;
+  auth.hidden=true;dashboard.hidden=false;byId('logout').hidden=false;
   for(const id of ['total','active','tickets'])byId(id).textContent=data[id];
-  byId('result').textContent=data.winners.length?(demo?'Пример результатов на тестовых профилях.':'Проведён '+date(data.drawn)+' мск'):
+  byId('result').textContent=data.winners.length?('Проведён '+date(data.drawn)+' мск'):
     data.due?'Для выбора победителей нужны три разных участника с билетами. Если они уже есть, обновите страницу через минуту.':'Розыгрыш ещё не проводился.';
@@ -126,5 +124,3 @@
 byId('next').onclick=()=>{page++;load();};
-byId('demo').hidden=!demo;
-if(demo)addEventListener('storage',e=>{if(e.key===demo.key)load();});
-else {
+{
   addEventListener('pagehide',clear);
--- admin.css
+++ admin.css
@@ -24,3 +24,3 @@
 h2 span{margin-left:10px}
-#demo,.draw,#auth{background:#222;padding:20px;border-left:3px solid #3aaded;margin-bottom:24px}
+.draw,#auth{background:#222;padding:20px;border-left:3px solid #3aaded;margin-bottom:24px}
 #message:not(:empty){margin-bottom:20px;color:#ffad84}
DELTA
python3 -m py_compile "$base/new/server.py"
python3 - "$base" "$(systemctl show -p MainPID --value mshk-advent)" <<'PY'
import sqlite3,sys
from pathlib import Path
out=Path(sys.argv[1])
env=dict(v.split('=',1) for v in Path('/proc',sys.argv[2],'environ').read_text().split('\0') if '=' in v)
if env.get('AUTH_MODE')!='telegram' or env.get('LOCAL_DEMO')=='1':
    sys.exit('Проверьте режим Telegram')
path=Path(env.get('DB_PATH','data/advent.db')).resolve(strict=True)
with sqlite3.connect(path.as_uri()+'?mode=ro',uri=True) as src, sqlite3.connect(out/'backup.db') as dst:
    src.backup(dst)
    if dst.execute('pragma quick_check').fetchone()!=('ok',): sys.exit('Ошибка проверки базы')
    print('Свободных кодов на 21 декабря:', dst.execute('SELECT count(*) FROM codes WHERE NOT EXISTS (SELECT 1 FROM tickets WHERE personal=code)').fetchone()[0])
    missing=[k for k in 'ADMIN_TELEGRAM_IDS TG_HOOK_SECRET TIP_22 CODE_23 CODE_24 CODE_25 CODE_26 GIFT_27 TIP_27'.split() if not env.get(k,'').strip()]
    if missing: print('Не заполнено:',', '.join(missing))
print('Копия базы проверена')
PY
rollback(){
  trap - EXIT
  echo 'Ошибка обновления. Возвращаю прежние файлы'
  cp -p "$base/old/"* ./
  systemctl restart "${units[@]}"
  echo 'Прежние файлы возвращены'
  exit 1
}
trap rollback EXIT
for file in "${files[@]}"; do install -m 0644 "$base/new/$file" "$file"; done
systemctl restart "${units[@]}"
url=http://127.0.0.1:8796
for attempt in {1..15}; do
  sleep 1
  if curl -fsS --max-time 3 "$url/api/state" | grep -F '"opened"' >/dev/null &&
     curl -fsS --max-time 3 "$url/" | grep -F 'app.js?v=live4' >/dev/null &&
     curl -fsS --max-time 3 "$url/admin" | grep -F 'admin.js?v=staff2' >/dev/null &&
     curl -fsS --max-time 3 "$url/admin.js" -o /dev/null &&
     systemctl is-active --quiet mshk-advent-worker; then
    trap - EXIT
    echo 'МШК обновлено. Календарь, API и кабинет доступны.'
    exit 0
  fi
done
exit 1
