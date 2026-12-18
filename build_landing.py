"""Build only participant assets for the school server."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re

root = Path(__file__).resolve().parent
html = (root/'index.html').read_text()
html = html.replace('<html lang="ru">','<html lang="ru" data-auth="telegram">')
html = html.replace('Один подтверждённый адрес почты','Один аккаунт Telegram')
html = re.sub(r'<script defer src="preview[.]js[^"]*"></script>', '', html)
html = re.sub(r'<div class="wrap preview-tools".*?(?=<div class="wrap film-guide")','',html,flags=re.S)
assert 'preview.js' not in html and 'data-auth="telegram"' in html
assets = re.findall(r'(?:src|href)="([\w.-]+)(?:\?[^"]*)?"',html)
assets += re.findall(r'url\(([\w.-]+)\)',(root/'style.css').read_text())
with ZipFile(root/'mshk-landing.zip','w',ZIP_DEFLATED) as out:
    out.writestr('index.html',html)
    for name in sorted(set(assets)):
        assert not name.startswith(('admin','preview'))
        out.write(root/name,name)
