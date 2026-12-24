"""Package only the loopback bridge and the local monitor. No user data."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

root = Path(__file__).resolve().parent.parent
def build():
    opening = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BITalino Live · Local monitor</title>
<link rel="stylesheet" href="/static/lab.css"><link rel="stylesheet" href="/static/live.css">
<style>*{box-sizing:border-box}body{background:#050d18;color:white;margin:auto;padding:12px 18px;max-width:1190px;--fm:ui-monospace,monospace}</style></head><body>"""
    ending = ''.join('<script src="/static/'+name+'.js"></script>' for name in ('mannequin','bitalino','live'))+'</body></html>'
    files=['live/bridge.py','live/requirements.txt','live/start-windows.cmd','live/README.txt',
        'static/bitalino.js','static/live.js','static/live.css','static/lab.css','static/mannequin.bin',
        'static/mannequin.js','static/mesh-license.txt']
    output=root/'static/BITalino-Bridge.zip'
    with ZipFile(output,'w') as z:
        def add(name,data):
            z.writestr(ZipInfo(name),data,compress_type=ZIP_DEFLATED)
        add('index.html',opening+(root/'live.html').read_text()+ending)
        for name in files:
            data=(root/name).read_bytes()
            if name.endswith('.cmd'):data=data.replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
            add(name.removeprefix('live/'),data)
    return output

if __name__=='__main__':
    print(build())
