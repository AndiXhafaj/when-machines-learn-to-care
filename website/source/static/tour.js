(()=>{
  const tour=document.getElementById('explore');
  const pages=[...tour.querySelectorAll('article')];
  const dots=tour.querySelector('nav');
  const canvas=tour.querySelector('canvas'), ctx=canvas.getContext('2d');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const jump=node=>node.scrollIntoView({behavior:reduced.matches?'instant':'smooth'});
  document.getElementById('exploreDown').onclick=()=>jump(pages[0]);
  document.getElementById('tourTop').onclick=()=>jump(document.getElementById('launch'));
  pages.forEach(page=>{
    const button=page.querySelector('button');
    button.onclick=()=>document.querySelector('[data-mode="'+page.dataset.open+'"]').click();
    const marker=document.createElement('button');
    marker.title=page.querySelector('h2').textContent;
    marker.setAttribute('aria-label',marker.title);
    marker.onclick=()=>jump(page);
    dots.append(marker);
  });

  // A downward pull at the very top also opens the tour.
  let pull=null;
  document.addEventListener('touchstart',e=>{
    pull=e.touches.length===1 && scrollY<=0 && e.target.closest('#launch') ? e.touches[0] : null;
  },{passive:true});
  document.addEventListener('touchend',e=>{
    if(!pull)return;
    const dx=e.changedTouches[0].clientX-pull.clientX,dy=e.changedTouches[0].clientY-pull.clientY;
    pull=null;
    if(dy>80 && dy>2*Math.abs(dx) && scrollY<=0)jump(pages[0]);
  },{passive:true});

  // Sample each outline in the same coordinate system for continuous transitions.
  const paths=[
    'M50 84 C42 77 8 56 8 32 C8 10 36 5 50 25 C64 5 92 10 92 32 C92 56 58 77 50 84 Z M16 47 H34 L41 35 L51 61 L60 40 L66 47 H84',
    'M5 53 H18 L24 46 L30 53 H37 L44 14 L54 86 L63 34 L70 53 H76 Q81 43 86 53 H95',
    'M34 10 H66 M40 10 V38 L14 79 Q10 88 21 88 H79 Q90 88 86 79 L60 38 V10 M25 61 Q36 55 50 61 T75 61 M44 72 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0 M55 49 a2 2 0 1 0 4 0 a2 2 0 1 0 -4 0',
    'M58 17 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M18 40 L35 25 L58 32 L73 47 L90 38 M56 32 L38 56 L62 66 L55 91 M38 56 L26 76 H5 M6 50 H24 M10 61 H19',
    'M13 51 C13 1 87 1 87 51 M15 68 C24 47 13 34 39 23 C66 12 86 39 77 67 M21 76 C36 57 22 39 43 32 C72 23 76 64 61 84 M29 83 C45 66 33 39 50 40 C69 41 57 78 48 89 M39 88 Q52 73 49 50 M72 84 L78 73'
  ];
  const count=matchMedia('(max-width:760px)').matches?1450:2600;
  const shapes=paths.map(d=>{
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',d);
    const length=path.getTotalLength();
    const samples=Array.from({length:420},(_,i)=>path.getPointAtLength(length*i/420));
    return Array.from({length:count},(_,i)=>samples[Math.floor(i*420/count)]);
  });
  const particles=Array.from({length:count},(_,i)=>({
    angle:i*2.39996, radius:Math.pow(Math.random(),2)*6,
    size:.29+Math.random()*.41, jitter:Math.random()*2-1
  }));
  let frame=0,previous=-1;
  function request(){if(!frame)frame=requestAnimationFrame(draw)}
  function draw(time){
    frame=0;
    if(!document.body.classList.contains('landing'))return;
    const top=tour.getBoundingClientRect().top;
    const step=pages[0].offsetHeight;
    tour.classList.toggle('inView',top<innerHeight*.3);
    if(top>=innerHeight || !step)return;
    const progress=Math.max(0,Math.min(pages.length-1,-top/step));
    const nearest=Math.round(progress);
    if(nearest!==previous){
      previous=nearest;
      [...dots.children].forEach((dot,i)=>dot.setAttribute('aria-current',String(i===nearest)));
    }
    pages.forEach((page,i)=>{
      const distance=Math.min(1,Math.abs(progress-i));
      page.style.opacity=reduced.matches||page.matches(':focus-within')?'1':String(1-.92*distance**2);
      page.style.translate=reduced.matches?'none':(-42*distance**2)+'px 0';
    });
    if(!ctx)return;
    const pixels=Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2));
    if(canvas.width!==pixels)canvas.width=canvas.height=pixels;
    ctx.setTransform(pixels/100,0,0,pixels/100,0,0);
    ctx.clearRect(0,0,100,100);
    const a=reduced.matches?nearest:Math.floor(progress),b=Math.min(a+1,4);
    const fraction=reduced.matches?0:progress-a;
    const f=Math.max(0,Math.min(1,(fraction-.16)/.68));
    const mix=f*f*(3-2*f), scatter=12*Math.sin(Math.PI*mix);
    const t=reduced.matches?0:time*.001;
    ctx.globalCompositeOperation='lighter';
    const colors=['#40e8b3','#38baef','#7edaff'];
    for(let i=0;i<count;i++){
      const p=particles[i],u=shapes[a][i],v=shapes[b][i];
      const theta=p.angle+t*.55;
      const r=p.radius+scatter*p.jitter;
      const x=u.x+(v.x-u.x)*mix+r*Math.cos(theta);
      const y=u.y+(v.y-u.y)*mix+r*Math.sin(theta)+.65*Math.sin(t*1.4+i/count*12);
      ctx.fillStyle=colors[i%3];
      ctx.globalAlpha=(.96-.085*p.radius)*(.8+.2*Math.sin(theta*3));
      ctx.fillRect(x,y,p.size,p.size);
    }
    if(!reduced.matches)request();
  }
  for(const event of ['resize','scroll','sectionchange','pageshow'])window.addEventListener(event,request,{passive:true});
  reduced.addEventListener('change',request);
  request();
})();
