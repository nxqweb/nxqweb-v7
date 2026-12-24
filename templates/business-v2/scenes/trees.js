// Morning forest: a misty valley where the wind brings in leaves that form the logo. Scrolling down turns the morning into dusk with fireflies. Some leaves take the client's own color.
// Pines, hills and grass are plain shapes, drawn once when the page opens.
function pines(ctx, W, H, o) { // one row of pines and the hill under it, in one flat color
  let s = o.seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const hill = (x) => H * (o.base + o.amp * (Math.sin(x / W * 6.2831853 * o.f1 + o.p) * .6 + Math.sin(x / W * 6.2831853 * o.f2 + o.p * 2.3) * .4) - o.sides * Math.abs(x / W * 2 - 1) ** 2.2);
  ctx.fillStyle = o.color; ctx.beginPath(); ctx.moveTo(0, H); for (let x = 0; x <= W; x += 4) ctx.lineTo(x, hill(x)); ctx.lineTo(W, H); ctx.fill();
  for (let i = 0; i < o.n; i++) {
    const x = rnd() * W; const side = Math.abs(x / W * 2 - 1); if (o.clear && side < o.clear && rnd() < .97) continue;
    const h = H * o.h * (.55 + .75 * rnd()) * (1 + (o.grow || 0) * side ** 2); const y = hill(x) + h * .06; const w = h * (.17 + .08 * rnd()); const rows = Math.max(6, Math.round(h / o.step)); const lean = (rnd() - .5) * .03 * h;
    // Two passes of drooping branches with uneven lengths, so no two trees have the same outline.
    for (let pass = 0; pass < 3; pass++) { ctx.beginPath(); ctx.moveTo(x + lean, y - h); const L = [], R = [];
      for (let k = 1; k <= rows; k++) { const t = (k + rnd() * .7 - .35) / rows, full = w * Math.max(0, t) ** .8 * (.62 + .38 * Math.sin(k * 1.9 + i) ** 2); const yy = y - h + h * t * .95, cx = x + lean * (1 - t); for (const [side, list] of [[1, R], [-1, L]]) { const rw = full * (.55 + .6 * rnd()); list.push([cx + side * rw, yy + rw * (.18 + .2 * rnd())], [cx + side * rw * .62, yy + rw * .10], [cx + side * rw * .30, yy - h * .002]); } }
      R.forEach(([a, b]) => ctx.lineTo(a, b)); ctx.lineTo(x + w * .06, y); ctx.lineTo(x - w * .06, y); for (let k = L.length - 3; k >= 0; k -= 3) { ctx.lineTo(...L[k + 2]); ctx.lineTo(...L[k + 1]); ctx.lineTo(...L[k]); }
      ctx.closePath(); ctx.fill(); }
  }
}
function valley(doc) {
  const W = 4096, H = 2048; const cv = () => Object.assign(doc.createElement("canvas"), { width: W, height: H });
  const A = cv(), a = A.getContext("2d"); a.fillStyle = "#000"; a.fillRect(0, 0, W, H); a.globalCompositeOperation = "lighter";
  pines(a, W, H, { seed: 11, color: "#f00", base: .60, amp: .05, f1: 2, f2: 5, p: .7, sides: .10, n: 900, h: .035, step: 6 });
  pines(a, W, H, { seed: 23, color: "#0f0", base: .72, amp: .03, f1: 3, f2: 4, p: 2.1, sides: .16, n: 560, h: .12, step: 6 });
  pines(a, W, H, { seed: 37, color: "#00f", base: .925, amp: .015, f1: 2, f2: 3, p: 4.4, sides: .16, n: 190, h: .42, step: 7, clear: .30, grow: .75 });
  const B = cv(), b = B.getContext("2d"); b.fillStyle = "#000"; b.fillRect(0, 0, W, H);
  let s = 77; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  b.fillStyle = "#f00"; b.fillRect(0, H * .975, W, H); b.lineCap = "round";
  for (let i = 0; i < 5200; i++) { const x = rnd() * W, tall = H * (.025 + .075 * rnd() ** 2) * (1 + .5 * Math.sin(x / W * 19)), bend = (rnd() - .5) * tall * .9, g = Math.floor(rnd() * 255); b.fillStyle = `rgb(255,${g},0)`; const w = 2.5 + rnd() * 4; b.beginPath(); b.moveTo(x - w, H); b.quadraticCurveTo(x - w * .4, H - tall * .6, x + bend, H * .985 - tall); b.quadraticCurveTo(x + w, H - tall * .55, x + w, H); b.fill(); }
  return [A, B];
}

