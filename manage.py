"""Operations run on the server only. No HTTP endpoints for administration."""
import json
import os
import secrets
import smtplib
import sqlite3
import ssl
import sys
import time
from email.message import EmailMessage
from email.utils import formatdate
from pathlib import Path
from server import telegram, app, calendar, db, digest, enqueue, init, now


def draw():
    if not calendar(now())['results']:
        return
    with db(True) as c:
        if c.execute('SELECT 1 FROM draw').fetchone():
            return
        pool = c.execute('SELECT number,uid,email FROM tickets JOIN users ON users.id=uid ORDER BY number').fetchall()
        participants = len({r['uid'] for r in pool})
        if participants < 3:
            return
        eligible, winners = pool, []
        for _ in range(3):
            selected = secrets.choice(eligible)
            number = selected['number']
            winners.append(number)
            eligible = [r for r in eligible if r['uid'] != selected['uid']]
            enqueue(c, 'winner:'+number, selected['email'], 'Вы выиграли подарок Московской школы кино!',
                    f'Поздравляем! Ваш билет № {number} выиграл подарочный набор МШК. '
                    'Мы свяжемся с вами по контактам из анкеты.\nИтоги: '+app.config['ORIGIN'])
        fingerprint = digest('\n'.join(f"{r['number']}:{r['uid']}" for r in pool))
        c.execute('INSERT INTO draw VALUES(1,?,?,?,?,?)', (now(), len(pool), participants, fingerprint, json.dumps(winners)))


def deliver(row):
    msg = EmailMessage()
    msg['From'] = os.environ['MAIL_FROM']
    msg['To'] = row['recipient']
    msg['Subject'] = row['subject']
    msg['Date'] = formatdate(localtime=False)
    msg['Message-ID'] = f"<{digest(row['id'])}@{msg['From'].addresses[0].domain}>"
    msg.set_content(row['body'])
    if app.config['DEV']:
        directory = Path(app.config['DB']).parent / 'mailbox'
        directory.mkdir(mode=0o700, exist_ok=True)
        (directory/(digest(row['id'])+'.eml')).write_bytes(msg.as_bytes())
        return
    ctx = ssl.create_default_context()
    host, port = os.environ['SMTP_HOST'], int(os.environ['SMTP_PORT'])
    if port == 465:
        client = smtplib.SMTP_SSL(host, port, context=ctx, timeout=12)
    else:
        client = smtplib.SMTP(host, port, timeout=12)
    with client:
        if port != 465:
            client.starttls(context=ctx)
        client.login(os.environ['SMTP_USER'], os.environ['SMTP_PASSWORD'])
        client.send_message(msg)


def send_one():
    with db(True) as c:
        ts = now()
        row = c.execute("""SELECT * FROM mail WHERE status='queued' AND due<=?
                         ORDER BY (id LIKE 'otp:%') DESC, created LIMIT 1""", (ts,)).fetchone()
        if not row:
            return False
        key = row['id']
        if key.startswith('otp:') and not c.execute(
                'SELECT 1 FROM challenges WHERE id=? AND used=0 AND created>?', (key[4:], ts-600)).fetchone():
            c.execute("UPDATE mail SET status='expired',body='' WHERE id=?", (key,))
            return True
        c.execute('UPDATE mail SET due=?,tries=tries+1 WHERE id=?', (ts+180, key))
    try:
        deliver(row)
    except Exception as exc:
        print('SMTP:', type(exc).__name__, file=sys.stderr, flush=True)
        with db(True) as c:
            c.execute("UPDATE mail SET due=?,status=CASE WHEN tries>=12 THEN 'failed' ELSE 'queued' END WHERE id=?",
                      (now()+min(3600, 10*2**row['tries']), key))
    else:
        with db(True) as c:
            c.execute("UPDATE mail SET status='sent',body='' WHERE id=?", (key,))
    return True


def worker():
    last_cleanup = 0
    while True:
        draw()
        if now()-last_cleanup >= 300:
            with db(True) as c:
                c.execute('DELETE FROM sessions WHERE expires<=?', (now(),))
                c.execute('DELETE FROM challenges WHERE created<=?', (now()-3600,))
                c.execute("DELETE FROM mail WHERE id LIKE 'otp:%' AND created<=?", (now()-600,))
            last_cleanup = now()
        if telegram() or not send_one():
            time.sleep(1)


