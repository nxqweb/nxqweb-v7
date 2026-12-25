// A background made for one client only: put together from the parts below by a short list of names and numbers (siteConfig.design.recipe), with the client's own logo in it.
// The list is chosen by the designer (supabase/functions/_shared/site-background.mjs) and never contains code: a name that is not here, or a number out of range, falls back to a plain value.
// A recipe = a ground (what the picture is made of), a finish (how light falls on it), small things that move through it, how the logo sits in it, four colors, and how it moves.
import { logoDistance } from "./engine.js";

// Every ground: how high (0 to 1) the picture is at a place. q is the place in screen heights, already turned, sized and shifted for this client.
export const GROUNDS = {
  flow: `float ground(vec2 q,float t){vec2 w=vec2(fbm(q*.8+vec2(t*.05,0.)),fbm(q*.8+vec2(5.2,1.3-t*.04)));return smoothstep(.18,.82,fbm(q*.9+2.2*w));}`,
  ribbons: `float ground(vec2 q,float t){float w=vn(q*.55+vec2(t*.05,0.))-.5,w2=vn(q*1.1+vec2(7.,-t*.04))-.5;float a=q.y*1.7+w*3.2;float h=.5+.5*sin(a*2.2+w2*2.4);float f=.5+.5*sin(a*5.1+w*6.+w2*3.);return h*.72+f*f*.28*h;}`,
  hills: `float ground(vec2 q,float t){float v=0.;for(int i=0;i<6;i++){float k=float(i);float line=-.62+k*.27+.30*(vn(vec2(q.x*(.7+.16*k)+k*13.7+t*(.012+.010*k),k*3.1))-.5)+.07*(vn(vec2(q.x*(2.9+k)+k*5.+t*.02*k,k))-.5);float s=smoothstep(-.004,.004,q.y-line);v=mix(v,(k+1.)/6.-.10*clamp((q.y-line)*2.6,0.,1.),s);}return v;}`,
  cells: `float ground(vec2 q,float t){vec2 g=q*1.5,i=floor(g),f=fract(g);float a=9.,b=9.,id=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 o=vec2(x,y);vec2 r=h2(i+o);vec2 d=o+.5+.42*sin(t*.22+TAU*r)-f;float l=length(d);if(l<a){b=a;a=l;id=h1(i+o+3.7);}else if(l<b)b=l;}return smoothstep(.0,.13,b-a)*(.45+.5*id);}`,
  facets: `float ground(vec2 q,float t){vec2 g=vec2(q.x*2.2+q.y*1.1,q.y*2.2);vec2 i=floor(g),f=fract(g);float up=step(1.,f.x+f.y);vec2 id=i+up*vec2(.37,.61);float n=h1(id+2.3);return clamp(.22+.42*vn(i*.31+t*.07)+.36*(.5+.5*sin(t*.28+n*TAU))*n+.14*up,0.,1.);}`,
  ripples: `float ground(vec2 q,float t){float s=0.;for(int i=0;i<3;i++){float k=float(i);vec2 c=vec2(sin(k*2.4+SEED)*1.9,cos(k*1.9+SEED*.7)*1.2);float d=length(q-c-SEEDAT);s+=sin(d*(13.+k*2.)-t*.7+k)*exp(-d*(.9+.2*k));}return .42+.48*s+.16*(vn(q*.5+t*.03)-.5);}`,
  beams: `float ground(vec2 q,float t){vec2 d=q-SEEDAT-vec2(-2.4,-2.1);float a=atan(d.y,d.x);float s=vn(vec2(a*11.+t*.03,2.+SEED))*.6+vn(vec2(a*27.-t*.05,7.+SEED))*.4;return clamp(smoothstep(.22,.74,s)*(1.15-.17*length(d))+.16,0.,1.);}`,
  weave: `float ground(vec2 q,float t){vec2 g=q*3.1+.05*vec2(sin(q.y*2.+t*.2),cos(q.x*2.+t*.17));vec2 i=floor(g),f=fract(g)-.5;float o=mod(i.x+i.y,2.);vec2 u=o>.5?f:f.yx;float w=.40;float band=sqrt(max(0.,1.-u.y*u.y/(w*w)));float over=cos(u.x*3.14159);float under=(o>.5?abs(f.x):abs(f.y))>w?0.:0.;return clamp(step(abs(u.y),w)*(.28+.50*band*(.45+.55*over))+.10*h1(o>.5?vec2(i.y,1.):vec2(i.x,2.))+under,0.,1.);}`,
  contours: `float ground(vec2 q,float t){float f=fbm(q*.75+vec2(t*.016,-t*.011))*13.;float w=fwidth(f)+.001;float e=abs(fract(f)-.5);float line=smoothstep(.5-w*1.7,.5-w*.4,e);return clamp(.16+floor(f+.5)/13.*.55+line*.34,0.,1.);}`,
  scales: `float ground(vec2 q,float t){vec2 g=vec2(q.x*2.1,q.y*2.9);float v=0.;for(int k=0;k<2;k++){float row=floor(g.y)-float(k);float x=g.x+.5*mod(row,2.);float c=floor(x);vec2 d=vec2((x-c-.5)/.5,(g.y-row)/1.42);float r=dot(d,d);if(k==1)v*=.45+.55*smoothstep(1.,1.5,r);if(k==0||r<1.)v=.22+.36*h1(vec2(c,row))+.12*sin(t*.4+row*.9+c*.5)+.34*r*r-.10*abs(d.x);}return clamp(v,0.,1.);}`,
  halftone: `float ground(vec2 q,float t){float f=smoothstep(.22,.80,fbm(q*.55+vec2(t*.035,t*.02)));vec2 g=fract(q*9.)-.5;return smoothstep(.06,-.02,length(g)-.50*sqrt(f))*(.40+.50*f)+.10;}`,
  timber: `float ground(vec2 q,float t){float board=floor(q.y*1.35);vec2 u=vec2(q.x*.42+h1(vec2(board,4.))*9.+t*.008,q.y*1.35);float knot=vn(vec2(u.x*2.2,u.y*2.4+board*3.));float g=u.y*4.+knot*3.2+.35*vn(u*vec2(2.,9.));float ring=.5+.5*sin(g*6.2831);float gap=smoothstep(.0,.020,min(fract(u.y),1.-fract(u.y)));return gap*(.34+.22*h1(vec2(board,9.))+.26*ring*(.5+.5*knot)+.03*vn(u*vec2(7.,40.)));}`,
  terrazzo: `float ground(vec2 q,float t){float v=.13;for(int k=0;k<3;k++){float s=1.7+float(k)*1.6;vec2 g=q*s+float(k)*7.3+t*.010*(1.+float(k));vec2 i=floor(g),f=fract(g)-.5;vec2 r=h2(i+float(k)*3.);vec2 d=rot(r.x*TAU)*(f-(r-.5)*.34);float a=atan(d.y,d.x);float n=5.+floor(r.y*3.);float e=length(d)*cos(mod(a,TAU/n)-TAU/n*.5)*(1.+.25*sin(a*2.+r.x*9.));v=mix(v,.38+.60*r.y,smoothstep(.012,-.006,e-.10-.13*r.x)*step(.30,r.y+.15));}return v;}`,
  grid: `float ground(vec2 q,float t){vec2 g=q*2.6;vec2 e=abs(fract(g)-.5);vec2 w=fwidth(g)*1.1;float line=max(smoothstep(.5-w.x*1.6,.5-w.x*.4,e.x),smoothstep(.5-w.y*1.6,.5-w.y*.4,e.y));vec2 i=floor(g);float lit=pow(vn(i*.37+vec2(t*.10,-t*.07)),3.)*1.9;return clamp(.14+lit*.55*(.6+.4*h1(i))+line*.30,0.,1.);}`,
};
// How light falls on it: [how deep the relief looks, how strong the shine is, how tight the shine is, how much paper grain, how much edges light up]
export const FINISHES = { matte: [0.35, 0, 8, 0.02, 0], satin: [0.8, 0.22, 10, 0, 0.05], metal: [1.15, 0.6, 34, 0.012, 0.1], paper: [0.55, 0, 8, 0.075, 0], glass: [0.9, 0.42, 60, 0, 0.42], velvet: [0.6, 0.12, 3, 0.03, 0.24] };
// The small things: how far a point is from the edge of each shape (inside is negative), about one unit big.
export const SHAPES = {
  none: "", dot: "return length(p)-.62;",
  petal: "p.x*=1.+.35*p.y;return length(vec2(p.x*1.75,p.y))-.70;",
  leaf: "p.x=abs(p.x)+.42;float d=length(p)-.86;return max(d,-.0+(.012-abs(p.x-.42))*step(abs(p.y),.6)*1.);",
  drop: "p.y-=.16;float w=clamp((p.y+.95)/.95,0.,1.);return p.y<0.?max((abs(p.x)-.46*pow(w,1.5))*.8,-.95-p.y):length(p)-.46;",
  star: "float a=mod(atan(p.x,-p.y)+TAU/10.,TAU/5.)-TAU/10.;vec2 q=length(p)*vec2(cos(a),abs(sin(a)))-vec2(.80,0.);vec2 e=vec2(-.533,.206);q-=e*clamp(dot(q,e)/dot(e,e),0.,1.);return length(q)*sign(q.x);",
  hex: "p=abs(p);return max(p.x*.866+p.y*.5,p.y)-.58;",
  square: "p=abs(p)-.42;return length(max(p,0.))+min(max(p.x,p.y),0.)-.08;",
  ring: "return abs(length(p)-.50)-.085;",
  heart: "p.x=abs(p.x);p.y=.52-p.y;p*=.95;float d=p.y+p.x>1.?length(p-vec2(.25,.75))-.3536:sqrt(min(dot(p-vec2(0.,1.),p-vec2(0.,1.)),dot(p-.5*max(p.x+p.y,0.),p-.5*max(p.x+p.y,0.))))*sign(p.x-p.y);return d;",
  paw: "vec2 k=vec2(abs(p.x),p.y);float d=length((k-vec2(0.,.26))*vec2(.9,1.1))-.36;d=min(d,length((k-vec2(.20,-.42))*vec2(1.3,1.))-.19);return min(d,length((k-vec2(.55,-.10))*vec2(1.2,1.))-.17);",
  spark: "p=abs(p);return pow(pow(p.x,.55)+pow(p.y,.55),1./.55)*.55-.42;",
  gear: "float a=atan(p.y,p.x);float r=length(p);return max(r-.52-.12*smoothstep(-.25,.25,sin(a*8.)),.20-r);",
  strand: "return length(vec2(p.x*7.,p.y*.95+.0))-.80;",
};
// How they move. v = the place in the layer's own grid, k = the layer.
export const WAYS = { fall: "v.y-=t*(.10+.05*k);v.x+=.22*sin(t*.35+k*2.);", rise: "v.y+=t*(.09+.05*k);v.x+=.16*sin(t*.5+k*2.);", drift: "v+=t*vec2(.07+.03*k,.012);v.y+=.10*sin(t*.3+k);", swirl: "v-=1.3;v=rot(.05*t*(1.+.4*k)*(mod(k,2.)*2.-1.))*v;v+=1.3;", still: "v+=.05*vec2(sin(t*.4+k*2.),cos(t*.33+k));" };
// How the logo sits in the picture. col = the picture so far, s = inside the logo (0 to 1), D = how far from its edge (1 = half its size, inside is above 0), h = the ground there.
export const LOGOS = {
  pressed: `h+=0.;float rim=exp(-pow(D*22.,2.));vec2 lg=grad(p);col*=1.-.42*smoothstep(-.16,0.,D)*(1.-s)*smoothstep(-.2,.6,dot(lg,-LIGHT.xy)+.3);col=mix(col,mix(LOGO,LOGO*1.12,h)*(.84+.30*smoothstep(-.6,.8,dot(lg,LIGHT.xy))),s);col+=SHINE*rim*.55*smoothstep(-.1,.9,dot(lg,LIGHT.xy));`,
  tubes: `float line=abs(D-.035);float core=smoothstep(.022,.010,line);float halo=exp(-line*9.)*.55+exp(-line*2.6)*.30;float hum=.95+.05*sin(t*1.7);col=mix(col,col*.72,s*.6);col=mix(col,mix(col,LOGO,.85),clamp(halo*hum,0.,1.)*.75);col=mix(col,mix(LOGO,vec3(1.),.72),core);`,
  window: `float edge=smoothstep(.016,.0,abs(D));col*=1.-.30*exp(-max(-D,0.)*7.)*(1.-s);vec3 other=mix(LOGO*.78,mix(LOGO,ramp(1.),.30),ground(place(F).yx*1.7+3.1,t*1.6));col=mix(col,other,s);col=mix(col,mix(LOGO,vec3(1.),.65),edge*.8);`,
  tiles: `float n=13.;vec2 g=p*n,i=floor(g)+.5;float on=smoothstep(.42,.58,logo(i/n).x);vec2 f=abs(g-i);float tile=smoothstep(.47,.41,max(f.x,f.y));float r=h1(i+SEED);float tw=.82+.26*r+.16*sin(t*.7+r*30.);vec3 c=mix(mix(LOGO,ramp(.95),r*.30),C0,.8*step(.5,logo(i/n).z)*step(.02,uTones))*tw;c+=SHINE*.30*smoothstep(.1,.42,(i.y-g.y))*(1.-r*.6);col*=1.-.28*on*(1.-tile);col=mix(col,c,on*tile);`,
  rings: `float w=D*15.+.25*t;float away=smoothstep(-1.15,-.05,D);float fw=fwidth(w);float line=smoothstep(.5-fw*2.2,.5-fw*.6,abs(fract(w)-.5));col=mix(col,LOGO,(1.-s)*away*away*line*.80);col=mix(col,LOGO*(.93+.12*h),s);`,
  pieces: `float on=0.;vec3 c=LOGO;for(int k=0;k<3;k++){float n=5.5+2.*float(k);vec2 g=rot(float(k)*.7)*p*n+float(k)*3.1;vec2 i=floor(g);vec2 r=h2(i+float(k)*5.);vec2 mid=i+.5+(r-.5)*.5;vec2 home=rot(-float(k)*.7)*(mid-float(k)*3.1)/n;float in_=smoothstep(.25,.5,logo(home).x);vec2 d=(g-mid+.06*vec2(sin(t*.9+r.x*20.),cos(t*.8+r.y*20.)))*1.55;d=rot((r.x-.5)*2.4+.18*sin(t*.6+r.y*20.))*d;float e=shape(d);float a=smoothstep(.06,-.04,e)*in_;vec3 cc=mix(LOGO,mix(LOGO,ramp(1.),.55),r.y*.8)*(.86+.22*smoothstep(.5,-.6,d.y));col*=1.-.30*in_*smoothstep(.45,.0,shape(d+vec2(-.10,-.16)))*(1.-a);cc=mix(cc,mix(LOGO,C0,.8),step(.5,logo(home).z)*step(.02,uTones));col=mix(col,cc,a);on=max(on,a);}`,
  frost: `float clear_=s;vec3 soft=ramp(.35+.5*vn(p*2.+t*.1));col=mix(col,mix(soft,LOGO,.80),clear_*.94);col+=SHINE*.38*exp(-pow((D-.02)*34.,2.));float run=dot(p,normalize(vec2(1.,.55)))-3.6*fract(t*.06)+1.8;col+=clear_*SHINE*.34*exp(-run*run*26.);col*=1.-.20*exp(-max(-D,0.)*5.)*(1.-s);`,
};

