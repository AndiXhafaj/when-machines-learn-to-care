(()=>{
  const home=el('launch'),drop=el('launchDrop');
  const modes=Array.from(home.querySelectorAll('[data-mode]'),button=>button.dataset.mode);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const order=['home',...modes];
  let active=document.body.classList.contains('landing')?'home':currentSection;
  let gesture=null, transition;
  const panel=mode=>mode==='home'?home:el('section'+mode[0].toUpperCase()+mode.slice(1)+'Panel');
  function slide(node,offset,opacity=0.35){
    transition?.cancel();
    if(reduced.matches || !node?.animate)return;
    transition=node.animate([
      {transform:'translateX('+offset+'px)',opacity},
      {transform:'translateX(0)',opacity:1}
    ],{duration:360,easing:'cubic-bezier(.18,.82,.23,1)'});
  }
  window.addEventListener('sectionchange',({detail:next})=>{
    if(!order.includes(next)||next===active)return;
    const direction=Math.sign(order.indexOf(next)-order.indexOf(active));
    active=next;
    slide(panel(next),direction*Math.min(innerWidth*.24,140));
  });
  function blocked(){
    return document.querySelector('dialog[open],.guiding,#lvStop:not([hidden])');
  }
  function reset(){
    if(gesture?.dragging){
      gesture.node.style.translate='';
      gesture.node.style.opacity='';
    }
    gesture=null;
  }
  document.addEventListener('touchstart',e=>{
    reset();
    if(e.touches.length!==1||blocked()||e.target.closest('input,select,textarea,button:not(#launchDrop,.section-btn,[data-mode]),a,summary,canvas,video,audio,.lab-stage,.dh-plot,[contenteditable]'))return;
    const {clientX:x,clientY:y}=e.touches[0];
    if(x<28||x>innerWidth-28)return;
    for(let n=e.target;n&&n!==document.body;n=n.parentElement){
      if(n.scrollWidth>n.clientWidth+2 && /auto|scroll/.test(getComputedStyle(n).overflowX))return;
    }
    gesture={x,y,node:panel(active),start:active};
  },{passive:true});
  document.addEventListener('touchmove',e=>{
    if(!gesture)return;
    const g=gesture,dx=e.touches[0].clientX-g.x,dy=e.touches[0].clientY-g.y;
    if(Math.abs(dy)>12 && Math.abs(dx)<1.6*Math.abs(dy))return reset();
    if(Math.abs(dx)<12||!e.cancelable)return;
    e.preventDefault();
    if(!reduced.matches){
      g.dragging=true;
      g.node.style.translate=Math.max(-96,Math.min(96,dx*.38))+'px 0';
      g.node.style.opacity=String(Math.max(.7,1-Math.abs(dx)/900));
    }
  },{passive:false});
  document.addEventListener('touchcancel',reset);
  document.addEventListener('touchend',e=>{
    if(!gesture)return;
    const g=gesture,dx=e.changedTouches[0].clientX-g.x,dy=e.changedTouches[0].clientY-g.y;
    const next=order[order.indexOf(active)-Math.sign(dx)];
    const offset=parseFloat(g.node.style.translate),opacity=+g.node.style.opacity;
    reset();
    if(active!==g.start||blocked())return;
    if(!next||Math.abs(dx)<Math.min(100,innerWidth*.17)||Math.abs(dx)<1.8*Math.abs(dy)){
      if(g.dragging)slide(g.node,offset,opacity);
      return;
    }
    if(next==='home')el('launchBack').click();
    else if(active==='home')enter(next);
    else {
      switchSection(next);
      window.scrollTo(0,0);
      document.querySelector('.section-btn.on').focus({preventScroll:true});
    }
  },{passive:true});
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

// A top-level authentication redirect replaces the in-memory workspace.
document.querySelectorAll('a[href="/login"],a[href="/signup"]').forEach(link=>{
  link.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey)return;
    // The landing screen can run background checks before a file is selected.
    if(document.body.classList.contains('landing')&&!selectedFiles.length&&el('sessionDashboard').hidden&&
       !el('chatLog').childElementCount&&!el('chatText').value&&!document.querySelector('.guiding,#lvStop:not([hidden])'))return;
    if(document.querySelector('.guiding,#lvStop:not([hidden])')||pending.size){
      event.preventDefault();
      alert('Finish your recording, experiment or analysis before leaving this page.');
    }else if(selectedFiles.length||!el('sessionDashboard').hidden||el('chatLog').childElementCount||el('chatText').value){
      if(!confirm('Open the account page? Unsaved results, selected files and chat will close.'))event.preventDefault();
    }
  });
});
