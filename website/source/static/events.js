// Only send a category. Do not attach identity, file metadata, error strings or measurements.
function countAction(category){
  try{
    fetch('/events',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
      keepalive:true,headers:{'Content-Type':'text/plain'},body:category}).catch(()=>{});
  }catch{}
}
document.addEventListener('click',event=>{
  if(event.isTrusted&&event.target.closest('#launchDemo,#dashboardExample,#trainSample'))countAction('demo');
},true);
async function analyzeUpload(form,isSample){
  if(isSample)return localAPI('/upload',{method:'POST',body:form});
  let response;
  try{
    response=await localAPI('/upload',{method:'POST',body:form});
    const data=await response.clone().json();
    if(data.ok)countAction('analysis');
    if(data.skipped?.length)countAction('unreadable');
    else if(!data.ok)countAction(/engine|could not start|WebAssembly|worker stopped/i.test(data.error)?'engine':'processing');
    return response;
  }catch(error){
    countAction(/50 MB/.test(error.message)?'size':'processing');
    throw error;
  }
}
