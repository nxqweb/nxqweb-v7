// Glowing coals: a bed of embers seen from above, with the logo burning in it, small flames licking up from its edges and sparks rising. The flames and sparks take the client's own color.
// The coals never move, so they are drawn once and kept. The glow breathes slowly and never flashes.
export const scene = {
  base: `
// Coals: red = how lit the lump is, green = how far from its edge, blue = a number of its own. Three sizes of rounded lumps, the big ones on top.
vec3 lumps(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;vec2 id=vec2(0),at=vec2(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec2 o=.5+.40*(h2(i+g)-.5)*2.;vec2 r=g+o-f;float n=h1(i+g+5.);float s=sin(n*TAU),c=cos(n*TAU);vec2 e=vec2(c*r.x-s*r.y,(s*r.x+c*r.y)*(1.15+.5*n));float d=max(length(e),max(abs(e.x),abs(e.y))*1.12);if(d<a){b=a;a=d;id=i+g;at=r;}else if(d<b)b=d;}
  return vec3(b-a,h1(id*1.7+2.),a);}
float relief(vec2 p){vec2 w=.10*(vec2(fbm(p*2.6),fbm(p*2.6+20.))-.5);vec3 k=lumps((p+w)*2.5);float h=smoothstep(0.,.42,k.x)*(1.-k.z*.55);h+=.20*fbm(p*8.+k.y*9.)+.07*vn(p*42.);return h;}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;vec2 w=.10*(vec2(fbm(p*2.6),fbm(p*2.6+20.))-.5);vec3 k=lumps((p+w)*2.5);
  float e=.010;float h=relief(p);vec3 n=normalize(vec3(h-relief(p+vec2(e,0)),h-relief(p+vec2(0,e)),e*1.7));
  float l=max(0.,dot(n,normalize(vec3(-.45,-.65,.6))));float ash=smoothstep(.45,.75,fbm(p*3.2+k.y*5.))*smoothstep(.10,.45,k.x);
  O=vec4(clamp(l*(.45+.30*k.y)+ash*.30*(.4+l),0.,1.),clamp(k.x*1.6+.10*(vn(p*30.)-.5),0.,1.),k.y,1.);
}`,
  main: `
vec3 fire(float h){h=max(h,0.);return vec3(1.9*smoothstep(0.,.55,h),1.15*pow(smoothstep(.16,1.05,h),1.5),.95*pow(smoothstep(.62,1.35,h),2.));}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT;float calm=1.-.45*smoothstep(.1,1.5,uScroll);
  vec3 own=uTint.rgb/max(max(uTint.r,uTint.g),max(uTint.b,.02));
  vec2 shim=(vec2(vn(p*5.+vec2(0,t*1.6)),vn(p*5.+vec2(7.,t*1.6)))-.5)*.016;                     // hot air
  vec3 b=texture(uBase,gl_FragCoord.xy/uRes+vec2(shim.x,-shim.y)*uFocus.z/uRes*.8).rgb;
  float air=fbm(p*.75+vec2(t*.05,-t*.07));float breath=.5+.5*sin(t*.55+b.b*TAU+p.x*.6);
  float heat=smoothstep(.38,.72,air)*1.05+.22*breath*b.b;float reach=exp(-dot(p,p)*.16);heat=(heat*.80+.10)*(.42+.75*reach);
  float gap=pow(1.-b.g,3.2);                                                                    // between the coals
  vec3 L=logo(p+shim*1.5);float near=L.y;
  float hot=heat*(gap*1.10+.46*(1.-b.g*.8)*b.b*b.b*heat)+near*.42*gap;
  vec3 coal=b.r*vec3(.30,.26,.26)*(.30+.35*reach)+b.r*vec3(1.,.36,.10)*(.10+.55*near+.16*heat);
  vec3 col=coal+fire(hot*calm)*.85;
  // the logo: coals burning at full heat, their gaps still showing, its edge nibbled by the heat
  float nib=(vn(p*17.+vec2(0,t*.35))-.5)+(vn(p*41.)-.5)*.16-.16*b.g+.05;float m=smoothstep(.40,.62,L.y*1.02+nib*.62);m=mix(m,L.x,.30);
  float core=.80+.26*(vn(p*3.4+vec2(t*.20,-t*.45))-.5)+.16*b.r-.34*b.g*(.55+.45*b.b)+.16*gap+.05*sin(t*.9+b.b*9.);
  vec3 glow=fire(core*1.02*calm+.06);vec3 two=mix(vec3(1.,.96,.86)*1.35,own*1.25+.45,uTint.a)*(.62+.45*core);if(uTones>.02)glow=mix(glow,two,smoothstep(.35,.65,L.z)*.85);
  col=mix(col,glow,m);
  // flames: the shape pulled upwards by moving noise
  if(abs(p.x)<1.5&&abs(p.y+.2)<1.6){
    float fl=0.;for(int i=1;i<=6;i++){float k=float(i);vec2 s=p+vec2((vn(vec2(p.x*4.5+k*.7,p.y*2.6+t*2.0+k*.30))-.5)*.10*k,.070*k);fl+=logo(s).y*(1.-k*.13);}
    float lick=fl*.42*smoothstep(.36,.74,vn(vec2(p.x*6.,p.y*3.0+t*2.4))*.62+vn(vec2(p.x*13.,p.y*6.+t*3.6))*.38);
    vec3 flame=mix(vec3(1.25,.46,.09),own*1.15,uTint.a*.72);col+=flame*lick*(1.-m*.75)*.95*calm;col+=mix(vec3(1.,.34,.08),own,uTint.a*.45)*near*.16*(1.-m)*calm;
  }
  // sparks
  for(int i=0;i<3;i++){float k=float(i);float z=3.4+k*2.6;vec2 v=p*z*.5;v.y+=t*(.62+.24*k);v.x+=.32*sin(v.y*.9+k*2.+t*.3);vec2 id=floor(v);vec2 r=h2(id+k*17.);vec2 c=.2+.6*r;vec2 d=fract(v)-c;d.y*=.55;float tw=.45+.55*sin(t*(1.6+r.x*1.8)+r.y*40.);
    float s=length(d);col+=mix(vec3(1.,.52,.14),own+.12,uTint.a*.6)*step(.60,r.x)*max(0.,tw)*(smoothstep(.040,.008,s)*2.2+.10*exp(-s*13.))*(.35+.9*reach)*calm;}
  float sm=fbm(p*vec2(.7,.45)+vec2(t*.03,t*.16));col+=vec3(.20,.10,.07)*smoothstep(.5,.85,sm)*.30*reach;
  vec2 v=F/uRes-.5;col*=1.-1.05*dot(v,v);
  col=col/(1.+col*.40)*1.2;O=vec4(finish(sqrt(max(col,0.))),1.);
}`,
};
