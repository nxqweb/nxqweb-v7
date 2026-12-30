// Soap bubbles: a bright, just-cleaned room full of rising bubbles, with the logo floating inside the biggest one and foam along the bottom. The logo in the bubble takes the client's own color.
export const scene = {
  main: `
// The colors of a soap film, by how thick it is.
vec3 film(float d){return .5+.5*cos(TAU*(d*vec3(1.,1.24,1.52)+vec3(.02,.30,.58)));}
// One bubble. q: place inside it (its edge at 1). Gives the light it adds (rgb) and how much it hides of what is behind (a).
vec4 bubble(vec2 q,float seed,float t,float swirl){
  float r=length(q);if(r>1.)return vec4(0);float z=sqrt(1.-r*r);float rim=pow(1.-z,1.7);
  float thick=.75+1.1*q.y*.5+1.5*rim+swirl+.35*sin(seed*20.+t*.3);vec3 f=film(thick);
  float a=.035+.60*rim;vec3 c=mix(vec3(1),f,.62)*a*1.12+(f-.45)*.10*(1.-rim);
  // the light of the room: a long curved shine near the top left, and its small upside-down twin
  float an=atan(q.y,q.x);float shine=smoothstep(.085,.02,abs(r-.76+.02*cos(an*3.)))*smoothstep(.52,.30,abs(an+2.30));float dot_=smoothstep(.070,.030,length((q-vec2(.02,-.80))*vec2(1.,1.25)));
  float twin=smoothstep(.055,.01,abs(r-.80))*smoothstep(.42,.12,abs(an-.86));
  c+=vec3(1.)*(shine*.62+dot_*.60+twin*.34);a+=shine*.40+dot_*.4+twin*.2;
  float edge=smoothstep(1.,.97,r);return vec4(c,min(a,.95))*edge;}
vec3 room(vec2 v,float t){
  vec3 c=mix(vec3(.30,.68,.88),vec3(.80,.95,.98),smoothstep(-.1,1.05,v.y));
  c+=vec3(.55,.48,.36)*exp(-length((v-vec2(.12,-.10))*vec2(.9,1.2))*2.1);
  for(int i=0;i<2;i++){float k=float(i);vec2 m=v*(2.1+k*1.7)+vec2(t*.012*(1.+k),k*3.3);vec2 id=floor(m);vec2 r=h2(id+k*9.);float R=.20+.20*r.x;float d=length(fract(m)-.5-(r-.5)*(1.-2.*R)*.9);
    c+=mix(vec3(1.,.98,.88),vec3(.55,.92,1.),r.y)*smoothstep(R,R-.05-.05*k,d)*(.05+.10*r.y)*(.75+.35*smoothstep(R*.6,R,d));}
  float ray=vn(vec2((v.x+v.y*.55)*3.2,t*.05))*.6+vn(vec2((v.x+v.y*.55)*8.,t*.07+4.))*.4;c+=vec3(1.,.97,.88)*smoothstep(.42,.85,ray)*.17*(1.-smoothstep(.2,1.1,v.y));
  return c;}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT;vec2 v=F/uRes.y;float asp=uRes.x/uRes.y;v.x-=.5*(asp-1.);
  vec3 col=room(v,t);vec3 deep=mix(vec3(.012,.20,.44),uTint.rgb*.95,uTint.a);
  // small bubbles on their way up, the far ones first and softer
  for(int i=0;i<4;i++){float k=float(i);float z=4.6-k*.95;vec2 m=F/uRes.y*z;m.y+=t*(.10+.045*k)+uScroll*(.25+.3*k);m.x+=k*2.7+uPtr.x*.02*k;float cx=floor(m.x);m.y+=h1(vec2(cx,k))*5.;vec2 id=vec2(cx,floor(m.y));vec2 r=h2(id+k*23.);
    if(r.x>.38+.05*k)continue;float R=.10+.26*r.y*r.y+.05*fract(r.x*37.);vec2 c=.5+(.5-R-.03)*vec2(sin(t*(.35+.3*r.y)+r.x*50.),.7*cos(t*.3+r.y*50.));vec2 q=(fract(m)-c)/R;
    if(dot(q,q)<1.){vec4 b=bubble(q,r.y*9.+k,t,.25*vn(q*2.+t*.2+r.x*30.));float soft=.55+.15*k;col=col*(1.-b.a*soft*.62)+b.rgb*soft;}}
  // the big one, with the logo inside
  float an=atan(p.y,p.x);float R=1.40*(1.+.010*sin(an*2.+t*1.1)+.007*sin(an*3.-t*1.5));vec2 drift=vec2(.030*sin(t*.5),.035*sin(t*.7+1.));vec2 q=(p-drift)/R;float r=length(q);
  float sh=smoothstep(1.35,.55,length(q-vec2(.10,.20)));col*=1.-.07*sh;
  if(r<1.){
    vec2 g=q*R*(1.-.10*r*r)*1.10;g=rot(.045*sin(t*.45))*g;g.x*=1.+.035*sin(t*.6);
    float under=logo(g-vec2(.05,.085)).y;col=mix(col,col*vec3(.62,.78,.86),smoothstep(.15,.9,under)*.55*smoothstep(1.,.8,r));
    vec3 L=logo(g);float px=1.3/uFocus.z;float m=smoothstep(.35,.65,L.x);float e=.035;vec2 n=vec2(logo(g+vec2(e,0)).y-logo(g-vec2(e,0)).y,logo(g+vec2(0,e)).y-logo(g-vec2(0,e)).y);
    float up=dot(n,vec2(.45,.80));vec3 ink=deep*(1.05+.25*(1.-g.y))+vec3(.05,.10,.14)*(.5-g.y*.5);if(uTones>.02)ink=mix(ink,mix(vec3(1.,.80,.30),vec3(1.),uTint.a*.75)*(.98-.08*g.y),smoothstep(.35,.65,L.z));
    ink+=vec3(.75,.9,1.)*max(up,0.)*.75-vec3(.10,.10,.08)*max(-up,0.)*1.2;float gl=smoothstep(.10,.0,abs(g.y+.55*g.x+.25-1.9*sin(t*.23)))*.10;ink+=gl;
    col=mix(col,ink,m);
    vec4 b=bubble(q,3.,t,.55*fbm(rot(r*1.4+t*.05)*q*2.2+vec2(t*.07,-t*.10)));col=col*(1.-b.a*.60)+b.rgb*.95;
  }
  // foam along the bottom: three rows of suds, rising a little as people scroll
  for(int i=0;i<3;i++){float k=float(i);float z=26.-k*5.;float top=uRes.y*(.875+.045*k-.05*smoothstep(0.,1.5,uScroll));vec2 f=vec2(F.x,F.y-top)/uRes.y;f.x+=k*.37+.004*sin(t*.4+k*2.);
    if(f.y<-.050-.95/z)continue;
    vec2 m=f*z;vec2 c0=floor(m);float best=9.;vec2 bq=vec2(0);float bs=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 id=c0+vec2(x,y);vec2 h=h2(id+k*31.);float rr=.56+.22*h.y;vec2 c=id+.5+.34*(h-.5)*2.;float cx=c.x/z;if(c.y/z<-.030*sin(cx*7.+k*2.)-.020*sin(cx*17.+k))continue;vec2 d=(m-c)/rr;float l=dot(d,d);if(l<1.&&l<best){best=l;bq=d;bs=h.x;}}
    if(best<1.){float l=sqrt(best);vec3 fo=mix(vec3(.90,.972,.992),vec3(1.),smoothstep(.8,-.3,bq.y+.25*(bs-.5)));fo*=1.-.055*smoothstep(.50,.95,l)*smoothstep(-.6,.7,bq.y);fo=mix(fo,film(l*.9+bs*3.+t*.05),.07*smoothstep(.45,.95,l));fo+=.12*smoothstep(.34,.08,length(bq-vec2(-.32,-.40)));fo*=.965+.018*k;col=mix(col,fo,(.80+.08*k)*smoothstep(1.,.80,l));}
    else if(f.y>.055)col=vec3(.93,.98,.995)*(.965+.018*k);}
  O=vec4(finish(min(col,1.)),1.);
}`,
};
