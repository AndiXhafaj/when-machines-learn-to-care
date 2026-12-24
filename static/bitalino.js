// BITalino serial acquisition. A1–A4 in hardware order, four 10-bit values
// and 12 bits of digital inputs, counter and CRC, padded to seven bytes.
const BITalinoStream = (() => {
  const WIDTH=7, SECONDS=600;
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const fail=message=>{throw new Error(message)};
  function crc(bytes){
    let remainder=0;
    for(let i=0;i<WIDTH;i++){
      const byte=i===6 ? bytes[i]&240 : bytes[i];
      for(let bit=7;bit>=0;bit--){
        const top=remainder&8;
        remainder=((remainder<<1)&15) | ((byte>>bit)&1);
        if(top)remainder^=3;
      }
    }
    return remainder;
  }
  class Decoder {
    constructor(accept){
      this.buf=new Uint8Array(WIDTH); this.used=0; this.last=null; this.accept=accept;
    }
    push(bytes){
      const b=this.buf;
      for(const byte of bytes){
        b[this.used++]=byte;
        if(this.used<WIDTH)continue;
        this.used=0;
        if(crc(b)!==(b[6]&15))fail('Invalid packet checksum. Check the link and start a new recording.');
        const seq=b[6]>>4;
        if(this.last!==null && seq!==((this.last+1)&15))fail('Missing samples. The recording ends before the gap.');
        this.last=seq;
        this.accept(seq,[((b[5]&15)<<6)|(b[4]>>2), ((b[4]&3)<<8)|b[3],
                         (b[2]<<2)|(b[1]>>6), ((b[1]&63)<<4)|(b[0]>>4)]);
      }
    }
  }

  class Capture {
    constructor(rate,channels,simulation=false){
      if(![100,1000].includes(rate))fail('Choose 100 or 1000 Hz.');
      const keys=Object.keys(channels);
      if(!keys.length || keys.some(k=>!['ECG','EDA','EEG'].includes(k) || ![1,2,3,4].includes(channels[k]))
          || new Set(Object.values(channels)).size!==keys.length)fail('Choose a different input for each sensor, or set unused sensors to Off.');
      this.rate=rate; this.channels={...channels}; this.keys=keys.sort((a,b)=>channels[a]-channels[b]);
      this.simulation=simulation; this.count=0; this.max=rate*SECONDS;
      this.data={}; this.started=null;
      for(const k of this.keys)this.data[k]=new Uint16Array(this.max);
    }
    add(seq,values){
      if(this.count>=this.max)return;
      if(!this.count){this.started=new Date();this.first=seq}
      for(const k of this.keys)this.data[k][this.count]=values[this.channels[k]-1];
      this.count++;
    }
    export(alias,reference){
      if(!this.count)fail('Record some samples first.');
      if(this.simulation){alias='synthetic';reference=false}
      if(!/^[A-Za-z0-9-]{1,32}$/.test(alias)||(!this.simulation&&/^synthetic$/i.test(alias)))
        fail('Use a short anonymous label with letters, digits or a hyphen. The label synthetic is reserved.');
      const labels=this.keys.map(k=>'A'+this.channels[k]), dt=this.started;
      const local=new Date(dt.getTime()-dt.getTimezoneOffset()*60000).toISOString();
      const header={device:'bitalino_rev','sampling rate':this.rate,label:labels,
        column:['nSeq',...labels],sensor:this.keys.map(k=>k+'BIT'),resolution:[4,...labels.map(()=>10)],
        date:local.slice(0,10),time:local.slice(11,23),source:this.simulation?'synthetic':'live'};
      const parts=['# OpenSignals Text File Format\n# '+JSON.stringify({BITalino:header})+'\n# EndOfHeader\n'];
      const fields=this.keys.map(k=>this.data[k]);
      for(let start=0;start<this.count;start+=5000){
        let text='';
        for(let i=start;i<Math.min(this.count,start+5000);i++){
          text+=String((this.first+i)&15);
          for(const column of fields)text+='\t'+column[i];
          text+='\n';
        }
        parts.push(text);
      }
      return new File(parts,alias+'_'+(reference?'calm':'live')+'_'+dt.getTime()+'.txt',{type:'text/plain'});
    }
  }

  async function serial(port,rate,receive,signal){
    let reader,writer,opened=false,started=false;
    const cancel=()=>{reader?.cancel().catch(()=>{})};
    signal.addEventListener('abort',cancel);
    const send=async byte=>{
      await pause(110); signal.throwIfAborted();
      await writer.write(Uint8Array.of(byte));
    };
    try{
      signal.throwIfAborted();
      await port.open({baudRate:115200,bufferSize:32768});
      opened=true;signal.throwIfAborted();
      reader=port.readable.getReader();writer=port.writable.getWriter();
      await send(7);
      let answer='';
      while(!answer.includes('\n')){
        const {value,done}=await reader.read();
        signal.throwIfAborted();
        if(done||value.length+answer.length>256)fail('No BITalino identification received. Check the selected port.');
        answer+=new TextDecoder().decode(value);
      }
      if(!/BITalino/i.test(answer))fail('The selected port did not identify as BITalino.');
      await send(rate===1000?195:131);
      await send(61); started=true;
      while(!signal.aborted){
        const {value,done}=await reader.read();
        if(signal.aborted)return;
        if(done)fail('The serial port disconnected.');
        receive(value);
      }
    }finally{
      signal.removeEventListener('abort',cancel);
      if(started)await writer.write(Uint8Array.of(0)).catch(()=>{});
      if(reader){await reader.cancel().catch(()=>{});reader.releaseLock()}
      writer?.releaseLock();
      if(opened)await port.close().catch(()=>{});
    }
  }

  function bridge(key,rate,receive,signal){
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const socket=new WebSocket('ws://127.0.0.1:8765/live');
      socket.binaryType='arraybuffer';
      const cancel=()=>socket.close();
      signal.addEventListener('abort',cancel);
      socket.onopen=()=>socket.send(JSON.stringify({key,rate}));
      socket.onmessage=e=>{
        if(signal.aborted)return;
        try{
          if(typeof e.data==='string')fail(e.data.slice(0,180));
          receive(new Uint8Array(e.data));
        }catch(err){reject(err);socket.close()}
      };
      socket.onclose=()=>{
        signal.removeEventListener('abort',cancel);
        if(signal.aborted)resolve();
        else reject(new Error('Bridge disconnected. Check the terminal, the pairing code and local network permission.'));
      };
    });
  }

  // Generated traces have no connection to any sensor or saved measurements.
  function synthetic(i,rate,channels){
    const t=i/rate,x=t%60,turn=2*Math.PI;
    const pulse=t*1.16+.26*Math.max(0,Math.min(25,x-25))+6.5*Math.floor(t/60);
    const p=pulse%1,move=x>=15&&x<40;
    const noise=()=>Math.random()*6-3;
    const v={
      ECG:510+7*Math.sin(t*1.6)+165*Math.exp(-(((p-.4)/.025)**2))-36*Math.exp(-(((p-.45)/.024)**2))+noise(),
      EDA:412+12*Math.sin(.8*t)+75*Math.max(0,Math.min(1,(x-30)/3,(55-x)/6))+noise()*.32,
      EEG:506+(move?10:33)*Math.sin(10*turn*t)+(move?27:8)*Math.sin(19*turn*t)+10*Math.sin(6*turn*t)+noise()
    };
    const row=[0,0,0,0];
    for(const [k,j] of Object.entries(channels))row[j-1]=Math.round(v[k]);
    return row;
  }
  return {Capture,Decoder,serial,bridge,synthetic};
})();
if(typeof module!=='undefined')module.exports=BITalinoStream;
