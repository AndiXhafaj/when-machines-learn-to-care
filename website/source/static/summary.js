// Shared by the local preview and Worker. Only fixed labels and bounded numbers cross the boundary.
function describeAnalysis(data){
  const states=['Measured','Raw only','Excluded'];
  const fields={
    Recording:['Synthetic demo','Selected recording'],
    Seconds:1e7,Hz:1e6,EEG:states,ECG:states,EDA:states,
    'EEG alpha %':100,'EEG beta %':100,'Heart rate bpm':500,'RMSSD ms':1e5,
    'Skin level ADC':1e7,'Skin responses/min':1e4,
    'Signal demo':['Calm','Active','Stress','Possible risk','High risk'],
    'Brain comparison':['Change flagged','No broad change'],
    'Body comparison':['Change flagged','No broad change'],
    'CNN arithmetic %':100,'Logistic arithmetic %':100,
    'Usable 10s windows':1e6,'Total 10s windows':1e6
  };
  if(!data || typeof data!=='object'||Array.isArray(data)||!data.Recording||!(data.EEG||data.ECG||data.EDA))return '';
  const lines=[];
  for(const [name,value] of Object.entries(data)){
    if(!Object.hasOwn(fields,name))return '';
    const limit=fields[name];
    if(Array.isArray(limit)?!limit.includes(value):!Number.isFinite(value)||value<0||value>limit)return '';
    lines.push(name+' · '+value);
  }
  return lines.join('\n');
}
