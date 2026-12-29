(()=>{
  const home=el('launch'),drop=el('launchDrop');
  const modes=['analyze','lab','live','sports','patterns'];
  function showHome(active){
    document.body.classList.toggle('landing',active);
    if(active)window.dispatchEvent(new CustomEvent('sectionchange',{detail:'home'}));
    window.scrollTo(0,0);
  }
  function enter(mode){
    history.pushState(null,'','#'+mode);
    showHome(false);
    switchSection(mode);
    document.querySelector('.section-btn.on').focus({preventScroll:true});
  }
  home.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>enter(b.dataset.mode));
  el('launchDemo').onclick=()=>{enter('analyze');el('dashboardExample').click()};
  el('launchBack').onclick=()=>{
    history.pushState(null,'',location.pathname+location.search);
    showHome(true);
    drop.focus({preventScroll:true});
  };
  window.addEventListener('popstate',()=>{
    const mode=location.hash.slice(1);
    showHome(!mode);
    if(modes.includes(mode))switchSection(mode);
    if(mode==='dashboard'){switchSection('analyze');el('dashboardExample').click()}
  });
  drop.onclick=()=>fileInput.click();
  function imported(){
    enter('analyze');
    el('biFile').click();
    el('uploadPerson').focus({preventScroll:true});
    el('panelUpload').scrollIntoView({block:'start'});
  }
  fileInput.addEventListener('change',()=>{
    if(document.body.classList.contains('landing'))imported();
  });
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
  drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{
    e.preventDefault();
    drop.classList.remove('over');
    if(!e.dataTransfer.files.length)return;
    addFiles(e.dataTransfer.files);
    imported();
  };
})();
