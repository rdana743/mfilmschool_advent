import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException

ROOT = Path(__file__).resolve().parent
DAYS = {d['date']: d for d in json.loads((ROOT / 'days.json').read_text())}
MSK = timezone(timedelta(hours=3))
app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=8192, DB=os.getenv('DB_PATH', 'data/advent.db'),
                  ORIGIN=os.getenv('ORIGIN', ''), CLOCK=time.time, DEV=os.getenv('LOCAL_DEMO') == '1')
COOKIE = 'mshk' if app.config['DEV'] else '__Host-mshk'


def now():
    return int(app.config['CLOCK']())


def calendar(ts):
    local = datetime.fromtimestamp(ts, MSK)
    n = (local.date() - datetime(2026, 12, 21).date()).days + 21
    return dict(today=max(20, min(n, 28)), available=n > 28 or (n >= 21 and local.hour >= 12),
                results=n > 28 or (n == 28 and local.hour >= 16))


@contextmanager
def db(write=False):
    conn = sqlite3.connect(app.config['DB'], timeout=10, isolation_level=None)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute('PRAGMA foreign_keys=ON')
        conn.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
        yield conn
        conn.commit()
    finally:
        conn.close()


def init():
    path = Path(app.config['DB'])
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with db() as c:
        c.executescript((ROOT / 'schema.sql').read_text())
    path.chmod(0o600)


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def secret(s):
    return hmac.new(os.environ['APP_SECRET'].encode(), s.encode(), 'sha256').hexdigest()


def telegram():
    return os.getenv('AUTH_MODE')=='telegram'


def enqueue(c, key, email, subject, body):
    if telegram():
        return
    c.execute('INSERT INTO mail(id,recipient,subject,body,created,due) VALUES(?,?,?,?,?,?)',
              (key, email, subject, body, now(), now()))


def token():
    return digest(request.cookies.get(COOKIE, ''))


def user(c):
    return c.execute('SELECT users.* FROM sessions JOIN users ON users.id=uid WHERE digest=? AND expires>?',
                     (token(), now())).fetchone()


def discount(count):
    return 10 if count >= 6 else 5 if count >= 3 else 0


def state(c, u):
    data = calendar(now())
    day = DAYS.get(data['today']) if data['available'] else None
    gifts = {}
    if u:
        for ticket in c.execute('SELECT * FROM tickets WHERE uid=? ORDER BY day', (u['id'],)):
            gifts[ticket['day']] = dict(json.loads(ticket['gift']), number=ticket['number'])
    result = c.execute('SELECT winners FROM draw').fetchone() if data['results'] else None
    paused = bool(data['results'] and not result and c.execute('SELECT count(DISTINCT uid) FROM tickets').fetchone()[0]<3)
    return dict(data, paused=paused, profile=secret('user:'+str(u['id'])) if u else None, question=day and day['question'], registered=bool(u), gifts=gifts,
                opened=list(gifts), discount=discount(len(gifts)),
                winners=[g['number'] for g in gifts.values() if g['number'] in json.loads(result[0])] if result else None)


@app.before_request
def guard():
    if request.method == 'POST':
        if request.path=='/api/telegram/webhook':
            key=os.getenv('TG_HOOK_SECRET','')
            if not telegram() or not key or not hmac.compare_digest(key,request.headers.get('X-Telegram-Bot-Api-Secret-Token','')):
                abort(403)
            return
        if telegram() and request.path in ('/api/code','/api/verify','/api/admin/code','/api/admin/verify'):
            abort(404)
        origin = request.headers.get('Origin')
        staff = app.config['ORIGIN']
        public = os.getenv('LANDING_ORIGIN') or staff
        if not origin or origin not in (staff, public):
            abort(403)
        if origin != staff and (request.path.startswith('/api/admin/') or
                                request.path not in ('/api/claim','/api/logout','/api/telegram/start','/api/telegram/verify','/api/code','/api/verify')):
            abort(403)
        if not request.is_json or not isinstance(request.get_json(silent=True), dict):
            abort(400)


