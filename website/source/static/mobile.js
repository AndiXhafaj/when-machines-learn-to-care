(()=>{
  const button=document.getElementById('getApp');
  const panel=document.getElementById('appGuide');
  const install=document.getElementById('appInstall');
  const status=document.getElementById('appStatus');
  const standalone=matchMedia('(display-mode: standalone)');
  let promptEvent;
  function update(){
    button.hidden=standalone.matches||navigator.standalone===true;
    install.hidden=!promptEvent;
  }
  update();
  standalone.addEventListener?.('change',update);
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    promptEvent=event;
    update();
  });
  window.addEventListener('appinstalled',()=>{
    promptEvent=null;
    button.hidden=true;
    if(panel.open)panel.close();
  });
  button.onclick=()=>{
    status.textContent='';
    const qr=document.getElementById('appQr');
    if(location.hostname==='when-machines-learn-to-care.balancedclef8.chatgpt.site'&&matchMedia('(min-width: 760px)').matches){
      qr.hidden=false;
      qr.src='/static/mobile-qr.png';
    }
    panel.showModal();
  };
  install.onclick=async()=>{
    if(!promptEvent)return;
    const event=promptEvent;
    promptEvent=null;
    install.hidden=true;
    try{
      await event.prompt();
      const result=await event.userChoice;
      if(result.outcome==='accepted')panel.close();
      else status.textContent='Installation cancelled. You can still use the website.';
    }catch{status.textContent='Use your browser menu to install instead.'}
  };
  document.getElementById('appDismiss').onclick=()=>panel.close();
  if('serviceWorker' in navigator&&window.isSecureContext){
    navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{
      status.textContent='Automatic setup is unavailable. Use the browser menu below.';
    });
  }
})();
