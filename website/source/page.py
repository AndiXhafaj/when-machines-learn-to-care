from pathlib import Path
import re
proj=Path(__file__).resolve().parents[2]
s=(proj/'index.html').read_text()
s=s.replace("{% include 'live.html' %}",(proj/'live.html').read_text())
import subprocess,sys,shutil
subprocess.run([sys.executable,str(proj/'live/build_bridge.py')],check=True)
for name in ['live.js','live.css','bitalino.js','BITalino-Bridge.zip','session-demo.json','bit-import.css','bit-import.js']:
 shutil.copyfile(proj/'static'/name,Path('source/static')/name)
def sub(a,b,t):
 global s
 i=s.index(a);j=s.index(b,i)
 s=s[:i]+t+s[j:]
s=s.replace("{% include 'lab.html' %}",(proj/'lab.html').read_text())
s=s.replace('https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js','/static/chart.js')
s=re.sub('  <link href="https://fonts.googleapis.com/.*','',s)
sub('<!-- ══ ACCOUNT SIGN-IN','<!-- ══ CHATBOT FAB', Path('source/privacy.html').read_text()+'''<dialog id="chatWindow" class="infoPanel" aria-labelledby="assistantTitle">
<button onclick="this.closest('dialog').close()" class="joke-another" style="float:right">Close</button>
<div class="medaurHeader"><img src="/static/medaur.svg" alt="" width="62" height="62">
<div><small class="careLabel">BITALINO ASSISTANT</small>
<h2 id="assistantTitle">Medaur</h2><small>Inspired by the Illyrian guardian Medaurus</small></div></div>
<div id="chatIntro"><p>Përshëndetje! 👋 What are you curious about?</p>
<div id="chatTopics" hidden>
<button type="button" data-question="How does the system combine EEG, ECG and EDA to understand the relationship between the brain and body?">🧠 Brain &amp; body</button>
<button type="button" data-question="How does Isolation Forest spot unusual patterns? Give me a simple example.">🌲 Isolation Forest</button>
<button type="button" data-question="What does signal clipping look like? Explain it with an everyday example.">〰️ Signal clipping</button>
</div></div>
<details id="careHelp"><summary>Quick answers · on this device</summary>
<div class="careTips">
<details><summary>How do I import a recording?</summary>
<p>Open Analyze Sessions and enter your name or nickname. Choose Upload TXT or Paste TXT and keep all three OpenSignals header lines. For pasted text, press Add pasted TXT. Check the preview and choose Analyze files. If you pasted numeric rows only, select the original sample rate.</p></details>
<details><summary>Which channel is my EEG?</summary>
<p>The default setup uses A1 for ECG, A2 for EDA and A3 for EEG. Check the wiring and OpenSignals labels first. If only the forehead sensor was connected to A3, choose EEG only · A3 in Signal layout.</p></details>
<details><summary>Why does a signal say “Raw only”?</summary>
<p>The recording loaded, but the signal did not pass the checks for analysis. For possible clipping, look for repeated readings near 0 or 1023 on a 10-bit input. Check the sensor connection, electrode contact and layout, then try a short recording while keeping still. Clipped samples cannot be recovered by filtering.</p></details>
<details><summary>How do I test a live recording?</summary>
<p>Open Live BITalino and choose Try simulator to explore without hardware. With a paired board, check the sensor mapping, set unused inputs to Off and choose Connect board. Stop recording before choosing Send to analysis or Download TXT.</p></details>
</div>
</details>
<div class="memBar"><button type="button" id="memoryOpen">Medaur memory</button><button type="button" hidden id="memoryChip">Memory attached · Remove ×</button></div>
<div id="chatLog" role="log" aria-label="Conversation" aria-live="polite"></div>
<p id="chatState" role="status"></p>
<a id="signin" hidden target="_top" style="color:var(--cyan)" href="/login">Sign in for AI chat</a>

<section id="reportShare" hidden>
<label><input type="checkbox" id="includeReport" autocomplete="off"> Include this summary with one question</label>
<details id="reportDetails"><summary>Review what goes to OpenAI</summary><div id="reportText"></div></details>
<small>Only share with permission. No raw samples, filenames, profile or history attached.</small>
</section>
<form id="ask" hidden><input id="chatText" autocomplete="off" spellcheck="false" placeholder="Ask about a signal or an experiment…" required maxlength="1000" aria-label="Message"><button class="run-btn">Send ↗</button></form>
<small id="chatNote">Each question goes to OpenAI separately after you confirm. Leave out personal details, recordings and keys.</small>
</dialog>
<div id="engineState" role="status" hidden></div>
<div id="printArea"></div>
''')
sub('<div class="chatbot-button" id="chatbotFab"', '<div class="page">', """
<button type="button" class="chatbot-button" id="chatbotFab" onclick="openChatbot()" aria-label="Open Medaur, your BITalino assistant" title="Ask Medaur">
<img src="/static/medaur.svg" alt="" width="52" height="52">
</button>
""")
sub('      <div id="accountControls"','    </div>\n  </div>\n\n  <div class="validation-notice"', '''      <button type="button" class="privacyLink" onclick="el('privacySecurityDialog').showModal()">Privacy &amp; data</button>
''')
sub('  <div class="validation-notice"', '  <!-- ══ MAIN MENU', '''  <p id="storageIssue" class="validation-notice" hidden>History could not be saved. Keep one analysis tab open and enable site storage.</p>
''')
sub('  <div style="margin-bottom:12px">\n    <div class="mode-tabs">','  <details id="signalDemo">','''  <div class="dash-start">
    <div><strong>Analyze your recordings</strong>
    <small>Upload or paste a BITalino OpenSignals TXT. One recording is enough.</small></div>
    <div class="examples"><button type="button" data-library>Analysis library</button><button id="dashboardExample" type="button">Instant demo</button>
    <button type="button" id="trainSample" onclick="runSample()">Run sample analysis</button></div></div>
  <div class="privacyLine">Files stay on this device. <span id="privacyMode"></span> Only use recordings you have permission to process. <button class="privacyLink" onclick="el('privacySecurityDialog').showModal()">Privacy settings</button></div>
  <p class="notice">Research demo only. Signal comparisons cannot diagnose illness or determine how you feel.</p>
''')
sub('    <!-- FOLDER PANEL -->','    <!-- UPLOAD PANEL -->','')
s=s.replace('class="ipanel" id="panelUpload"','class="ipanel on" id="panelUpload"').replace('id="uploadAge"','aria-label="Age in years" id="uploadAge"')
s=s.replace('⬇ Download Comparison Report','Print or save PDF').replace('▶ ANALYZE FILES','Analyze files').replace('▶ Load History','Load history')
s=s.replace('No files selected</span>', 'No files selected</span><label class="folderpick">Select folder<input id="folderPick" type="file" hidden webkitdirectory multiple></label>')
s=s.replace('When machines learn to care','When Machines Learn to Care')
s=s.replace(' · Dual-mode baseline','').replace('System ready','Local analysis')
s=s.replace('''<script src="/static/dashboard.js">''','''<script src="/static/local.js"></script>
<script src="/static/dashboard.js">''')
sub('// ═══ ACCOUNT SESSION','function renderTrainingLoad' if 'function renderTrainingLoad' in s else 'let charts={};','')
sub('// One explicit confirmation','// ═══ SECTION MENU','')
sub('// ═══ MODE SWITCH','let selectedFiles =','')
sub('async function downloadMedicalReport','function setLoading','')
sub("document.getElementById('analyzeBtn').addEventListener", '// ═══ FILE UPLOAD ANALYSIS','')
s=s.replace('await fetch(', 'await localAPI(')
# Promise.all also issues two concurrent reads without a direct await.
for route in ('personal-baseline','physiological-trends'):
 s=s.replace('fetch(`/'+route+'?', 'localAPI(`/'+route+'?')
