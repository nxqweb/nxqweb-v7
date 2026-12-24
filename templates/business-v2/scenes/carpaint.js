// Polished paint: a freshly waxed car hood under honeycomb workshop lights, with the logo standing on it as clear water among the beads. The paint takes the client's own color.
// The water is worked out once when the page opens; only the lights move over them.
import { logoDistance } from "./engine.js";

const ROOM = 1.15; // a little space around the logo for its rounded edge
function water(doc, logo) {
  let seed = 9; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const paint = (size, beads) => { // each bead: which way its surface faces (red, green), how high it is (blue), and whether it belongs to the second color (alpha)
    const out = new ImageData(size, size); const d = out.data; for (let i = 0; i < d.length; i += 4) d.set([128, 128, 0, 255], i);
    for (const { x, y, r, tone, lean, long } of beads) for (let Y = Math.max(0, Math.floor(y - r * long)); Y <= Math.min(size - 1, y + r * long); Y += 1) for (let X = Math.max(0, Math.floor(x - r * long)); X <= Math.min(size - 1, x + r * long); X += 1) {
      const [c, s] = [Math.cos(lean), Math.sin(lean)]; const [a, b] = [((X - x) * c + (Y - y) * s) / (r * long), ((Y - y) * c - (X - x) * s) / r]; const q = a * a + b * b;
      if (q >= 1) continue;
      const high = Math.sqrt(1 - q) * (0.55 + 0.45 * Math.min(1, r / size * 30)); const i = (Y * size + X) * 4;
      if (high * 255 <= d[i + 2]) continue;
      d[i] = 128 + (a * c - b * s) * 127; d[i + 1] = 128 + (a * s + b * c) * 127; d[i + 2] = high * 255; d[i + 3] = tone ? 0 : 255;
    }
    return out;
  };
  // The logo is one body of water with a round edge: the closer to its outline, the steeper its surface.
  const { size, far } = logoDistance(logo, 0, ROOM); const tone = logo.picture.data; const pool = new ImageData(size, size); const at = (x, y) => far[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
  const deepest = far.reduce((m, v) => Math.max(m, v), 0); const edge = Math.min(0.17, Math.max(0.05, deepest * 0.8));
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    let [gx, gy, f] = [0, 0, 0]; for (let j = -2; j <= 2; j += 1) for (let i = -2; i <= 2; i += 1) { const v = at(x + i, y + j); gx += v * i; gy += v * j; f += v / 25; }
    const long = Math.hypot(gx, gy) || 1; const steep = Math.min(1, Math.max(0, 1 - f / edge)); const lean = Math.min(1, long / 50 / (2 / size * ROOM)) * steep ** 1.3;
    const [X, Y] = [x, y].map((v) => Math.round(((v + 0.5) / size * 2 - 1) * ROOM * 256 + 256)); const second = X >= 0 && Y >= 0 && X < 512 && Y < 512 ? tone[(Y * 512 + X) * 4 + 2] : 0;
    pool.data.set([128 - gx / long * lean * 127, 128 - gy / long * lean * 127, (0.5 + far[y * size + x] * 2.4) * 255, 255 - second], (y * size + x) * 4);
  }
  const loose = Array.from({ length: 150 }, () => ({ x: 24 + random() * 464, y: 24 + random() * 464, r: 1.8 + 11 * random() ** 4, tone: false, lean: random() * 3.14, long: 1 + 0.35 * random() }));
  return [pool, paint(512, loose)];
}