def check():
    if telegram():
        if not os.getenv('TG_HOOK_SECRET') or len(os.getenv('APP_SECRET',''))<32 or not os.getenv('SITE_URL','').startswith('https://') or not app.config['ORIGIN'].startswith('https://'):
            sys.exit('Не настроены параметры Telegram и HTTPS')
        return
    required = 'APP_SECRET ORIGIN MAIL_FROM TIP_22 GIFT_27 TIP_27 CODE_23 CODE_24 CODE_25 CODE_26'.split()
    if not app.config['DEV']:
        required += 'SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD'.split()
    missing = [k for k in required if not os.getenv(k)]
    if missing:
        sys.exit('Нет настроек: '+', '.join(missing))
    if len(os.environ['APP_SECRET']) < 32:
        sys.exit('APP_SECRET слишком короткий')
    if app.config['DEV']:
        if not app.config['ORIGIN'].startswith(('http://127.0.0.1:', 'http://localhost:')):
            sys.exit('Тестовый режим только для localhost')
    elif not app.config['ORIGIN'].startswith('https://') or app.config['ORIGIN'].endswith('/'):
        sys.exit('ORIGIN должен быть HTTPS без конечного слеша')
    with db() as c:
        if not c.execute('SELECT 1 FROM codes').fetchone():
            sys.exit('Загрузите персональные коды')


def main(command):
    os.umask(0o077)
    if command == 'ready':
        check()
        if not telegram() or app.config['DEV']:
            sys.exit('Требуется AUTH_MODE=telegram без LOCAL_DEMO')
        if not Path(app.config['DB']).is_file():
            sys.exit('Проверьте DB_PATH. Рабочая база не найдена')
        missing = [k for k in ('CODE_23','CODE_24','CODE_25','CODE_26','TIP_22','TIP_27','GIFT_27')
                   if not os.getenv(k,'').strip()]
        ids = os.getenv('ADMIN_TELEGRAM_IDS','').split(',')
        if not all(v.strip().isdigit() and int(v.strip()) > 0 for v in ids):
            missing.append('ADMIN_TELEGRAM_IDS')
        with db() as c:
            remaining = c.execute('SELECT count(*) FROM codes WHERE NOT EXISTS '
                                  '(SELECT 1 FROM tickets WHERE personal=code)').fetchone()[0]
        print('Остаток персональных кодов:', remaining)
        if not remaining:
            missing.append('коды 21 декабря')
        if missing:
            sys.exit('Требуется настроить: '+', '.join(missing))
        print('Настройки Telegram, администраторов и подарков заполнены')
        return
    init()
    if command == 'import':
        with db(True) as c:
            c.executemany('INSERT OR IGNORE INTO codes VALUES(?)', ((line.strip(),) for line in sys.stdin if line.strip()))
            print('Добавлено кодов:', c.total_changes)
    elif command == 'worker':
        check()
        worker()
    elif command == 'check':
        check()
    elif command == 'status':
        with db() as c:
            for table in ('users', 'tickets', 'codes'):
                print(table, c.execute('SELECT count(*) FROM '+table).fetchone()[0])
            if telegram():
                print('Не хватает параметров подарков:',[k for k in ('CODE_23','CODE_24','CODE_25','CODE_26','TIP_22','TIP_27','GIFT_27') if not os.getenv(k)])
            print('Письма:', dict(c.execute('SELECT status,count(*) FROM mail GROUP BY status')))
            print('Розыгрыш:', dict(c.execute('SELECT * FROM draw').fetchone() or {}))
    elif command == 'winners':
        with db() as c:
            for row in c.execute('SELECT number,name,email,phone FROM draw,json_each(draw.winners) w JOIN tickets ON tickets.number=w.value JOIN users ON users.id=tickets.uid'):
                print(json.dumps(dict(row), ensure_ascii=False))
    elif command == 'retry':
        with db(True) as c:
            c.execute("UPDATE mail SET tries=0,status='queued',due=? WHERE status='failed' AND id NOT LIKE 'otp:%'", (now(),))
    elif command == 'backup':
        target = Path(sys.argv[2])
        target.touch(exist_ok=False)
        with sqlite3.connect(app.config['DB']) as src, sqlite3.connect(target) as dst:
            src.backup(dst)
    else:
        sys.exit('ready | check | import | worker | status | winners | retry | backup FILE')


if __name__ == '__main__':
    main(sys.argv[1])
