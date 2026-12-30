// Blueprint: the logo drafted in white on a builder's plan, with the lines of a house drawing themselves around it, and a pencil and a wooden rule on the paper. The paper takes the client's own color.
// The paper, pencil and rule never move, so they are drawn once and kept; the plan is drawn once when the page opens and only uncovered line by line.
import { logoDistance, outsideOnly } from "./engine.js";

const WIDE = 3; // the plan is this many times as wide as it is high
// The plan: red = the lines, green = when each line gets its turn, blue = thin helper lines.
function plan(doc, logo) {
  const [W, H] = [3072, 1024]; const sheet = () => { const c = Object.assign(doc.createElement("canvas"), { width: W, height: H }); const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.globalCompositeOperation = "lighter"; x.lineCap = "round"; x.lineJoin = "round"; return [c, x]; };
  const [ink, i] = sheet(); const [turn, o] = sheet(); o.globalCompositeOperation = "source-over"; o.lineCap = "butt"; o.fillStyle = "#0f0"; o.fillRect(0, 0, W, H); // where there is no line, "never"
 
  let now = 0; const total = 176; // strokes in the whole plan, so the last one ends near the end of the turn
  const line = (points, width = 3, color = "#f00") => {
    i.strokeStyle = color; i.lineWidth = width; i.beginPath(); points.forEach(([x, y], n) => (n ? i.lineTo(x, y) : i.moveTo(x, y))); i.stroke();
    const from = now / total; now += 1; const parts = points.slice(1).map(([x, y], n) => Math.hypot(x - points[n][0], y - points[n][1])); const whole = parts.reduce((a, b) => a + b, 0) || 1; let done = 0; o.lineWidth = width + 9;
    points.slice(1).forEach(([x, y], n) => { const [a, b] = points[n]; const steps = Math.max(1, Math.ceil(parts[n] / 24)); for (let k = 0; k < steps; k += 1) { const at = Math.min(1, from + (done + parts[n] * (k + 0.5) / steps) / whole * 5 / total); o.strokeStyle = `rgb(0,${Math.round(20 + at * 225)},0)`; o.beginPath(); o.moveTo(a + (x - a) * k / steps, b + (y - b) * k / steps); o.lineTo(a + (x - a) * (k + 1) / steps, b + (y - b) * (k + 1) / steps); o.stroke(); } done += parts[n]; });
  };
  const box = (x, y, w, h, width, color) => line([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], width, color);
  const arc = (x, y, r, a, b, width = 2, color = "#f00") => line(Array.from({ length: 19 }, (_, n) => [x + Math.cos(a + (b - a) * n / 18) * r, y + Math.sin(a + (b - a) * n / 18) * r]), width, color);
  const words = (text, x, y, size = 19, upright = false) => { for (const c of [i, o]) { c.save(); c.translate(x, y); if (upright) c.rotate(-Math.PI / 2); c.textAlign = "center"; c.textBaseline = "middle"; c.font = `600 ${size}px ui-monospace, Menlo, Consolas, monospace`; if (c === i) { c.fillStyle = "#f00"; c.fillText(text, 0, 0); } else { c.fillStyle = `rgb(0,${Math.round(20 + Math.min(1, now / total) * 225)},0)`; c.fillRect(-text.length * size * 0.36, -size * 0.7, text.length * size * 0.72, size * 1.4); } c.restore(); } };
  const measure = (x, y, long, text, upright = false) => { const at = (a, b) => (upright ? [x + b, y + a] : [x + a, y + b]); line([at(0, 0), at(long, 0)], 1.6); for (const e of [0, long]) { line([at(e - 7, 7), at(e + 7, -7)], 2.4); line([at(e, -16), at(e, 16)], 1.4); } words(text, ...at(long / 2, -17), 18, upright); };
  // helper lines right across the sheet
  for (const y of [150, 330, 690, 872]) line([[40, y], [W - 40, y]], 1.6, "#00f");
  for (const x of [210, 560, 905, 1130, 1942, 2170, 2500, 2850]) line([[x, 40], [x, H - 40]], 1.6, "#00f");
  // left: the front of the house
  { const [x, y] = [250, 690];
    line([[x - 60, y], [x + 800, y]], 5); box(x, y - 250, 470, 250, 4); line([[x - 44, y - 240], [x + 235, y - 470], [x + 514, y - 240], [x - 44, y - 240]], 5); line([[x - 10, y - 252], [x + 235, y - 450], [x + 480, y - 252]], 2);
    box(x + 470, y - 190, 270, 190, 4); line([[x + 470, y - 190], [x + 505, y - 290], [x + 760, y - 290], [x + 778, y - 190], [x + 470, y - 190]], 4); for (let n = 1; n < 5; n += 1) line([[x + 480 + n * 2, y - 190 - n * 20], [x + 776 - n * 3, y - 190 - n * 20]], 1.4);
    line([[x + 340, y - 384], [x + 340, y - 480], [x + 396, y - 480], [x + 396, y - 338]], 4); box(x + 332, y - 494, 72, 14, 3);
    box(x + 196, y - 150, 78, 150, 3); box(x + 206, y - 140, 58, 56, 1.8); line([[x + 254, y - 66], [x + 262, y - 66]], 4); line([[x + 180, y], [x + 180, y - 10], [x + 290, y - 10], [x + 290, y]], 3);
    for (const wx of [42, 330]) { box(x + wx, y - 172, 98, 100, 3); line([[x + wx + 49, y - 172], [x + wx + 49, y - 72]], 2); line([[x + wx, y - 122], [x + wx + 98, y - 122]], 2); line([[x + wx - 9, y - 66], [x + wx + 107, y - 66]], 3); }
    arc(x + 235, y - 312, 36, 0, Math.PI * 2, 3); line([[x + 199, y - 312], [x + 271, y - 312]], 1.8); line([[x + 235, y - 348], [x + 235, y - 276]], 1.8);
    box(x + 500, y - 140, 210, 140, 3); for (let n = 1; n < 4; n += 1) line([[x + 500, y - 140 + n * 35], [x + 710, y - 140 + n * 35]], 1.8);
    measure(x, y + 62, 470, "24'-0\""); measure(x + 470, y + 62, 270, "14'-0\""); measure(x - 86, y - 250, 250, "9'-0\"", true); measure(x, y + 118, 740, "38'-0\""); words("FRONT", x + 370, y + 168, 24); }
  // right: the rooms from above
  { const [x, y] = [1990, 190];
    box(x, y, 760, 560, 9); box(x + 14, y + 14, 732, 532, 2); line([[x + 330, y + 14], [x + 330, y + 170]], 7); line([[x + 330, y + 262], [x + 330, y + 546]], 7); line([[x + 330, y + 310], [x + 470, y + 310]], 7); line([[x + 566, y + 310], [x + 746, y + 310]], 7); line([[x + 14, y + 350], [x + 120, y + 350]], 7); line([[x + 212, y + 350], [x + 330, y + 350]], 7);
    arc(x + 330, y + 170, 92, Math.PI / 2, Math.PI, 2); line([[x + 330, y + 170], [x + 238, y + 170]], 3); arc(x + 470, y + 310, 96, 0, Math.PI / 2, 2); line([[x + 470, y + 310], [x + 470, y + 406]], 3); arc(x + 120, y + 350, 92, -Math.PI / 2, 0, 2); line([[x + 120, y + 350], [x + 120, y + 258]], 3);
    for (const [a, b, w, h] of [[100, -4, 130, 22], [430, -4, 200, 22], [742, 90, 22, 130], [742, 390, 22, 100], [-4, 120, 22, 120], [470, 542, 160, 22]]) box(x + a, y + b, w, h, 2);
    for (let n = 0; n < 7; n += 1) line([[x + 620 + n * 18, y + 440], [x + 620 + n * 18, y + 546]], 1.8);
    box(x + 40, y + 390, 110, 130, 2.4); box(x + 52, y + 400, 38, 30, 1.8); box(x + 100, y + 400, 38, 30, 1.8); arc(x + 290, y + 505, 20, 0, Math.PI * 2, 2); box(x + 262, y + 372, 54, 74, 2.4); arc(x + 289, y + 409, 18, 0, Math.PI * 2, 1.8);
    box(x + 520, y + 70, 150, 90, 2.4); for (const a of [545, 595, 645]) { arc(x + a, y + 56, 12, 0, Math.PI * 2, 1.8); arc(x + a, y + 174, 12, 0, Math.PI * 2, 1.8); }
    measure(x, y - 54, 330, "13'-6\""); measure(x + 330, y - 54, 430, "17'-8\""); measure(x + 822, y, 310, "12'-8\"", true); measure(x + 822, y + 310, 250, "10'-2\"", true); measure(x, y + 622, 760, "31'-2\""); words("FLOOR 1", x + 380, y + 676, 24); }
  const b = turn.getContext("2d"); b.globalCompositeOperation = "lighter"; b.drawImage(ink, 0, 0); // the ink carries no green and the turns no red or blue
  const near = outsideOnly(logoDistance(logo, 0, 1.4), 0.05); const mark = new ImageData(near.size, near.size); const two = logo.tones > 0.02 ? logoDistance(logo, 2, 1.4) : null;
  for (let n = 0; n < near.far.length; n += 1) mark.data.set([(0.5 + near.far[n] * 1.6) * 255, two ? (0.5 + two.far[n] * 1.6) * 255 : 0, 0, 255], n * 4);
  return [turn, mark];
}