s=s.replace("document.getElementById('folderActivity').value","''").replace("document.getElementById('folderSport').value","''")
s=s.replace('  checkAccountSession();',"""  bindPatternNameAgeFields();loadDailyGoals();loadHistory();
  el('folderPick').onchange=e=>{addFiles(e.target.files);e.target.value=''};
  if(['#sports','#patterns'].includes(location.hash))switchSection(location.hash.slice(1));
  if(location.hash==='#dashboard')el('dashboardExample').click();""")
s=s.replace('  currentSection = section;',"""  currentSection = section;
  history.replaceState(null,'','#'+section);""")
s=s.replace('  setLoading(true);',"""  if(!demoBatch && !confirm(carePrivacy.persist?'I have permission to analyze these recordings and save results, names and filenames in this browser.':'I have permission to analyze these recordings for this session. Results will disappear on reload.'))return;
  setLoading(true);""")
s=s.replace("    uploadBtn.disabled=false;", """    uploadBtn.disabled=false;
    if(el('sysTxt').textContent==='Processing…')el('sysTxt').textContent='Local analysis';""")
s=s.replace("replaceAll('>','&gt;');",'''replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');''')
s=re.sub(r'onclick="openChatbotWithContext\(.*?\)"', 'onclick="openChatbot()"',s)
s=s.replace('onclick="fillPatternFromPerson(${JSON.stringify(p.name)})"', 'data-person="${esc(p.name)}" onclick="fillPatternFromPerson(this.dataset.person)"')
s=s.replace('id="uploadGender"','aria-label="Gender" id="uploadGender"').replace('id="uploadActivity"','aria-label="Activity" id="uploadActivity"').replace('id="uploadSport"','aria-label="Sport" id="uploadSport"')
s=s.replace('</head>','<link rel="stylesheet" href="/static/public.css"></head>')
s=s.replace('View in 3D ↑','View in 3D').replace('→','·')
home=Path('source/home.html').read_text()
s=s.replace('</head>','<link rel="stylesheet" href="/static/home.css"></head>')
s=s.replace('<body>',"""<body class="landing">
<script>if(/^#(analyze|live|lab|sports|patterns|dashboard)$/.test(location.hash))document.body.classList.remove('landing')</script>
"""+home)
s=s.replace('<div class="sys-pill">','''<a class="siteAccount" href="/login"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><span>Log in</span></a><button id="launchBack" type="button"><svg viewBox="0 0 24 24"><path d="m3 11 9-8 9 8v10h-6v-7H9v7H3Z"/></svg>Home</button><div class="sys-pill">''',1)
s=s.replace('</body>','<script src="/static/home.js"></script><script src="/static/library.js"></script><script src="/static/tour.js"></script><script src="/static/sharing.js"></script></body>')
for i,(ident,label) in enumerate(zip(['Analyze','Live','Lab','Sports','Patterns'],['Analyze','Live','Experiment','Sports','Patterns'])):
 icon=re.findall(r'data-mode="\w+">(<svg.*?</svg>)',home)[i]
 s=s.replace('id="section'+ident+'"','data-short="'+label+'" aria-label="'+label+'" id="section'+ident+'"',1)
 pos=s.index('>',s.index('id="section'+ident+'"'))+1
 s=s[:pos]+icon+s[pos:]