@app.after_request
def headers(response):
    response.headers.update({'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                             'Referrer-Policy': 'no-referrer',
                             'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"})
    return response


@app.errorhandler(HTTPException)
def error(e):
    return jsonify(error=e.description if e.description != type(e).description else 'Запрос отклонён.'), e.code


@app.get('/')
@app.get('/admin')
@app.get('/admin.html')
def home():
    html = (ROOT / ('index.html' if request.path=='/' else '_huma/admin.html')).read_text(encoding='utf-8')
    if telegram():
        html=html.replace('<html lang="ru">','<html lang="ru" data-auth="telegram">')
    elif request.path == '/':
        html=html.replace(' data-auth="telegram"', '').replace('Один аккаунт Telegram','Один подтверждённый адрес почты')
    return re.sub(r'<script src="pages[.]js[^"]*"></script>', '',html)


@app.get('/<file>')
def asset(file):
    if file not in {'admin.js', 'admin.css', 'app.js', 'style.css', 'mshk.svg', 'advent.ics', 'restore.jpg'} and not re.fullmatch(
            r'(?:MULLER(?:BLACK|BOLD|REGULAR)\.OTF|(?:alpina|aone|engineer|holy|kinopoisk|ornament|skuratov|soundtrack)\.png)', file):
        abort(404)
    return send_from_directory(ROOT / '_huma' if file.startswith('admin.') else ROOT, file, mimetype='text/javascript' if file.endswith('.js') else None)


@app.get('/api/state')
def status():
    with db() as c:
        return state(c, user(c))


def field(name, limit):
    v = request.json.get(name)
    if not isinstance(v, str) or not 1 <= len(v.strip()) <= limit or '\x00' in v:
        abort(400, 'Проверьте заполнение полей.')
    return v.strip()


ADMIN_COOKIE = COOKIE + '-admin'


def allowed(email):
    if telegram():
        return bool(email) and email in {v.strip() for v in os.getenv('ADMIN_TELEGRAM_IDS','').split(',')}
    return bool(email) and email in {v.strip().lower() for v in os.getenv('ADMIN_EMAILS','').split(',')}


@app.post('/api/admin/code')
@app.post('/api/code')
def code():
    admin = request.path == '/api/admin/code'
    email = field('email', 254).lower()
    if not re.fullmatch(r"[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,63}", email, re.ASCII):
        abort(400, 'Проверьте адрес электронной почты.')
    ip = secret(request.remote_addr or 'local')
    with db(True) as c:
        ts = now()
        if (c.execute('SELECT count(*) FROM challenges WHERE ip=? AND created>?', (ip, ts-3600)).fetchone()[0] >= 100
                or c.execute('SELECT count(*) FROM challenges WHERE email=? AND created>?', (email, ts-3600)).fetchone()[0] >= 6
                or c.execute('SELECT 1 FROM challenges WHERE email=? AND created>?', (email, ts-60)).fetchone()):
            abort(429, 'Слишком много запросов. Попробуйте позже.')
        challenge = ('adm-' if admin else '') + secrets.token_hex(22)
        if admin and not allowed(email):
            return dict(challenge=challenge)
        pin = f'{secrets.randbelow(1000000):06d}'
        c.execute('INSERT INTO challenges(id,email,ip,digest,created) VALUES(?,?,?,?,?)',
                  (challenge, email, ip, secret(challenge+pin), ts))
        enqueue(c, 'otp:'+challenge, email, 'МШК · код входа в административную панель' if admin else 'Кинолента МШК · код входа',
                f'Код входа: {pin}\nОн действует 10 минут. Никому не сообщайте код. Если вы не запрашивали его, просто проигнорируйте письмо.')
    return dict(challenge=challenge)


@app.post('/api/admin/verify')
@app.post('/api/verify')
def verify():
    challenge, pin = field('challenge', 48), field('pin', 6)
    admin = request.path == '/api/admin/verify'
    if challenge.startswith('adm-') != admin:
        abort(403)
    with db(True) as c:
        row = c.execute('SELECT * FROM challenges WHERE id=? AND used=0 AND attempts<5 AND created>?',
                        (challenge, now()-600)).fetchone()
        if not row or not hmac.compare_digest(secret(challenge+pin), row['digest']):
            if row:
                c.execute('UPDATE challenges SET attempts=attempts+1 WHERE id=?', (challenge,))
            return jsonify(error='Код неверный или устарел. Проверьте письмо или запросите новый код.'), 400
        email = row['email']
        if admin:
            if not allowed(email):
                abort(403)
            c.execute("UPDATE challenges SET used=1 WHERE email=? AND id LIKE 'adm-%'", (email,))
            sid = secrets.token_urlsafe(32)
            c.execute('DELETE FROM admin_sessions WHERE expires<=? OR digest=?', (now(), admin_token()))
            c.execute('INSERT INTO admin_sessions VALUES(?,?,?)', (digest(sid),email,now()+3600))
            response = jsonify(ok=True)
            response.set_cookie(ADMIN_COOKIE, sid, max_age=3600, secure=not app.config['DEV'],
                                httponly=True, samesite='Strict')
            return response
        u = c.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
        if not u:
            if request.json.get('consent') is not True:
                abort(400, 'Этот адрес ещё не зарегистрирован. Нажмите «Зарегистрироваться».')
            name, phone = field('name', 120), field('phone', 32)
            if len(name) < 2 or not re.fullmatch(r'[+0-9 ()-]+', phone) or not 10 <= len(re.sub(r'\D','',phone)) <= 15:
                abort(400, 'Проверьте имя и телефон.')
            c.execute('INSERT INTO users(email,name,phone,marketing,consent,created) VALUES(?,?,?,?,?,?)',
                      (email, name, phone, request.json.get('marketing') is True, '2026-v1', now()))
            u = c.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
        c.execute("UPDATE challenges SET used=1 WHERE email=? AND id NOT LIKE 'adm-%'", (email,))
        sid = secrets.token_urlsafe(32)
        life = 30*86400
        c.execute('INSERT INTO sessions VALUES(?,?,?)', (digest(sid), u['id'], now()+life))
        response = jsonify(state(c, u))
        response.set_cookie(COOKIE, sid, max_age=life, httponly=True, secure=not app.config['DEV'], samesite='Lax')
        return response


@app.post('/api/logout')
def logout():
    with db(True) as c:
        c.execute('DELETE FROM sessions WHERE digest=?', (token(),))
        response = jsonify(state(c, None))
        response.delete_cookie(COOKIE, secure=not app.config['DEV'])
        return response


def reward(c, day):
    gift = DAYS[day].copy()
    personal = None
    if day == 21:
        row = c.execute('SELECT code FROM codes WHERE NOT EXISTS (SELECT 1 FROM tickets WHERE personal=code) LIMIT 1').fetchone()
        if not row:
            abort(503, 'Персональные коды закончились. Попробуйте позже.')
        personal = gift['code'] = row[0]
    elif day in (22, 27):
        if not os.getenv(f'TIP_{day}') or (day==27 and not os.getenv('GIFT_27')):
            abort(503,'Подарок пока недоступен. Попробуйте позже.')
        gift['tip'] = os.environ[f'TIP_{day}']
        if day == 27:
            gift['gift'] = os.environ['GIFT_27']
    else:
        if not os.getenv(f'CODE_{day}'):
            abort(503,'Подарок пока недоступен. Попробуйте позже.')
        gift['code'] = os.environ[f'CODE_{day}']
    return gift, personal


@app.post('/api/claim')
def claim():
    day = request.json.get('day')
    if type(day) is not int or day not in DAYS:
        abort(400)
    answer = field('answer', 500)
    with db(True) as c:
        u = user(c)
        if not u:
            abort(401, 'Войдите повторно.')
        if request.json.get('profile') != secret('user:'+str(u['id'])):
            abort(409, 'Профиль изменился. Откройте кадр заново.')
        if c.execute('SELECT 1 FROM tickets WHERE uid=? AND day=?', (u['id'], day)).fetchone():
            return state(c, u)
        clock = calendar(now())
        if not clock['available'] or clock['today'] != day:
            abort(409, 'Кадр закрыт. Ответ принимается только в день открытия до полуночи по Москве.')
        gift, personal = reward(c, day)
        number = secrets.token_hex(6).upper()
        c.execute('INSERT INTO tickets VALUES(?,?,?,?,?,?,?)',
                  (number, u['id'], day, answer, json.dumps(gift, ensure_ascii=False), personal, now()))
        data = state(c, u)
        lines = [gift['gift'], gift['tip'], gift.get('href'), 'Промокод: '+gift['code'] if gift.get('code') else '',
                 'Билет № '+number, f"Билетов: {len(data['opened'])} из 7. Скидка на обучение: {data['discount']}%.",
                 'Итоги 28 декабря в 16:00 мск. '+app.config['ORIGIN']]
        enqueue(c, 'gift:'+number, u['email'], f'Кинолента МШК · подарок за {day} декабря', '\n'.join(filter(None, lines)))
        return data


def admin_token():
    return digest(request.cookies.get(ADMIN_COOKIE, ''))


@app.post('/api/admin/logout')
def admin_logout():
    with db(True) as c:
        c.execute('DELETE FROM admin_sessions WHERE digest=?', (admin_token(),))
    response = jsonify(ok=True)
    response.delete_cookie(ADMIN_COOKIE, secure=not app.config['DEV'])
    return response


@app.post('/api/admin/report')
def report():
    with db() as c:
        session = c.execute('SELECT email FROM admin_sessions WHERE digest=? AND expires>?',
                            (admin_token(), now())).fetchone()
        if not session or not allowed(session['email']):
            abort(401, 'Войдите с почты администратора.')
        query = str(request.json.get('q',''))[:150].strip().casefold()
        page = request.json.get('page',1)
        if type(page) is not int or not 1 <= page <= 1000000:
            abort(400)
        c.create_function('fold',1,str.casefold)
        draw = c.execute('SELECT * FROM draw').fetchone()
        winners = []
        if draw:
            for number in json.loads(draw['winners']):
                winners.append(dict(c.execute('''SELECT users.id,name,email,phone,number FROM tickets
                    JOIN users ON users.id=tickets.uid WHERE number=?''',(number,)).fetchone()))
        base = ''' FROM users u WHERE ?='' OR instr(fold(u.name||' '||u.email||' '||u.phone),?)
                   OR EXISTS(SELECT 1 FROM tickets WHERE uid=u.id AND instr(fold(number||' '||answer),?))'''
        args = (query,query,query)
        total = c.execute('SELECT count(*) FROM users').fetchone()[0]
        matched = c.execute('SELECT count(*)'+base,args).fetchone()[0] if query else total
        rows = [dict(r) for r in c.execute('SELECT id,name,email,phone,created,marketing'+base+
                    ' ORDER BY id DESC LIMIT 25 OFFSET ?',(*args,(page-1)*25))]
        for r in rows:
            tg=c.execute('SELECT telegram_id FROM telegram_profiles WHERE uid=?',(r['id'],)).fetchone()
            r['telegram']=tg[0] if tg else None
            r['tickets'] = [dict(t) for t in c.execute(
                'SELECT number,day,answer,created FROM tickets WHERE uid=? ORDER BY day',(r['id'],))]
            r['discount'] = discount(len(r['tickets']))
        tickets, active = c.execute('SELECT count(*),count(DISTINCT uid) FROM tickets').fetchone()
        return dict(total=total,matched=matched,tickets=tickets,active=active,rows=rows,
                    questions={k:v['question'] for k,v in DAYS.items()},winners=winners,
                    drawn=draw['created'] if draw else None, due=calendar(now())['results'])


@app.post('/api/telegram/start')
def telegram_start():
    if not telegram():
        abort(404)
    ip=secret(request.remote_addr or 'local')
    admin=request.json.get('admin') is True
    if admin and request.headers.get('Origin') != app.config['ORIGIN']:
        abort(403)
    with db(True) as c:
        c.execute('DELETE FROM telegram_codes WHERE created<=?',(now()-600,))
        if c.execute('SELECT count(*) FROM telegram_codes WHERE ip=?',(ip,)).fetchone()[0]>=100:
            abort(429,'Слишком много попыток. Попробуйте позже.')
        challenge=secrets.token_urlsafe(24)
        c.execute('INSERT INTO telegram_codes(id,created,admin,ip) VALUES(?,?,?,?)',(challenge,now(),admin,ip))
    return dict(challenge=challenge)


@app.post('/api/telegram/webhook')
def telegram_hook():
    msg=request.json.get('message') or {}
    chat=msg.get('chat') or {}
    sender=(msg.get('from') or {}).get('id')
    if not sender or chat.get('type')!='private' or chat.get('id')!=sender:
        return '',204
    uid=str(sender)
    def reply(text):
        return jsonify(method='sendMessage',chat_id=sender,text=text)
    text=msg.get('text','').strip()
    if text=='/id':
        return reply('Ваш Telegram ID: '+uid)
    if not re.fullmatch(r'/start [a-zA-Z0-9_-]{32}',text):
        return reply('Кинолента МШК · войдите через кнопку на сайте '+os.environ['SITE_URL']+
                     '\nЧтобы узнать свой Telegram ID, отправьте /id.')
    challenge=text.split()[1]
    with db(True) as c:
        row=c.execute('SELECT * FROM telegram_codes WHERE id=? AND used=0 AND created>? AND attempts<5',
                      (challenge,now()-600)).fetchone()
        if not row or row['telegram_id'] not in (None,uid):
            return reply('Ссылка устарела. Запросите новый код на сайте.')
        if row['admin'] and not allowed(uid):
            return reply('Доступ к админке не назначен. Ваш Telegram ID: '+uid)
        pin=str(int(secret('tg-pin:'+challenge+':'+uid),16)%1000000).zfill(6)
        c.execute('UPDATE telegram_codes SET telegram_id=?,digest=? WHERE id=?',(uid,secret(challenge+pin),challenge))
    purpose='в админку' if row['admin'] else 'в календарь'
    return reply(f'Код входа {purpose}: {pin}\nВведите его на сайте МШК в течение 10 минут. Никому не сообщайте код.')


@app.post('/api/telegram/verify')
def telegram_verify():
    if not telegram():
        abort(404)
    challenge,pin=field('challenge',32),field('pin',6)
    with db(True) as c:
        row=c.execute('SELECT * FROM telegram_codes WHERE id=? AND created>? AND used=0 AND attempts<5',
                      (challenge,now()-600)).fetchone()
        if not row or not row['digest'] or not hmac.compare_digest(row['digest'],secret(challenge+pin)):
            if row:
                c.execute('UPDATE telegram_codes SET attempts=attempts+1 WHERE id=?',(challenge,))
            return jsonify(error='Проверьте код в боте. Если он устарел, запросите новый.'),400
        uid=row['telegram_id']
        sid=secrets.token_urlsafe(32)
        if row['admin']:
            if request.headers.get('Origin') != app.config['ORIGIN']:
                abort(403)
            if not allowed(uid):
                abort(403)
            cookie,life=ADMIN_COOKIE,3600
            c.execute('DELETE FROM admin_sessions WHERE digest=? OR expires<=?',(admin_token(),now()))
            c.execute('INSERT INTO admin_sessions VALUES(?,?,?)',(digest(sid),uid,now()+life))
            response=jsonify(ok=True)
        else:
            cookie,life=COOKIE,30*86400
            u=c.execute('SELECT users.* FROM telegram_profiles JOIN users ON users.id=uid WHERE telegram_id=?',(uid,)).fetchone()
            if not u:
                if request.json.get('consent') is not True:
                    abort(400,'Профиля ещё нет. Вернитесь к регистрации.')
                name,phone,email=field('name',120),field('phone',32),field('email',254).lower()
                if len(name)<2 or not re.fullmatch(r'[+0-9 ()-]+',phone) or not 10<=len(re.sub(r'\D','',phone))<=15:
                    abort(400,'Проверьте имя и телефон.')
                if not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+',email):
                    abort(400,'Проверьте адрес почты.')
                if c.execute('SELECT 1 FROM users WHERE email=?',(email,)).fetchone():
                    abort(409,'Этот адрес уже указан. Войдите через исходный аккаунт Telegram или укажите другой адрес.')
                user_id=c.execute('INSERT INTO users(email,name,phone,marketing,consent,created) VALUES(?,?,?,?,?,?)',
                                  (email,name,phone,request.json.get('marketing') is True,'tg-2026-v1',now())).lastrowid
                c.execute('INSERT INTO telegram_profiles VALUES(?,?)',(uid,user_id))
                u=c.execute('SELECT * FROM users WHERE id=?',(user_id,)).fetchone()
            c.execute('INSERT INTO sessions VALUES(?,?,?)',(digest(sid),u['id'],now()+life))
            response=jsonify(state(c,u))
        c.execute('UPDATE telegram_codes SET used=1 WHERE id=?',(challenge,))
        response.set_cookie(cookie,sid,max_age=life,secure=not app.config['DEV'],httponly=True,
                            samesite='Strict' if row['admin'] else 'Lax')
        return response
