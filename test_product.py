import os
import re
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from email import policy
from email.parser import BytesParser
from pathlib import Path
from unittest.mock import patch

from server import app, db, init, MSK
import manage

ORIGIN = 'http://127.0.0.1:8795'


def post(client, route, **data):
    if route=='claim' and 'profile' not in data:
        data['profile']=client.get('/api/state').json['profile']
    return client.post('/api/'+route, json=data, headers={'Origin': ORIGIN})


class Product(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        env = patch.dict(os.environ, APP_SECRET='t'*40, MAIL_FROM='demo@example.test', TIP_22='A', GIFT_27='B',
                         TIP_27='C', CODE_23='test23', CODE_24='test24', CODE_25='test25', CODE_26='test26')
        env.start()
        self.addCleanup(env.stop)
        self.setdate(21)
        config = patch.dict(app.config, TESTING=True, DEV=True, DB=str(self.directory/'test.db'),
                            ORIGIN=ORIGIN, CLOCK=lambda:self.ts)
        config.start()
        self.addCleanup(config.stop)
        init()
        with db(True) as c:
            c.executemany('INSERT INTO codes VALUES(?)',[(f'code{i}',) for i in range(10)])

    def setdate(self,d,h=12,m=0):
        self.ts = int(datetime(2026,12,d,h,m,tzinfo=MSK).timestamp())

    def pin(self,client,n):
        email=f'u{n}@example.test'
        challenge=post(client,'code',email=email).json['challenge']
        while manage.send_one():
            pass
        for file in (self.directory/'mailbox').glob('*.eml'):
            msg=BytesParser(policy=policy.default).parsebytes(file.read_bytes())
            if str(msg['To'])==email and 'код входа' in msg['Subject']:
                file.unlink()
                return dict(challenge=challenge,pin=re.search(r'\d{6}',msg.get_content())[0])
        self.fail()

    def register(self,n):
        client=app.test_client()
        args=self.pin(client,n)
        result=post(client,'verify',**args,name='Тест',phone='+79990000000',consent=True)
        self.assertTrue(result.json['registered'])
        self.assertEqual(post(client,'verify',**args).status_code,400)
        return client

    def test_static_only_preview(self):
        client=app.test_client()
        root=Path(__file__).parent
        self.assertIn('src="preview.js"', (root/'index.html').read_text())
        self.assertIn((root/'days.json').read_text().strip(), (root/'preview.js').read_text())
        for path in ['/', '/?preview=1']:
            html=client.get(path).get_data(as_text=True)
            self.assertNotIn('preview.js',html)
            self.assertIn('src="app.js"',html)
        self.assertEqual(client.get('/preview.js').status_code,404)
        with client.get('/app.js') as js:
            self.assertEqual(js.status_code,200)
        self.assertEqual(client.get('/api/state').json['opened'],[])

    def test_calendar_and_login(self):
        a=self.register(1)
        for day,hour,minute,ok in [(21,11,59,False),(21,12,0,True),(22,0,0,False),(22,23,59,True)]:
            self.setdate(day,hour,minute)
            self.assertEqual(post(a,'claim',day=day,answer='Да').status_code,200 if ok else 409)
        self.setdate(24)
        self.assertEqual(post(a,'claim',day=23,answer='Да').status_code,409)
        self.assertEqual(post(a,'claim',day=25,answer='Да').status_code,409)
        post(a,'logout')
        self.assertEqual(a.get('/api/state').json['opened'],[])
        b=app.test_client()
        self.assertEqual(post(b,'verify',**self.pin(b,1)).json['opened'],[21,22])
        self.assertEqual(post(b,'claim',day=24,answer='Фильм').json['discount'],5)

    def test_limits(self):
        a=app.test_client()
        self.assertEqual(a.post('/api/code',json={}).status_code,403)
        self.assertEqual(post(a,'claim',day=21,answer='x').status_code,401)
        self.assertEqual(a.get('/server.py').status_code,404)
        args=self.pin(a,2)
        self.assertEqual(post(a,'code',email='u2@example.test').status_code,429)
        for _ in range(5):
            self.assertEqual(post(a,'verify',challenge=args['challenge'],pin='abcdef').status_code,400)
        self.assertEqual(post(a,'verify',**args,consent=True,name='Тест',phone='1234567890').status_code,400)
        args=self.pin(a,3)
        self.ts+=600
        self.assertEqual(post(a,'verify',**args,consent=True,name='Тест',phone='1234567890').status_code,400)

    def test_race_and_mail(self):
        a=self.register(1)
        cookie=a.get_cookie(manage_cookie()).value
        def submit(i):
            client=app.test_client()
            client.set_cookie(manage_cookie(),cookie)
            return post(client,'claim',day=21,answer=str(i)).json['gifts']['21']['number']
        with ThreadPoolExecutor(8) as pool:
            self.assertEqual(len(set(pool.map(submit,range(16)))),1)
        with patch.object(manage,'deliver',side_effect=OSError):
            manage.send_one()
        self.ts+=15
        manage.send_one()
        with db() as c:
            self.assertEqual(tuple(c.execute("SELECT count(*),status,tries FROM mail WHERE id LIKE 'gift:%'").fetchone()),(1,'sent',2))
        with db(True) as c:
            c.execute('DELETE FROM codes WHERE code NOT IN (SELECT personal FROM tickets)')
        self.assertEqual(post(self.register(2),'claim',day=21,answer='A').status_code,503)

    def test_paused_and_changed_profile(self):
        a=self.register(1)
        self.assertEqual(post(a,'claim',day=21,answer='Да',profile='wrong').status_code,409)
        post(a,'claim',day=21,answer='Да')
        self.setdate(28,16)
        manage.draw()
        self.assertTrue(a.get('/api/state').json['paused'])
        self.assertIsNone(a.get('/api/state').json['winners'])

    def test_smtp_and_backup(self):
        a=self.register(3)
        post(a,'claim',day=21,answer='Да')
        with patch.dict(app.config,DEV=False), patch.dict(os.environ,SMTP_HOST='smtp.example.test',
                SMTP_PORT='587',SMTP_USER='sender',SMTP_PASSWORD='local-test'), patch('manage.smtplib.SMTP') as mock:
            self.assertTrue(manage.send_one())
            client=mock.return_value
            client.starttls.assert_called_once()
            client.login.assert_called_once()
            msg=client.send_message.call_args.args[0]
            self.assertIn('code0',msg.get_content())
            self.assertEqual(str(msg['To']),'u3@example.test')
        dest=str(self.directory/'backup.db')
        with patch('sys.argv',['manage.py','backup',dest]):
            manage.main('backup')
        with patch.dict(app.config,DB=dest):
            self.assertEqual(a.get('/api/state').json['opened'],[21])

    def test_draw(self):
        users=[self.register(i) for i in range(5)]
        codes=set()
        for d in range(21,28):
            self.setdate(d)
            for u in users if d==21 else users[:2]:
                data=post(u,'claim',day=d,answer='Фильм').json
                codes.add(data['gifts']['21']['code'])
        self.assertEqual(len(codes),5)
        self.assertEqual(data['discount'],10)
        self.setdate(28,15,59)
        manage.draw()
        self.assertIsNone(users[0].get('/api/state').json['winners'])
        self.setdate(28,16)
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(lambda _:manage.draw(),range(8)))
        result=app.test_client().get('/api/state').json
        self.assertEqual(len(result['winners']),3)
        self.assertFalse(result['gifts'])
        with db() as c:
            self.assertEqual(c.execute('SELECT count(DISTINCT uid) FROM tickets WHERE number IN (?,?,?)',result['winners']).fetchone()[0],3)
            self.assertEqual(c.execute("SELECT count(*) FROM mail WHERE id LIKE 'winner:%'").fetchone()[0],3)
            self.assertEqual(c.execute('SELECT total FROM draw').fetchone()[0],17)
        manage.main('winners')
        manage.draw()
        self.assertEqual(result['winners'],users[1].get('/api/state').json['winners'])


def manage_cookie():
    from server import COOKIE
    return COOKIE