s=s.replace('🏃 Sports pattern analysis','Sports pattern analysis').replace('🔍 Pattern analysis','Pattern analysis').replace('🌟 Daily goals','Daily goals')
s=s.replace('localStorage.getItem(PATTERN_PROFILE_KEY)', 'carePrivacy.profiles.getItem(PATTERN_PROFILE_KEY)').replace('localStorage.setItem(PATTERN_PROFILE_KEY','carePrivacy.profiles.setItem(PATTERN_PROFILE_KEY')
s=s.replace('</head>','<link rel="stylesheet" href="/static/privacy.css"><meta name="theme-color" content="#061526"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Medaur"><link rel="apple-touch-icon" href="/static/app-180.png"><link rel="manifest" href="/static/app.webmanifest"><link rel="stylesheet" href="/static/mobile.css"><script defer src="/static/mobile.js"></script></head>')
s=s.replace('<script src="/static/local.js">','<script src="/static/summary.js"></script><script src="/static/compare.js"></script><script src="/static/memory.js"></script><script src="/static/followup.js"></script><script src="/static/privacy.js"></script><script src="/static/local.js">')
s=s.replace('    renderHistory(data.history, person);',"""    renderHistory(data.history, person);
    if(data.history?.length)enableReportSharing(el('historySection'),data.history);""")
s=s.replace('<script src="/static/local.js"></script>','<script src="/static/local.js"></script><script src="/static/events.js"></script>')
s=s.replace("const res=await localAPI('/upload',{method:'POST',body:form});","const res=await analyzeUpload(form,demoBatch);")
s=s.replace("  let skipped=false;\n  for (const f of newFiles)", "  let skipped=false;\n  const rejected=new Set();\n  for (const f of newFiles)")
s=s.replace("    }else skipped=true;\n  }\n  window.bitImport", """    }else{
      skipped=true;
      rejected.add(f.name.toLowerCase().endsWith('.txt')?'duplicate':'format');
    }
  }
  rejected.forEach(countAction);
  window.bitImport""")
s=s.replace("    window.bitImport.alertUser('Choose the original sampling rate", "    countAction('rate');\n    window.bitImport.alertUser('Choose the original sampling rate")
s=s.replace("    window.bitImport.alertUser('Remove the sample files", "    countAction('mixed');\n    window.bitImport.alertUser('Remove the sample files")
assert '{{' not in s and '{%' not in s
Path('source/index.html').write_text(s)
