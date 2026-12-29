from pathlib import Path
import re
proj=Path(__file__).resolve().parents[2]
s=(proj/'index.html').read_text()
s=s.replace("{% include 'live.html' %}",(proj/'live.html').read_text())
import subprocess,sys,shutil
subprocess.run([sys.executable,str(proj/'live/build_bridge.py')],check=True)
for name in ['live.js','live.css','bitalino.js','BITalino-Bridge.zip','dashboard.css','dashboard.js','session-demo.json','bit-import.css','bit-import.js']:
 shutil.copyfile(proj/'static'/name,Path('source/static')/name)
def sub(a,b,t):
 global s
 i=s.index(a);j=s.index(b,i)
 s=s[:i]+t+s[j:]
s=s.replace("{% include 'lab.html' %}",(proj/'lab.html').read_text())
s=s.replace('https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js','/static/chart.js')
s=re.sub('  <link href="https://fonts.googleapis.com/.*','',s)
sub('<!-- ══ ACCOUNT SIGN-IN','<!-- ══ CHATBOT FAB', '''<dialog id="privacySecurityDialog" class="infoPanel">
<button onclick="this.closest('dialog').close()" class="joke-another" style="float:right">Close</button>
<h2>Privacy and analysis</h2>
<p>Only analyze recordings you have permission to use. Your OpenSignals files, live samples and audio stay on your device. Live mode can read your selected serial port or the paired bridge on this computer. TXT downloads contain raw measurements. This site loads Python and scientific tools from jsDelivr on first use. The download is about 42 MB.</p>
<p>Analysis saves derived measurements, filenames, profile labels, baselines, goals, channel fingerprints and duplicate checks in this browser. Anyone using this browser profile can see them. Clear them below or delete this site’s browser data. Experiment comparisons stay in memory until you reload. Downloaded reports remain on your device.</p>
<p>Optional AI chat requires sign-in and a configured server. After you confirm, only your message and project assistant instructions go to OpenAI. OpenAI’s processing terms apply. Leave out personal information. Chat is kept in this tab until you reload.</p>
<p>Signal changes are exploratory. Movement, contact and recording conditions affect the readings. This tool cannot determine a mental state or diagnose illness.</p>
<a href="/static/mesh-license.txt" style="color:var(--cyan)">MakeHuman model credits</a>
<button onclick="clearLocal()" class="joke-another">Clear local data</button>
</dialog>
<dialog id="chatWindow" class="infoPanel" aria-labelledby="assistantTitle">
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
<div id="chatLog" role="log" aria-label="Conversation" aria-live="polite"></div>
<p id="chatState" role="status"></p>
<a id="signin" hidden target="_top" style="color:var(--cyan)" href="/signin-with-chatgpt?return_to=%2F">Sign in for AI chat</a>

<form id="ask" hidden><input id="chatText" placeholder="Ask about a signal or an experiment…" required maxlength="1000" aria-label="Message"><button class="run-btn">Send ↗</button></form>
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
    <div class="examples"><button id="dashboardExample" type="button">Instant demo</button>
    <button type="button" id="trainSample" onclick="runSample()">Run sample analysis</button></div></div>
  <div class="privacyLine">Files stay on this device. Analysis history is saved in this browser. Only use recordings you have permission to process. <button class="privacyLink" onclick="el('privacySecurityDialog').showModal()">Learn more</button></div>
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
s=s.replace('  setLoading(true);',"""  if(!demoBatch && !confirm('I have permission to analyze these recordings and save derived results and file names in this browser.'))return;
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
s=s.replace('<div class="sys-pill">','''<button id="launchBack" type="button"><svg viewBox="0 0 24 24"><path d="m3 11 9-8 9 8v10h-6v-7H9v7H3Z"/></svg>Home</button><div class="sys-pill">''',1)
s=s.replace('</body>','<script src="/static/home.js"></script><script src="/static/tour.js"></script></body>')
for i,(ident,label) in enumerate(zip(['Analyze','Live','Lab','Sports','Patterns'],['Analyze','Live','Experiment','Sports','Patterns'])):
 icon=re.findall(r'data-mode="\w+">(<svg.*?</svg>)',home)[i]
 s=s.replace('id="section'+ident+'"','data-short="'+label+'" aria-label="'+label+'" id="section'+ident+'"',1)
 pos=s.index('>',s.index('id="section'+ident+'"'))+1
 s=s[:pos]+icon+s[pos:]
s=s.replace('🏃 Sports pattern analysis','Sports pattern analysis').replace('🔍 Pattern analysis','Pattern analysis').replace('🌟 Daily goals','Daily goals')
assert '{{' not in s and '{%' not in s
Path('source/index.html').write_text(s)
