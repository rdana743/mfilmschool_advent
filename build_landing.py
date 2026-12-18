"""Build only participant assets for the school server."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re

root = Path(__file__).resolve().parent
html = (root/'index.html').read_text()
html = re.sub(r'<script src="pages[.]js[^"]*"></script>', '', html)
assert 'pages.js' not in html and 'data-auth="telegram"' in html
assets = re.findall(r'(?:src|href)="([\w.-]+)(?:\?[^"]*)?"',html)
assets += re.findall(r'url\(([\w.-]+)\)',(root/'style.css').read_text())
with ZipFile(root/'mshk-landing.zip','w',ZIP_DEFLATED) as out:
    out.writestr('index.html',html)
    for name in sorted(set(assets)):
        assert not name.startswith(('admin','preview'))
        out.write(root/name,name)
