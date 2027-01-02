import re,pathlib,json,base64,mimetypes
root=pathlib.Path(__file__).parent
assets={}
for f in [root/'index.html',root/'login.html',root/'account.html',root/'admin.html',root/'sw.js',*sorted((root/'static').glob('*'))]:
 if not f.is_file():continue
 binary=f.suffix in ('.webp','.png','.bin','.gz','.zip','.npz')
 mime={'.webmanifest':'application/manifest+json','.npz':'application/octet-stream','.zip':'application/zip','.js':'application/javascript','.py':'text/plain','.gz':'application/octet-stream','.bin':'application/octet-stream'}.get(f.suffix,mimetypes.guess_type(f)[0])
 assert mime,f
 body=base64.b64encode(f.read_bytes()).decode('ascii') if binary else f.read_text()
 if not binary:
  assert all(k not in body for k in ['OPENAI_API_KEY','GROQ_API_KEY','OPENROUTER_API_KEY','sk-or-v1-']),f
  assert not re.search(r'(?:gsk_|sk-)[A-Za-z0-9_-]{20,}',body,re.I),f
 assets['/'+f.relative_to(root).as_posix()]=[mime if binary else mime+'; charset=utf-8',binary,body]
output=pathlib.Path('dist/server/index.js')
output.parent.mkdir(exist_ok=True,parents=True)
output.write_text((root/'vendor/bcrypt.js').read_text()+'\n'+(root/'static/summary.js').read_text()+'\n'+(root/'policy.js').read_text()+(root/'admin.js').read_text()+(root/'friends.js').read_text()+(root/'auth.js').read_text()+(root/'memory.js').read_text()+(root/'worker.js').read_text()+'\nconst assets='+json.dumps(assets,ensure_ascii=False)+';\n')
print(output.stat().st_size,'bytes,',len(assets),'assets')
