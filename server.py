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


def enqueue(c, key, email, subject, body):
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
                winners=json.loads(result[0]) if result else None)


@app.before_request
def guard():
    if request.method == 'POST':
        if not app.config['ORIGIN'] or request.headers.get('Origin') != app.config['ORIGIN']:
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
def home():
    html = (ROOT / 'index.html').read_text(encoding='utf-8')
    return html.replace('<script defer src="preview.js"></script>', '')


@app.get('/<file>')
def asset(file):
    if file not in {'app.js', 'style.css', 'mshk.svg', 'advent.ics', 'restore.jpg'} and not re.fullmatch(
            r'(?:MULLER(?:BLACK|BOLD|REGULAR)\.OTF|(?:alpina|aone|engineer|holy|kinopoisk|ornament|skuratov|soundtrack)\.png)', file):
        abort(404)
    return send_from_directory(ROOT, file, mimetype='text/javascript' if file.endswith('.js') else None)


@app.get('/api/state')
def status():
    with db() as c:
        return state(c, user(c))


def field(name, limit):
    v = request.json.get(name)
    if not isinstance(v, str) or not 1 <= len(v.strip()) <= limit or '\x00' in v:
        abort(400, 'Проверьте заполнение полей.')
    return v.strip()


@app.post('/api/code')
def code():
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
        challenge = secrets.token_hex(24)
        pin = f'{secrets.randbelow(1000000):06d}'
        c.execute('INSERT INTO challenges(id,email,ip,digest,created) VALUES(?,?,?,?,?)',
                  (challenge, email, ip, secret(challenge+pin), ts))
        enqueue(c, 'otp:'+challenge, email, 'Кинолента МШК · код входа',
                f'Код входа: {pin}\nОн действует 10 минут. Никому не сообщайте код. Если вы не запрашивали его, просто проигнорируйте письмо.')
    return dict(challenge=challenge)


@app.post('/api/verify')
def verify():
    challenge, pin = field('challenge', 48), field('pin', 6)
    with db(True) as c:
        row = c.execute('SELECT * FROM challenges WHERE id=? AND used=0 AND attempts<5 AND created>?',
                        (challenge, now()-600)).fetchone()
        if not row or not hmac.compare_digest(secret(challenge+pin), row['digest']):
            if row:
                c.execute('UPDATE challenges SET attempts=attempts+1 WHERE id=?', (challenge,))
            return jsonify(error='Код неверный или устарел. Проверьте письмо или запросите новый код.'), 400
        email = row['email']
        u = c.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
        if not u:
            if request.json.get('consent') is not True:
                abort(400, 'Для первого участия заполните форму в сегодняшнем кадре.')
            name, phone = field('name', 120), field('phone', 32)
            if len(name) < 2 or not re.fullmatch(r'[+0-9 ()-]+', phone) or not 10 <= len(re.sub(r'\D','',phone)) <= 15:
                abort(400, 'Проверьте имя и телефон.')
            c.execute('INSERT INTO users(email,name,phone,marketing,consent,created) VALUES(?,?,?,?,?,?)',
                      (email, name, phone, request.json.get('marketing') is True, '2026-v1', now()))
            u = c.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
        c.execute('UPDATE challenges SET used=1 WHERE email=?', (email,))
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
        gift['tip'] = os.environ[f'TIP_{day}']
        if day == 27:
            gift['gift'] = os.environ['GIFT_27']
    else:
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
