// Neon night: the logo as bent glass tubes on an old brick wall, with light rain, a wet street and cars passing by. The tubes take the client's own color.
// The bricks never move, so they are drawn once and kept. The light never blinks: it hums softly and dips once in a while, which is safe for people who are sensitive to flashing.
import { logoDistance, outsideOnly } from "./engine.js";

const ROOM = 1.4; // the outline around the logo needs a little space
const SPREAD = 4; // how far the light reaches over the wall
// Two pictures made from the logo: where the tubes run (A), and how far their light spreads (B).
function sign(doc, logo) {
  const shape = outsideOnly(logoDistance(logo, 0, ROOM), 0.11); const second = logo.tones > 0.02 ? logoDistance(logo, 2, ROOM) : null;
  const { size } = shape; const tubes = new ImageData(size, size);
  for (let i = 0; i < size * size; i += 1) tubes.data.set([(0.5 + shape.far[i] * 1.6) * 255, second ? Math.abs(second.far[i]) * 816 : 255, 0, 255], i * 4);
  const N = 128; const light = [new Float32Array(N * N), new Float32Array(N * N)];
  for (let i = 0; i < size * size; i += 1) {
    const at = (v) => Math.floor(((v / size * 2 - 1) * ROOM / SPREAD * 0.5 + 0.5) * N); const j = at(Math.floor(i / size)) * N + at(i % size);
    if (Math.abs(shape.far[i] - 0.03) < 0.03) light[0][j] += 1;
    if (Math.abs(shape.far[i] + 0.17) < 0.016 || (second && Math.abs(second.far[i]) < 0.03)) light[1][j] += 1;
  }
  const blur = (from, reach) => {
    let now = from;
    for (const step of [1, N, 1, N, 1, N]) {
      const next = new Float32Array(N * N);
      for (let i = 0; i < N * N; i += 1) { const place = step === 1 ? i % N : Math.floor(i / N); let sum = 0; for (let k = -reach; k <= reach; k += 1) if (place + k >= 0 && place + k < N) sum += now[i + k * step]; next[i] = sum / (reach * 2 + 1); }
      now = next;
    }
    return now;
  };
  const glow = light.map((l) => { const [near, wide] = [blur(l, 2), blur(l, 11)]; const top = (a) => a.reduce((m, v) => Math.max(m, v), 1e-6); const [a, b] = [top(near), top(wide)]; return near.map((v, i) => 0.45 * v / a + 0.55 * wide[i] / b); });
  const spread = new ImageData(N, N);
  for (let i = 0; i < N * N; i += 1) spread.data.set([Math.sqrt(glow[0][i]) * 255, Math.sqrt(glow[1][i]) * 255, 0, 255], i * 4);
  return [tubes, spread];
}