// Where the pencil lies, for both parts: on the right half of a wide screen, inside the screen on a phone.
const PENCIL = `
float seg(vec2 p,vec2 a,vec2 b,out float k){vec2 d=b-a;k=dot(p-a,d)/dot(d,d);return length(p-a-d*clamp(k,0.,1.));}
void pencil(float asp,out vec2 a,out vec2 b){a=vec2(asp*.5+min(.44,asp*.5-.10),.775);b=a+vec2(-.255,.115);}
`;

export const scene = {
  layers: plan,
  base: `${PENCIL}// The sheet with its folds and printed grid, and on it a pencil and a rule. Alpha is not kept, so the color is the finished one before the moving light.
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;vec2 v=F/uRes.y;float px=1.3/uFocus.z;float asp=uRes.x/uRes.y;
  vec3 blue=mix(vec3(.030,.135,.345),uTint.rgb*uTint.rgb*1.05+.006,uTint.a);
  vec3 c=blue*(.90+.22*fbm(p*2.2)+.10*(vn(p*90.)-.5));
  vec2 g=abs(fract(p*2.5+.5)-.5)/2.5,g2=abs(fract(p*.5+.5)-.5)/.5;float thin=1.-smoothstep(px*.5,px*1.4,min(g.x,g.y));float bold=1.-smoothstep(px*.7,px*1.8,min(g2.x,g2.y));
  c+=(blue*1.1+vec3(.05,.07,.09))*(thin*.26+bold*.42)*(.7+.5*vn(p*7.));
  // folds: each panel leans its own way
  vec2 fs=vec2(3.35,2.75);vec2 fp=(p+vec2(1.67,1.42))/fs;vec2 id=floor(fp),f=fract(fp);float lean=h1(id+3.)-.5;c*=1.+.20*lean+.10*(f.x-.5)*(mod(id.x,2.)*2.-1.)+.08*(f.y-.5)*(mod(id.y,2.)*2.-1.);
  vec2 fe=min(f,1.-f)*fs;for(int i=0;i<2;i++){float d=i==0?fe.x:fe.y;float s=i==0?sign(f.x-.5):sign(f.y-.5);float wear=vn(vec2((i==0?p.y:p.x)*9.,float(i)*7.));c*=1.-.26*exp(-d*26.)*step(0.,s);c+=(blue+vec3(.10,.12,.14))*exp(-d*60.)*(.35+.65*wear)*.62;}
  c=mix(c,c*.86,smoothstep(.55,.8,fbm(p*.8+5.)));
  // the rule along the lower edge, and the pencil
  {vec2 q=vec2(F.x-uRes.x*.5,F.y-uRes.y*.955)/uRes.y;q=rot(.020)*q;float hw=.040;float top=-hw;
    c*=1.-.55*smoothstep(-.030,.012,q.y-top)*step(q.y,top)*1.;
    if(q.y>top){float gr=fbm(vec2(q.x*5.,q.y*90.))*.6+vn(vec2(q.x*30.,q.y*300.))*.25;vec3 w=mix(vec3(.50,.30,.12),vec3(.80,.56,.28),gr);float z=(q.y-top)/hw;w*=.86+.28*smoothstep(0.,.18,z);w+=.16*smoothstep(.10,.0,abs(z-.10));
      float u=q.x*18.;float n8=abs(fract(u*4.+.5)-.5)/4.,n1=abs(fract(u+.5)-.5);float tk=px*uFocus.z/uRes.y*18.;float ink=(1.-smoothstep(tk*.4,tk*1.3,n8))*step(z,.40)+(1.-smoothstep(tk*.6,tk*1.7,n1))*step(z,.72);w=mix(w,vec3(.10,.055,.03),clamp(ink,0.,1.)*.86*step(.10,z));c=w;}}
  {vec2 a,b;pencil(asp,a,b);float k;vec2 off=vec2(.010,.017);float ds=seg(v-off,a,b,k);c*=1.-.58*smoothstep(.026,.004,ds);
    float d=seg(v,a,b,k);vec2 ax=normalize(b-a);float s=dot(v-a,vec2(-ax.y,ax.x))/.0125;float len=k;float tip=smoothstep(.86,1.,len);float half_=mix(1.,.04,tip);float ap=1.3/uRes.y/.0125;
    if(len>0.&&len<1.){float in_=smoothstep(half_+ap,half_-ap,abs(s));float face=floor((s+1.)*1.5);vec3 body=vec3(.93,.56,.06)*(face<.5?1.18:face<1.5?.94:.60);body+=vec3(.6,.5,.3)*smoothstep(.12,.0,abs(s+.62))*.5;
      float cone=.87+.012*cos(s*9.);vec3 w=vec3(.86,.62,.38)*(1.-.35*(s*.5+.5))*(.9+.2*vn(vec2(s*6.,len*60.)));body=mix(body,w,smoothstep(-.004,.004,len-cone));body=mix(body,vec3(.07,.07,.08)+.12*smoothstep(.3,.0,abs(s/half_+.4)),smoothstep(.960,.966,len));
      vec3 metal=vec3(.72,.74,.76)*(.55+.6*smoothstep(1.,-.6,s))*(.85+.15*sin(len*900.));body=mix(body,metal,step(len,.120));body=mix(body,vec3(.83,.36,.36)*(1.05-.35*s),step(len,.062));c=mix(c,body,in_);}}
  O=vec4(sqrt(clamp(c,0.,1.)),1.);
}`,
  main: `${PENCIL}float leaves(vec2 q){q=rot(-.5)*q;float sway=.10*sin(uT*.50)+.06*sin(uT*.87+1.);q+=vec2(sway*(1.+.4*q.y),sway*.5);float a=fbm(q*vec2(1.25,.72)+3.);float b=vn(rot(.9)*q*vec2(3.0,1.6)+vec2(sway*1.6,uT*.02)+11.);return smoothstep(.40,.66,a*.66+b*.36);}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT;float px=1.3/uFocus.z;
  vec3 c=texture(uBase,gl_FragCoord.xy/uRes).rgb;c*=c;float paper=smoothstep(.0,.004,uRes.y*.905+(uRes.x*.5-F.x)*.020-F.y);{vec2 a,b;pencil(uRes.x/uRes.y,a,b);float k;paper*=smoothstep(.0115,.0135,seg(F/uRes.y,a,b,k));}
  vec3 white=vec3(.90,.96,1.);float chalk=.82+.30*vn(F*.42)*vn(p*17.);
  // the plan: uncovered line by line, then it rests, and later it is drawn again
  float cyc=mod(t+15.,46.);float at=cyc/24.;float gone=smoothstep(43.,46.,cyc);float tall=uRes.y*.80;vec2 u=vec2(.5+(F.x-uFocus.x)/(tall*${WIDE.toFixed(1)}),(F.y-uFocus.y)/tall+.5+uScroll*.10);
  float away=smoothstep(1.52,1.72,length(p));vec3 pen=vec3(0);
  if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.&&away>0.){vec3 a=texture(uLayA,u).rgb;float w=(a.g*255.-20.)/225.;float seen=smoothstep(w-.002,w+.004,at);
    float ink=a.r*seen*(1.-gone);c=mix(c,white,ink*.62*chalk*away*paper);c+=white*a.b*.085*away*paper;
    float tip=a.r*step(0.,at-w)*exp(-(at-w)*46.)*(1.-smoothstep(1.02,1.10,at));pen=vec3(.55,.85,1.)*tip*away*paper;}
  // around the logo: compass circles, a center cross and marks every fifteen degrees
  float r=length(p);float an=atan(p.y,p.x);float spin=an+t*.035;float ring=max(1.-smoothstep(px*.6,px*1.6,abs(r-1.40)),(1.-smoothstep(px*.4,px*1.3,abs(r-1.30)))*step(.42,fract(spin*TAU*1.6)));
  float deg=abs(fract(spin*24./TAU+.5)-.5)/24.*TAU*r;ring=max(ring,(1.-smoothstep(px*.6,px*1.6,deg))*step(1.40,r)*step(r,1.475));float cross_=(1.-smoothstep(px*.4,px*1.2,min(abs(p.x),abs(p.y))))*step(1.04,r)*step(r,1.60)*step(.35,fract(r*9.));
  c=mix(c,white,clamp(ring*.70+cross_*.55,0.,1.)*chalk*paper);
  // the logo: a clean white outline, filled with fine slanted strokes, and a light that follows the outline round
  vec2 m=p/1.4*.5+.5;if(m.x>0.&&m.y>0.&&m.x<1.&&m.y<1.){
    vec2 s=textureLod(uLayB,m,0.).rg;float f=(s.r-.5)/1.6,f2=(s.g-.5)/1.6;float in_=smoothstep(-px*.7,px*.7,f);float two=uTones>.02?smoothstep(-px*.7,px*.7,f2):0.;
    float hatch=abs(fract((p.x+p.y)*11.)-.5)*2.;float ha=smoothstep(.40,.62,hatch);float fill=mix(.70+.22*ha,.10+.24*ha,two);
    c=mix(c,white,in_*fill*chalk);float edge=1.-smoothstep(.013,.013+px*1.4,abs(f-.013));if(uTones>.02)edge=max(edge,(1.-smoothstep(.010,.010+px*1.4,abs(f2)))*in_);c=mix(c,vec3(1.),edge);
    float off=1.-smoothstep(px*.5,px*1.5,abs(f+.085));c=mix(c,white,off*.42*step(.38,fract(an*9.+r*5.))*chalk);
    float go=mod(t*.42,TAU*1.6);float da=mod(an+3.14159-go,TAU);float trail=exp(-(TAU-da)*2.6)*step(go,TAU);float glow=exp(-abs(f-.01)*26.)*trail;pen+=vec3(.60,.88,1.)*glow*.75;
  }
  // sun through a window, with leaves outside
  vec2 q=rot(.38)*(p-vec2(-.4,-.2));q.x+=q.y*.30;float bar=smoothstep(.04,.20,abs(mod(q.x+.2,3.1)-1.55))*smoothstep(.04,.20,abs(mod(q.y+.6,3.9)-1.95));float sun=bar*mix(1.,.22,leaves(p*.62+2.))*smoothstep(4.6,1.2,length(q*vec2(.8,1.)));
  c*=mix(vec3(.60,.70,.92),vec3(1.62,1.46,1.22),sun);c+=pen;
  vec2 v=F/uRes-.5;c*=1.-.75*dot(v,v);c*=1.-.22*smoothstep(.2,1.4,uScroll);
  c=c/(1.+c*.22)*1.12;O=vec4(finish(sqrt(max(c,0.))),1.);
}`,
};
