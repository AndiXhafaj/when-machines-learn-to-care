const assert=require('node:assert/strict');
const api=require('./static/bitalino.js');
const fs=require('node:fs');
function packet(seq,a,b,c,d){
  // Build a sample in little-endian wire order. Polynomial division by x^4+x+1.
  let data=BigInt(a)*2n**34n+BigInt(b)*2n**24n+BigInt(c)*2n**14n+BigInt(d)*16n;
  const bytes=Uint8Array.from({length:7},(_,j)=>Number((data>>BigInt(8*j))&255n));
  bytes[5]|=0x90;
  bytes[6]=seq<<4;
  let r=bytes.reduce((m,v)=>m*256n+BigInt(v),0n);
  for(let i=55n;i>=4n;i--)if(r&(1n<<i))r^=19n<<(i-4n);
  bytes[6]|=Number(r);return bytes;
}
const first=packet(15,1023,0,560,128),second=packet(0,18,600,1023,300);
const samples=[];
const parser=new api.Decoder((seq,row)=>samples.push([seq,...row]));
parser.push(first.slice(0,2));parser.push([...first.slice(2),...second]);
assert.deepEqual(samples,[[15,1023,0,560,128],[0,18,600,1023,300]]);
assert.throws(()=>parser.push(packet(2,5,2,1,10)),/Missing/);
const broken=first.slice();broken[2]^=4;
assert.throws(()=>new api.Decoder(()=>{}).push(broken),/checksum/);
assert.throws(()=>new api.Capture(100,{}));
assert.throws(()=>new api.Capture(100,{EDA:1,ECG:1}));
assert.throws(()=>new api.Capture(100,{EEG:5}));
async function mockSerial(rate,id){
  const events=[],ctrl=new AbortController();
  let enqueue;
  const port={
    open:async cfg=>assert.equal(cfg.baudRate,115200),
    close:async()=>events.push('closed'),
    readable:new ReadableStream({start(c){enqueue=v=>c.enqueue(v)}}),
    writable:new WritableStream({write(chunk){
      events.push(chunk[0]);
      if(chunk[0]===7)enqueue(new TextEncoder().encode(id+'\n'));
      if(chunk[0]===61)enqueue(first);
    }})
  };
  const run=api.serial(port,rate,d=>{assert.deepEqual(d,first);ctrl.abort()},ctrl.signal);
  if(id==='unknown'){await assert.rejects(run,/identify/);assert.deepEqual(events,[7,'closed'])}
  else{await run;assert.deepEqual(events,[7,rate===100?131:195,61,0,'closed'])}
  assert(!port.writable.locked&&!port.readable.locked);
}
async function main(){
  const subset=new api.Capture(100,{EEG:3,ECG:2});
  subset.add(15,[300,4,77,8]);subset.add(0,[7,9,110,89]);
  const out=subset.export('subject2',true);
  assert.match(out.name,/^subject2_calm_/);
  const text=await out.text();
  assert.match(text,/"label":\["A2","A3"\]/);
  assert(text.endsWith('15\t4\t77\n0\t9\t110\n'));
  assert.throws(()=>subset.export('synthetic',false));
  await mockSerial(100,'BITalino_v5.2');
  await mockSerial(1000,'BITalino_v5.2');
  await mockSerial(100,'unknown');
  for(const rate of [100,1000]){
    const cap=new api.Capture(rate,{EEG:3,EDA:2,ECG:1},true);
    for(let i=0;i<60*rate;i++)cap.add(i&15,api.synthetic(i,rate,cap.channels));
    const file=cap.export('person',true);
    assert.match(file.name,/^synthetic_live_/);
    if(process.argv[2])fs.writeFileSync(process.argv[2]+'/synthetic_live_'+rate+'.txt',await file.text());
  }
  if(process.argv[2])fs.writeFileSync(process.argv[2]+'/wire.bin',Buffer.concat([first,second]));
  console.log('CRC, counter, mapping, serial handshake, stop and export tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1});