export const scene = {
  layers: valley,
  main: `
// A valley at sunrise. The tree lines are drawn once (layers); air, mist, sun and rays move. Scrolling down the page turns morning into dusk.
vec3 layA(vec2 F,float par){float H=uRes.y;vec2 u=vec2(.5+(F.x-mix(uRes.x*.5,uFocus.x,.8))/(H*2.)+par,F.y/H);return texture(uLayA,u).rgb;}
vec3 layB(vec2 F,float par){float H=uRes.y;vec2 u=vec2(.5+(F.x-mix(uRes.x*.5,uFocus.x,.8))/(H*2.)+par,F.y/H);return texture(uLayB,u).rgb;}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 v=F/uRes.y;float dusk=smoothstep(.15,1.8,uScroll);float px=uPtr.x;
  vec2 sun=vec2(uFocus.x+uFocus.z*.80,uFocus.y+uFocus.z*(-.12+1.5*dusk));vec2 sd=(F-sun)/max(uRes.y*.55,uFocus.z*2.1);float r=length(sd);
  float hz=smoothstep(-.05,.74,v.y);
  vec3 day=mix(vec3(.36,.60,.68),vec3(1.,.83,.55),pow(hz,1.25));vec3 eve=mix(vec3(.035,.085,.17),vec3(.62,.27,.20),pow(hz,1.7));vec3 sky=mix(day,eve,dusk);
  float cl=fbm(vec2(v.x*1.5+uT*.012,v.y*6.));sky=mix(sky,mix(vec3(1.,.93,.80),vec3(.55,.28,.26),dusk),smoothstep(.52,.86,cl)*.42*(1.-hz*.4));
  vec3 sc=mix(vec3(1.,.86,.56),vec3(1.,.50,.26),dusk);sky+=sc*(.62*exp(-r*5.0)+.24*exp(-r*1.8));sky+=mix(vec3(1.,.97,.86),vec3(1.,.72,.45),dusk)*smoothstep(.085,.070,r);
  vec3 col=sky;
  vec3 A0=layA(F,px*.002);vec3 A1=layA(F,px*.005);vec3 A2=layA(F,px*.010);
  float mist=fbm(vec2(v.x*2.2-uT*.028,v.y*3.4+uT*.008));float mist2=fbm(vec2(v.x*3.1+uT*.036,v.y*4.6-uT*.006)+8.);
  vec3 air=mix(vec3(1.,.87,.62),vec3(.46,.25,.27),dusk);float gl=exp(-r*2.1);
  col=mix(col,mix(mix(vec3(.62,.70,.58),vec3(.22,.17,.24),dusk),air,.42*gl+.18),A0.r);
  col=mix(col,air,smoothstep(.44,.66,v.y)*(1.-smoothstep(.70,.86,v.y))*mist*.85);
  col=mix(col,mix(mix(vec3(.30,.44,.34),vec3(.085,.100,.145),dusk),air,.36*gl),A1.g);
  col=mix(col,air,smoothstep(.55,.76,v.y)*(1.-smoothstep(.80,.96,v.y))*mist2*.72);
  // rays: how much open sky there is between here and the sun
  float ray=0.;vec2 st=(sun-F)/16.;vec2 q=F+st*h1(gl_FragCoord.xy+fract(uT)*7.);for(int i=0;i<16;i++){vec3 a=layA(q,px*.010);ray+=(1.-max(a.b,a.g*.8))*(1.-float(i)*.01);q+=st;}ray/=14.6;
  float fl=.80+.20*vn(vec2(atan(sd.y,sd.x)*9.,uT*.25));
  col=mix(col,mix(vec3(.085,.170,.115),vec3(.022,.036,.050),dusk)*(1.+.9*gl),A2.b);
  col+=sc*ray*ray*fl*exp(-r*1.9)*mix(.40,.32,dusk);
  float hgt=smoothstep(.72,1.05,v.y);vec2 gs=F+vec2(uRes.y*.012*sin(uT*1.2+v.x*7.+sin(v.x*3.+uT*.5)*2.)*pow(max(0.,1.02-v.y)*3.,1.),0.);
  vec3 B=layB(gs,px*.018);vec3 near=mix(vec3(.030,.085,.050),vec3(.008,.018,.026),dusk);
  col=mix(col,near+sc*.22*exp(-abs(sd.x)*2.4)*(1.-hgt)*B.g,B.r);
  // seeds and pollen by day, fireflies at dusk
  for(int k=0;k<3;k++){float z=6.+float(k)*5.;vec2 m=v*z+vec2(uT*(.10+.05*float(k)),sin(uT*.3+float(k))*.3-uT*.03);vec2 id=floor(m);vec2 rr=h2(id+float(k)*19.);vec2 c=.5+.32*vec2(sin(uT*.7*(.5+rr.x)+rr.y*20.),cos(uT*.6*(.5+rr.y)+rr.x*20.));
    float tw=pow(.5+.5*sin(uT*(1.+rr.x*1.6)+rr.y*40.),mix(1.,4.,dusk));float d=length(fract(m)-c);float on=step(.55,rr.y)*smoothstep(.25,.8,v.y+.2*rr.x);
    col+=mix(vec3(1.,.93,.70)*.55*gl,vec3(1.,.82,.30)*1.25,dusk)*on*tw*(smoothstep(.045,.01,d)+mix(.0,.34,dusk)*exp(-d*13.));}
  col=mix(col,1.-exp(-(col-.62)/.38)*.38,step(.62,col));
  O=vec4(finish(col),1.);
}`,
  // Every leaf has a place in the logo: the wind brings it in, it holds and flutters, then the wind takes it again.
  leafVertex: `precision highp float;in vec2 a;in vec4 s;in vec3 g;uniform vec4 uTint;uniform float uTones;uniform vec2 uRes;uniform vec3 uFocus;uniform float uT;uniform float uScroll;uniform vec2 uPtr;out vec2 vU;out vec3 vC;out float vL;
float h(float n){return fract(sin(n*91.345)*47453.5453);}
void main(){
  float cyc=15.;float ph=mod(uT+4.6,cyc);float d1=s.x*1.7+(g.x*.5+.5)*1.1;
  float inn=smoothstep(0.,1.,clamp((ph-d1)/3.1,0.,1.));float o=clamp((ph-11.4-s.y*1.1-(.5-g.x*.5)*.9)/2.6,0.,1.);float outt=o*o;
  float settle=inn*(1.-o);
  vec2 from=vec2(-3.6-s.y*2.4,(s.z-.35)*3.4);vec2 mid=vec2(-1.2,-1.1+s.w*1.9);vec2 to=vec2(4.2+s.w*2.,-1.8+s.z*2.6);
  vec2 P=mix(mix(from,mid,inn),mix(mid,g.xy,inn),inn);P=mix(P,to,outt)+vec2(0,-.55*sin(outt*3.14))*(.4+s.x);
  float t=uT;float loose=1.-settle;P+=vec2(sin(t*1.7+s.x*40.),cos(t*1.4+s.y*40.))*(.007+.16*loose);
  float gust=.5+.5*sin(t*.9-g.x*2.2);P.x+=.014*gust*settle;
  float an=s.x*6.28+loose*(t*2.4+s.y*9.)+.22*sin(t*1.9+s.z*20.)*(.4+gust);float tilt=mix(.62+.38*sin(t*1.3+s.y*30.),cos(t*3.6+s.z*20.),loose*.9);
  float sz=mix(.043,.066,s.w)*(1.+.25*loose);vec2 q=a*vec2(1.,.52*max(.18,abs(tilt)));float c=cos(an),n=sin(an);q=vec2(c*q.x-n*q.y,n*q.x+c*q.y)*sz;
  vec2 F=uFocus.xy+(P+q)*uFocus.z;F.y-=uScroll*uRes.y*.55;vU=a;gl_Position=vec4(F.x/uRes.x*2.-1.,1.-F.y/uRes.y*2.,0,1);
  float k=h(s.x*13.+s.y);if(uTones>.02)k=g.z>.5?.62+.38*k:.62*k;vC=k<.36?vec3(.16,.40,.17):k<.62?vec3(.36,.56,.16):k<.82?vec3(.90,.56,.10):vec3(.80,.30,.09);if(uTint.a>.5&&k<.36)vC=uTint.rgb;vC=mix(vC,vec3(.62,.52,.24),.22)*(.78+.40*s.w);vL=.72+.5*tilt*tilt+.25*gust;
}`,
  leafFragment: `precision highp float;in vec2 vU;in vec3 vC;in float vL;out vec4 O;
void main(){float x=vU.x*.5+.5;float w=sin(pow(x,.72)*3.14159)*.92;float d=abs(vU.y)-w;float aa=fwidth(d);float al=1.-smoothstep(-aa,aa,d);if(al<.02)discard;
  float rib=smoothstep(.0,.10,abs(vU.y));float vein=.97+.03*sin((vU.x*3.+abs(vU.y)*3.)*6.);vec3 c=vC*vL*(.74+.26*rib)*vein;c+=vec3(.25,.18,.04)*(vU.y>0.?1.:0.)*.35;O=vec4(c*al,al);}`,
};
