#!/bin/bash
set -euo pipefail
umask 077
cd /opt/mshk-advent
exec 9>/run/lock/mshk-release.lock
flock -n 9
systemctl is-active --quiet mshk-advent
base=$(mktemp -d /root/mshk-21.XXXXXXXX)
echo "Копия файлов $base"
files=(server.py admin.js admin.html)
mkdir "$base/new"
cp -p "${files[@]}" "$base/"
cp "${files[@]}" "$base/new/"
(
cd "$base/new"
python3 - <<'PY'
from pathlib import Path
def edit(file,old,new):
    p=Path(file)
    s=p.read_text()
    if s.count(old)!=1:
        raise SystemExit('Обновление остановлено до установки: '+file+' / '+old[:45])
    p.write_text(s.replace(old,new))
edit('server.py','def state(c, u):',"""def staff_window(c, u):
    if not u or not telegram() or now() >= datetime(2026,12,21,12,tzinfo=MSK).timestamp():
        return False
    row=c.execute('SELECT telegram_id FROM telegram_profiles WHERE uid=?',(u['id'],)).fetchone()
    return bool(row and allowed(str(row[0])))


def rehearsal(c, uid):
    if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='staff21'").fetchone():
        return c.execute('SELECT * FROM staff21 WHERE uid=?',(uid,)).fetchone()


def state(c, u):
    data=regular_state(c,u)
    if staff_window(c,u):
        data.update(today=21,available=True,question='Проверка МШК · '+DAYS[21]['question'],
                    profile=secret('staff21:'+str(u['id'])))
        sample=rehearsal(c,u['id'])
        if sample:
            data.update(opened=[21],gifts={21:dict(date=21,number=sample['number'],
                gift=DAYS[21]['gift'],tip='Проверка МШК. Билет не участвует в розыгрыше. Промокод не списан.')})
    return data


def regular_state(c, u):""")
old="        if request.json.get('profile') != secret('user:'+str(u['id'])):"
edit('server.py',old,"""        if staff_window(c,u):
            if day!=21 or request.json.get('profile')!=secret('staff21:'+str(u['id'])):
                abort(409,'Обновите календарь.')
            c.execute('CREATE TABLE IF NOT EXISTS staff21(uid INTEGER PRIMARY KEY, number TEXT, answer TEXT, created INTEGER)')
            c.execute('INSERT OR IGNORE INTO staff21 VALUES(?,?,?,?)',
                      (u['id'],'TEST-'+secrets.token_hex(5).upper(),answer,now()))
            return state(c,u)
"""+old)
old="            r['telegram']=tg[0] if tg else None"
edit('server.py',old,old+"""
            if now() < datetime(2026,12,21,12,tzinfo=MSK).timestamp():
                sample=rehearsal(c,r['id'])
                if sample:
                    r['staff21']=dict(sample)""")
old="    if(!u.tickets.length)add(answers,'p','Ответов пока нет.');"
edit('admin.js',old,"""    if(u.staff21){
      const test=add(answers,'article');
      add(test,'small','Проверка МШК · '+u.staff21.number+' · вне розыгрыша');
      add(test,'b',data.questions[21]);
      add(test,'p',u.staff21.answer);
    }else if(!u.tickets.length)add(answers,'p','Ответов пока нет.');""")
edit('admin.html','admin.js?v=staff2','admin.js?v=staff21')
PY
python3 -m py_compile server.py
)
rollback(){
 trap - EXIT
 echo 'Возврат предыдущей версии'
 for file in "${files[@]}"; do cp -p "$base/$file" "$file"; done
 systemctl restart mshk-advent
 exit 1
}
trap rollback EXIT
for file in "${files[@]}"; do install -m 0644 "$base/new/$file" "$file"; done
systemctl restart mshk-advent
for i in {1..12}; do
 sleep 1
 if curl -fsS --max-time 3 http://127.0.0.1:8796/api/state | grep -F '"opened"' >/dev/null &&
    curl -fsS --max-time 3 http://127.0.0.1:8796/admin | grep -F 'admin.js?v=staff21' >/dev/null; then
   trap - EXIT
   echo 'Проверка МШК включена до 21 декабря 12:00 МСК'
   exit 0
 fi
done
exit 1