const num = (value, low, high, plain) => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : plain);
const f = (value) => { const text = String(Math.round(value * 1e4) / 1e4); return /[.e]/.test(text) ? text : `${text}.`; };
const rgb = (hex, plain) => { const m = /^#([0-9a-f]{6})$/i.exec(typeof hex === "string" ? hex : ""); return `vec3(${[0, 2, 4].map((i) => f(parseInt((m?.[1] ?? plain).slice(i, i + 2), 16) / 255)).join(",")})`; };
const pick = (parts, name, plain) => (Object.hasOwn(parts, name) ? parts[name] : parts[plain]);

export function sceneFrom(recipe) {
  const r = recipe && typeof recipe === "object" ? recipe : {};
  const [relief, shine, tight, grain, rim] = pick(FINISHES, r.finish, "satin");
  const shape = pick(SHAPES, r.shape, "none"); const way = pick(WAYS, r.way, "drift"); const light = num(r.light, 0, 360, 230) * Math.PI / 180;
  const c = Array.isArray(r.colors) ? r.colors : [];
  const needsShape = r.logo === "pieces" && !shape ? SHAPES.dot : shape;
  return {
    layers: (_doc, logo) => { const { size, far } = logoDistance(logo, 0, 2); const out = new ImageData(size, size); for (let i = 0; i < far.length; i += 1) { out.data.set([(0.75 + far[i] * 0.375) * 255, (0.5 + far[i] * 1.6) * 255, 0, 255], i * 4); } return [out]; },
    main: `
const float SEED=${f(num(r.seed, 0, 99, 1))};const vec3 LIGHT=normalize(vec3(${f(Math.cos(light))},${f(Math.sin(light))},.9));
const vec3 C0=${rgb(c[0], "14202e")},C1=${rgb(c[1], "2b4a66")},C2=${rgb(c[2], "6f9ab8")},LOGO=${rgb(c[3], "f2c879")},SHINE=${r.mode === "light" ? "vec3(1.)" : "mix(LOGO,vec3(1.),.5)"};
vec3 ramp(float v){v=clamp(v,0.,1.);return v<.5?mix(C0,C1,smoothstep(0.,1.,v*2.)):mix(C1,C2,smoothstep(0.,1.,v*2.-1.));}
float far_(vec2 p){vec2 u=p*.25+.5;vec2 o=clamp(u,.004,.996);vec3 a=textureLod(uLayA,o,0.).rgb;float close=(a.g-.5)/1.6;return mix(close,(a.r-.75)/.375-length(u-o)*4.,smoothstep(.22,.29,abs(close)));}
vec2 grad(vec2 p){float e=.035;vec2 g=vec2(logo(p+vec2(e,0)).y-logo(p-vec2(e,0)).y,logo(p+vec2(0,e)).y-logo(p-vec2(0,e)).y);float l=length(g);return l>.001?g/max(l,.12):vec2(0);}
vec2 place(vec2 F){vec2 q=(F-.5*uRes)/uRes.y;q.y+=uScroll*.45;q+=uPtr*.012;return rot(${f(r.ground === "hills" ? 0 : num(r.angle, -90, 90, 0) * Math.PI / 180)})*q*${f((r.ground === "hills" ? 1 : 2) * num(r.size, 0.4, 2.5, 1))}+${r.ground === "hills" ? "vec2(SEED*3.7,0.)" : "vec2(SEED*3.7,SEED*1.9)"};}
const vec2 SEEDAT=vec2(SEED*3.7,SEED*1.9);
${pick(GROUNDS, r.ground, "flow")}
float shape(vec2 p){${needsShape || "return 1.;"}}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT*${f(num(r.speed, 0.2, 2, 1))};
  vec2 q=place(F);float e=.006;float h=ground(q,t);vec2 g=vec2(ground(q+vec2(e,0),t)-h,ground(q+vec2(0,e),t)-h)/e;g/=1.+length(g)*.22;
  vec3 n=normalize(vec3(-g*${f(relief * 0.42)},1.));float lit=dot(n,LIGHT)/LIGHT.z;
  vec3 col=ramp(h*${f(num(r.contrast, 0.4, 1.2, 0.9))}+.03)*(.62+.38*lit);
  col+=SHINE*${f(shine)}*pow(max(0.,dot(n,normalize(LIGHT+vec3(0,0,1.)))),${f(tight)})*.55*smoothstep(.02,.5,length(g));col+=ramp(1.)*${f(rim)}*smoothstep(.9,4.,length(g))*.35;
  col+=${f(grain)}*(vn(F*.55)+vn(F*1.7)-1.);
${shape ? `  for(int i=0;i<3;i++){float k=float(i);float n_=${f(num(r.amount, 1, 7, 3))}*(1.+.45*k);vec2 v=(F-.5*uRes)/uRes.y*n_+vec2(k*3.3,k*1.7);v.y+=uScroll*(.5+.3*k)*n_;${way}
    vec2 id=floor(v);vec2 r=h2(id+k*9.1+SEED);float big=${f(num(r.big, 0.15, 0.9, 0.5))}*(.55+.45*r.y);vec2 d=(fract(v)-.5-(r-.5)*max(0.,1.-big*1.1))/(big*.55);float turn=(r.x-.5)*6.28*${f(num(r.turn, 0, 1, 0.5))}+${r.way === "still" ? "0." : "t*(.1+.25*r.y)*(r.x>.5?1.:-1.)*" + f(num(r.turn, 0, 1, 0.5))};d=rot(turn)*d;
    float soft=${f(num(r.soft, 0, 1, 0.2))}*.5*(1.+abs(k-1.))+1.4*n_/uRes.y/(big*.55);float a=smoothstep(soft,-soft*.6,shape(d))*step(${f(1 - num(r.many, 0.1, 1, 0.6))},h1(id+k*4.7+SEED));
    a*=smoothstep(.55,1.45,length(p))*.75+.25;vec3 c=mix(ramp(.55+.45*r.x),LOGO,step(.72,r.y)*${f(num(r.pop, 0, 1, 0.5))});c*=.86+.24*smoothstep(.7,-.7,d.y);col=mix(col,c,a*${f(num(r.solid, 0.1, 1, 0.7))});}
` : ""}  float D=far_(p);float s=smoothstep(.40,.60,logo(p).x);if(abs(p.x)>1.||abs(p.y)>1.)s=0.;
  float two=smoothstep(.35,.65,logo(p).z)*step(.02,uTones); // the second color of a two-color logo
  {${pick(LOGOS, r.logo, "pressed")}}
${["tiles", "pieces"].includes(r.logo) ? "" : "  col=mix(col,mix(LOGO,C0,.86),s*two);\n"}  vec2 v=F/uRes-.5;col*=1.04-${r.mode === "light" ? ".16" : ".42"}*dot(v,v);
  O=vec4(finish(clamp(col,0.,1.)),1.);
}`,
  };
}