export const scene = {
  layers: sign,
  base: `
// Bricks: red = how light, green and blue = which way the surface faces.
float wall(vec2 p,out vec2 id,out float d){vec2 s=vec2(.50,.168);float row=floor(p.y/s.y);p.x+=s.x*(.5*mod(row,2.)+.05*h1(vec2(row,2.)));id=vec2(floor(p.x/s.x),row);vec2 f=vec2(p.x-id.x*s.x,p.y-row*s.y);
  f+=.010*(vec2(vn(p*17.),vn(p*17.+40.))-.5);vec2 e=min(f,s-f);float c=.022;vec2 k=max(c-e+.008,0.);d=(c-length(k));float h=smoothstep(-.006,.020,d);
  float chip=smoothstep(.70,.80,fbm(p*5.+id*3.));h-=chip*.35*h;return h*(.80+.35*h1(id+7.))+.16*vn(p*46.)+.12*fbm(p*20.);}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z+vec2(.13,.05);vec2 id;float d;
  float e=.006;vec2 i2;float d2;float h=wall(p,id,d);vec2 g=vec2(wall(p+vec2(e,0),i2,d2)-h,wall(p+vec2(0,e),i2,d2)-h)/e*.030;
  float a=.42+.38*h1(id*1.3+2.)+.30*(fbm(p*9.)-.5)+.16*(vn(p*70.)-.5);a*=1.-.5*smoothstep(.93,1.,h1(id*2.7+5.));
  a*=.78+.40*fbm(p*.8+3.);float m=smoothstep(-.002,.010,d);
  float mortar=.10+.12*fbm(p*26.);
  O=vec4(mix(mortar,.30+.70*clamp(a,0.,1.),m),clamp(-g*.5+.5,0.,1.),1.);
}`,
  main: `
vec3 bright(vec3 c){float m=max(c.r,max(c.g,c.b));c/=max(m,.001);return mix(c,vec3(1),.05);}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT;
  vec3 A=mix(vec3(1.,.07,.30),bright(uTint.rgb+.004),uTint.a);vec3 B=mix(vec3(.10,.72,1.),mix(vec3(1.,.80,.52),vec3(.55,.85,1.),step(uTint.b,uTint.r)),uTint.a);
  float dip=mod(t+3.,13.);float on=.97+.03*sin(t*5.)-.42*smoothstep(0.,.25,dip)*(1.-smoothstep(.25,1.1,dip));float on2=.97+.03*sin(t*4.1+2.);on*=1.-.35*smoothstep(.3,1.5,uScroll);on2*=1.-.35*smoothstep(.3,1.5,uScroll);
  float ground=uRes.y*.885;float wet=smoothstep(0.,uRes.y*.004,F.y-ground);
  vec2 P=p;vec2 bu=gl_FragCoord.xy/uRes;
  if(wet>0.){ // the street mirrors the wall, broken up by the water on it
    float dy=(F.y-ground)/uRes.y;vec2 w=vec2(F.x/uRes.y*9.,dy*70./(dy*6.+.35));float r=vn(w+vec2(0,t*.5))-.5;float r2=vn(w*2.7+vec2(t*.4,-t*.7))-.5;
    vec2 M=vec2(F.x+uRes.y*(.030*r+.014*r2)*(1.+dy*9.),ground-(F.y-ground)*2.6-uRes.y*.05*r);P=(M-uFocus.xy)/uFocus.z;bu=vec2(M.x/uRes.x,1.-M.y/uRes.y);}
  vec4 b=texture(uBase,bu);vec2 n=(b.gb-.5)*2.;
  vec2 gu=P/${SPREAD.toFixed(1)}*.5+.5;vec2 g=texture(uLayB,gu).rg;g*=g;float e=.018;vec2 gx=texture(uLayB,gu+vec2(e,0)).rg-texture(uLayB,gu-vec2(e,0)).rg,gy=texture(uLayB,gu+vec2(0,e)).rg-texture(uLayB,gu-vec2(0,e)).rg;
  vec2 to1=vec2(gx.r,gy.r),to2=vec2(gx.g,gy.g);to1/=length(to1)+.03;to2/=length(to2)+.03;
  vec3 brick=b.r<.27?vec3(.20,.18,.18)*(.5+2.*b.r):mix(vec3(.13,.050,.040),vec3(.60,.29,.21),(b.r-.27)/.73);
  float k1=max(.0,.62+dot(n,to1)*1.15),k2=max(0.,.62+dot(n,to2)*1.15);
  vec3 L=A*g.r*k1*on*4.3+B*g.g*k2*on2*1.5;
  // a street lamp somewhere above, and cars that pass by
  float lamp=exp(-pow(length((F/uRes.y-vec2(uRes.x/uRes.y*.12,-.12))/vec2(1.05,.95)),2.)*1.5);L+=vec3(.42,.46,.72)*(.11+.42*lamp)*max(0.,.75+dot(n,vec2(-.35,-.8)));
  float car=mod(t*.085+.35,1.)*2.6-.8;float cx=F.x/uRes.x-car;float beam=exp(-cx*cx*16.)*smoothstep(.15,.75,F.y/uRes.y)*(1.-smoothstep(.75,1.05,F.y/uRes.y)*.3);L+=vec3(1.,.86,.62)*beam*.42*max(0.,.55+n.x*sign(-cx)*1.1-n.y*.3);
  vec3 col=brick*L;
  float haze=fbm(P*.9+vec2(-t*.05,t*.03));col+=(A*g.r*on*.20+B*g.g*on2*.08)*(.35+.9*haze);
  // the sign: a dark board, the glass tubes and their light
  vec3 u=vec3(0);vec2 tu=P/${ROOM.toFixed(1)}*.5+.5;
  if(tu.x>0.&&tu.y>0.&&tu.x<1.&&tu.y<1.){
    vec2 s=textureLod(uLayA,tu,0.).rg;float f=(s.r-.5)/1.6;float px=1.2/uFocus.z;
    col*=1.-.55*smoothstep(-.02,.04,f);col+=A*smoothstep(0.,.09,f)*.055*on;
    vec2 sh=textureLod(uLayA,tu-vec2(.012,.020),0.).rg;float fs=(sh.r-.5)/1.6;col*=1.-.5*(1.-smoothstep(.0,.045,abs(fs-.03)));
    float k=abs(f-.03)/.030;float w=max(1.,px/.030);k/=w;u+=A*(1.5*exp(-k*k*1.0)+.40*exp(-k*.9))*on+vec3(1.,.93,.90)*exp(-k*k*3.4)*1.15*on;
    if(uTones>.02){float q=s.g/3.2/.026;u+=(B*(1.4*exp(-q*q)+.35*exp(-q*.9))+vec3(1)*exp(-q*q*3.4)*1.05)*on2*step(s.g,.98);}
    float q=abs(f+.17)/.017;q/=max(1.,px/.017);u+=(B*(1.0*exp(-q*q)+.22*exp(-q*.8))+vec3(1)*exp(-q*q*3.4)*.7)*on2;
  }
  col=mix(col+u,(col*.9+u*.55)*vec3(.80,.84,.95)+vec3(.004,.006,.012),wet);
  col*=1.-.75*exp(-abs(F.y-ground)/uRes.y*70.);
  // rain, seen where there is light
  for(int i=0;i<2;i++){float z=1.+float(i)*.8;vec2 m=vec2((F.x+F.y*.10)/uRes.y*34.*z,F.y/uRes.y*2.4*z-t*(3.1+float(i)));float c=floor(m.x);m.y+=h1(vec2(c,float(i)))*9.;float r=h1(vec2(c,floor(m.y)+float(i)*7.));float y=fract(m.y);
    col+=(A*g.r*on+B*g.g*on2*.6+vec3(.05,.06,.09)+vec3(1.,.86,.62)*beam*.25)*step(.62,r)*smoothstep(.12,.0,abs(fract(m.x)-.5))*smoothstep(0.,.5,y)*smoothstep(.62,.5,y)*.38*(1.-wet);}
  vec2 v=F/uRes-.5;col*=1.-.7*dot(v,v);
  col=col/(1.+col*.42)*1.16;O=vec4(finish(sqrt(max(col,0.))),1.);
}`,
};
