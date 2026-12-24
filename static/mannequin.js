// Orthographic triangle renderer. A depth buffer keeps the turntable usable
// on machines where WebGL is unavailable. Only redraw when the pose changes.
class SensorBody {
  constructor(stage) {
    this.stage=stage;
    this.canvas=stage.querySelector('canvas');
    this.ctx=this.canvas.getContext('2d');
    this.yaw=-.16;
    this.zoom=1;
    this.points={brain:[0,7.82,1.25],heart:[.35,4.17,1.22],left:[-4.38,1.9,2.4],right:[4.38,1.9,2.4]};
    const canvas=this.canvas;
    let drag;
    canvas.onpointerdown=e=>{
      canvas.setPointerCapture(e.pointerId);
      drag=[e.clientX,this.yaw];
    };
    canvas.onpointermove=e=>{
      if(drag){this.yaw=drag[1]+(e.clientX-drag[0])*.014;this.schedule()}
    };
    canvas.onlostpointercapture=()=>drag=null;
    canvas.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();
        this.yaw+=(e.key==='ArrowLeft'?-.2:.2);this.schedule();
      }
    };
    stage.querySelector('[data-reset]').onclick=()=>{this.zoom=1;this.yaw=0;this.schedule()};
    stage.querySelectorAll('[data-zoom]').forEach(btn=>btn.onclick=()=>{
      this.zoom=Math.max(1,Math.min(1.6,this.zoom+Number(btn.dataset.zoom)));this.schedule();
    });
    this.resize=new ResizeObserver(()=>this.schedule());
    this.resize.observe(stage);
    fetch('/static/mannequin.bin').then(res=>res.arrayBuffer()).then(data=>{
      const [count,faces]=new Uint32Array(data,0,2);
      this.mesh=new Float32Array(data,8,count*6);
      this.tris=new Uint16Array(data,8+count*24,faces*3);
      this.coords=new Float32Array(count*4);
      this.schedule();
    }).catch(()=>stage.querySelector('.lab-drag').textContent='Could not load the model. Refresh to retry.');
  }
  schedule(){
    if(this.pending)return;
    this.pending=requestAnimationFrame(()=>{this.pending=0;this.draw()});
  }
  draw(){
    const {stage,canvas,ctx,mesh,coords:p,tris}=this;
    if(!mesh||!stage.offsetWidth)return;
    const ratio=Math.min(2,Math.max(1.5,devicePixelRatio||1));
    const w=Math.round(stage.clientWidth*ratio), h=Math.round(stage.clientHeight*ratio);
    if(!this.frame||canvas.width!==w||canvas.height!==h){
      canvas.width=w;canvas.height=h;
      this.frame=ctx.createImageData(w,h);
      this.depth=new Float32Array(w*h);
    }
    const scale=Math.min(h/19.8,w/12.5)*this.zoom;
    const ox=w*.5, oy=h*.5+scale*((this.zoom-1)*6+.15);
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw);
    const image=this.frame.data,depth=this.depth;
    depth.fill(-100);image.fill(0);
    for(let i=0,j=0;i<mesh.length;i+=6,j+=4){
      const x=mesh[i],y=mesh[i+1],z=mesh[i+2]-.45;
      p[j]=ox+scale*(x*c+z*s);p[j+1]=oy-y*scale;p[j+2]=z*c-x*s;
      const nx=mesh[i+3]*c+mesh[i+5]*s,ny=mesh[i+4],nz=mesh[i+5]*c-mesh[i+3]*s;
      const light=Math.max(0,-.48*nx+.65*ny+.55*nz);
      p[j+3]=Math.min(1,.13+.44*light+.64*(1-Math.abs(nz))**2+.11*Math.max(0,nx));
    }
    for(let i=0;i<tris.length;i+=3){
      const a=4*tris[i], b=4*tris[i+1], d=4*tris[i+2];
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],dx=p[d],dy=p[d+1];
      const det=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax);
      if(det>=-1e-6)continue;
      const x1=Math.max(0,Math.ceil(Math.min(ax,bx,dx))), x2=Math.min(w-1,Math.max(ax,bx,dx));
      const y1=Math.max(0,Math.ceil(Math.min(ay,by,dy))), y2=Math.min(h-1,Math.max(ay,by,dy));
      for(let y=y1;y<=y2;y++)for(let x=x1;x<=x2;x++){
        const u=((x-ax)*(dy-ay)-(y-ay)*(dx-ax))/det;
        const v=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/det;
        if(u<0||v<0||u+v>1)continue;
        const index=x+y*w, z=(1-u-v)*p[a+2]+u*p[b+2]+v*p[d+2];
        if(z<=depth[index])continue;
        depth[index]=z;
        const lum=((1-u-v)*p[a+3]+u*p[b+3]+v*p[d+3])*(.97+.03*Math.sin(y*2/ratio));
        const k=index*4;
        image[k]=12+lum*lum*127;image[k+1]=30+lum*192;image[k+2]=58+lum*215;image[k+3]=255;
      }
    }
    ctx.putImageData(this.frame,0,0);
    // Sensor markers are schematic anchors projected through the same camera.
    for(const [key,[x,y,z]] of Object.entries(this.points)){
      const node=stage.querySelector('[data-anchor="'+key+'"]');
      node.style.left=100*(ox+scale*(x*c+(z-.45)*s))/w+'%';
      node.style.top=100*(oy-y*scale)/h+'%';
    }
  }
}