export const scene = {
  layers: water,
  main: `
// The ceiling: a honeycomb of light tubes. x = the tubes, y = the soft light around them.
vec2 ceiling(vec2 q){vec2 r=vec2(1.,1.7320508),h=r*.5;vec2 a=mod(q,r)-h,b=mod(q-h,r)-h;vec2 g=dot(a,a)<dot(b,b)?a:b;g=abs(g);float e=.5-max(dot(g,h),g.x);
  vec2 far=q*vec2(.21,.24);float in_=exp(-pow(dot(far,far),2.)*.55);return vec2(smoothstep(.046,.026,e)*(.72+.28*smoothstep(.030,.0,e)),exp(-e*9.))*in_;}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT;
  vec3 paint=mix(vec3(.010,.045,.17),uTint.rgb*uTint.rgb*.9+.004,uTint.a);
  // the hood: gently domed, with a sharp crease running away on either side
  float side=p.x*(1.+.10*p.y);float cr=abs(side)-1.72;float lip=smoothstep(-.10,.0,cr)*(1.-smoothstep(.0,.16,cr));
  vec2 q=p*vec2(.86,1.04)+vec2(p.x*p.y*.05,p.y*p.y*.045+p.x*p.x*.06);q.x+=sign(side)*(.55*smoothstep(-.09,.05,cr)+.34*max(cr,0.));q.y+=.22*smoothstep(-.06,.08,cr);
  vec2 slide=vec2(.62*sin(t*.16)+uPtr.x*.10,-.35+.42*sin(t*.11+1.)+uPtr.y*.08-uScroll*1.1);
  vec2 orange=(vec2(vn(p*26.),vn(p*26.+30.))-.5)*.0035;
  vec2 c=ceiling(q+slide+orange);
  float band=dot(p,vec2(.42,.90))-1.1*sin(t*.13+.6);float sweep=.20+.80*exp(-band*band*.34);c.y*=.35+.65*sweep;
  vec3 lamp=vec3(.86,.94,1.);
  float flake=pow(h1(floor(F/max(1.,uFocus.z*.0045))),22.);
  float dome=smoothstep(1.9,-2.2,p.y+.25*p.x*p.x);
  vec3 col=paint*(.16+.95*c.y+.70*dome*dome)+paint*flake*(.8+9.*c.y)+lamp*flake*c.y*.10;
  col+=lamp*(c.x*.80+c.y*.045)*(.75+.25*lip)*mix(1.,.55,smoothstep(1.3,.7,length(p)))*sweep;col+=paint*lip*.9;col*=1.-.55*smoothstep(.03,.0,abs(cr+.02))*.6;
  // water: loose beads, and the logo as one clear body of water
  vec2 u=p/${ROOM.toFixed(2)}*.5+.5;float px=1.5/uFocus.z;vec4 w=vec4(.5,.5,0.,1.);float cover=0.,shade=0.;bool mine=false;
  if(u.x>0.&&u.y>0.&&u.x<1.&&u.y<1.){w=textureLod(uLayA,u,0.);float f=(w.b-.5)/2.4;cover=smoothstep(-px,px,f);mine=f>-px;shade=smoothstep(-.05,.03,(textureLod(uLayA,u-vec2(.012,.022),0.).b-.5)/2.4);if(f>-.07&&!mine)w.b=1.;else if(!mine)w.b=0.;}else w.b=0.;
  if(!mine&&w.b<.5){vec2 l=p*.50+.21;vec4 o=textureLod(uLayB,fract(l),0.);cover=smoothstep(.04,.30,o.b);shade=max(shade,textureLod(uLayB,fract(l-vec2(.004,.007)),0.).b);if(cover>0.)w=o;}
  col*=1.-.60*smoothstep(.05,.6,shade)*(1.-cover);
  if(cover>0.){
    vec2 n=w.rg*2.-1.;float r=length(n);if(mine)n+=.07*(vec2(vn(p*3.+vec2(t*.5,0)),vn(p*3.+vec2(9.,t*.45)))-.5);
    vec2 up=ceiling(q*.9+slide+n*1.15);                              // the ceiling again, bent by the water
    vec2 dir=vec2(.46,.89);float low=smoothstep(-.1,1.,dot(n,dir));  // light gathers on the far side of a drop
    vec3 body=mine?mix(paint*1.6+vec3(.10,.13,.17),vec3(.72,.85,.98),.50):paint*1.4+vec3(.03,.04,.055);
    if(mine)body=mix(mix(vec3(.95,.60,.16),vec3(1.),.10)*.85,body,step(.5,w.a));
    vec3 d=body*(.52+1.9*low*low+.7*c.y);d*=1.-.66*smoothstep(.45,1.,r)*(1.-low);
    d+=lamp*(up.x*(mine?.62:.75)+up.y*.08);
    float hi=mine?pow(max(0.,dot(n,-dir)),3.)*smoothstep(1.,.62,r)*3.2:smoothstep(.30,.12,length(n-vec2(-.36,-.46)));d+=lamp*1.5*hi;d+=lamp*.45*low*smoothstep(.55,.85,r)*(1.-smoothstep(.92,1.,r));
    col=mix(col,d,cover);
  }
  vec2 v=F/uRes-.5;col*=1.-.95*dot(v,v);
  col=col/(1.+col*.35)*1.2;O=vec4(finish(sqrt(max(col,0.))),1.);
}`,
};
