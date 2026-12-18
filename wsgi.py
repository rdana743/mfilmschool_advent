import os
from werkzeug.middleware.proxy_fix import ProxyFix
from manage import app, init, check

os.umask(0o077)
if app.config['DEV']:
    raise RuntimeError('LOCAL_DEMO is forbidden in production')
init()
check()
if os.getenv('TRUST_ONE_PROXY') == '1':
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=0)
