"""Loopback smoke test. Never loads production contacts or sends SMTP."""
import os
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

os.umask(0o077)
os.environ.update(LOCAL_DEMO='1', DB_PATH='data/local/test.db', APP_SECRET=secrets.token_hex(32),
                  MAIL_FROM='demo@example.test', ORIGIN='http://127.0.0.1:8795',
                  TIP_22='Тест', GIFT_27='Тест', TIP_27='Тест',
                  **{f'CODE_{d}':f'TEST{d}' for d in range(23,27)})
from manage import app, db, init, worker, check

if __name__ == '__main__':
    init()
    with db(True) as c:
        c.executemany('INSERT OR IGNORE INTO codes VALUES(?)', [(f'LOCAL{i}',) for i in range(100)])
    check()
    start = datetime(2026,12,21,12,tzinfo=timezone(timedelta(hours=3))).timestamp()
    offset = start-time.time()
    app.config['CLOCK'] = lambda: time.time()+offset
    threading.Thread(target=worker,daemon=True).start()
    app.run(host='127.0.0.1', port=8795, use_reloader=False)
