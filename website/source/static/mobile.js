(()=>{
  const byId=id=>document.getElementById(id);
  const button=byId('getApp'), panel=byId('appGuide'), install=byId('appInstall');
  const status=byId('appStatus'), standalone=matchMedia('(display-mode: standalone)');
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(navigator.userAgent);
  const desktop=!ios&&!android;
  let promptEvent,installed=false,busy=false;
  function update(){
    button.hidden=installed||standalone.matches||navigator.standalone===true;
    install.hidden=!promptEvent||busy;
    button.disabled=busy;
    if(button.hidden&&panel.open)panel.close();
  }
  function guide(message=''){
    status.textContent=message;
    byId('iosSteps').hidden=android;
    byId('androidSteps').hidden=ios;
    if(desktop&&location.hostname==='when-machines-learn-to-care.balancedclef8.chatgpt.site'){
      byId('appQr').src='/static/mobile-qr.png';
      byId('scanPhone').hidden=false;
    }
    if(!panel.open)panel.showModal();
  }
  async function requestInstall(){
    if(busy||button.hidden)return;
    if(!promptEvent)return guide();
    const event=promptEvent;
    promptEvent=null;
    busy=true;
    update();
    try{
      await event.prompt();
      const result=await event.userChoice;
      if(result.outcome==='accepted'){
        if(panel.open)panel.close();
      }else if(!installed)guide('Installation cancelled. You can still use the website.');
    }catch{
      if(!installed)guide('Use your browser menu to install instead.');
    }finally{
      busy=false;
      update();
    }
  }
  update();
  standalone.addEventListener?.('change',update);
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    promptEvent=event;
    update();
  });
  // Send only a fixed event name. Keep the first-launch flag on this device.
  async function report(kind){
    try{
      const response=await fetch('/events',{method:'POST',body:kind,credentials:'omit',
        referrerPolicy:'no-referrer',keepalive:true,headers:{'Content-Type':'text/plain'}});
      return response.status===204;
    }catch{return false}
  }
  async function firstLaunch(){
    const key='medaurFirstOpenReported';
    try{
      if(localStorage.getItem(key))return;
      localStorage.setItem(key,'1');
      if(!await report('app_open_first'))localStorage.removeItem(key);
    }catch{} // Skip when storage is blocked instead of counting every launch.
  }
  if(standalone.matches||navigator.standalone===true)void firstLaunch();
  window.addEventListener('appinstalled',()=>{
    if(installed)return;
    void report('app_install');
    installed=true;
    promptEvent=null;
    update();
  });
  button.onclick=()=>desktop?guide():requestInstall();
  install.onclick=requestInstall;
  byId('appDismiss').onclick=()=>panel.close();
  if('serviceWorker' in navigator&&window.isSecureContext){
    navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{
      byId('appSetupError').hidden=false;
    });
  }
})();
