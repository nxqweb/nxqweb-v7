// Drawing code (GLSL) shared by the bubbles and the sky behind them. No pictures and no video: everything is worked out live by the visitor's graphics chip.
const shared = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT;
out vec4 O;
const float TAU=6.2831853;
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h2(vec2 p){float n=h1(p);return vec2(n,h1(p+n+17.3));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=rot(.6)*p*2.03+7.1;a*=.5;}return s/.9375;}
// The color of a soap film: light bounced off its front and its back, for red, green and blue. nm: how thick the film is; c: how straight we look at it (1 = straight on).
vec3 film(float nm,float c){return .5-.5*cos(16.71*nm*sqrt(1.-(1.-c*c)/1.77)/vec3(650.,532.,450.));}
// A candle flame standing on (0,0), one unit tall. rgb: its light, already multiplied by a (how solid it is).
vec4 flame(vec2 p,float t){
  float y=p.y;p.x+=((vn(vec2(t*1.1,y*1.3-t*1.6))-.5)*.34+(vn(vec2(t*3.1,y*3.-t*3.))-.5)*.10)*max(y,0.)*max(y,0.);
  float w=.235*sqrt(clamp(y+.04,0.,1.))*pow(clamp(1.-y,0.,1.),.78)*1.75;float d=abs(p.x)/max(w,1e-3);
  float body=smoothstep(1.,.62,d)*step(-.04,y)*step(y,1.);float core=smoothstep(.86,.0,d)*smoothstep(1.,.35,y)*smoothstep(-.02,.22,y);
  vec3 c=mix(vec3(1.,.42,.07),vec3(1.,.80,.30),smoothstep(1.,.35,d));c=mix(c,vec3(1.,.97,.82),core);
  float low=smoothstep(.16,-.02,y);c=mix(c,vec3(.36,.45,1.),low*.55);float a=body*mix(1.,.55,low);return vec4(c*a,a);}
`;

// ---- one bubble. The picture is a square a little bigger than the bubble; around the bubble it is see-through.
// uMode: 0 nothing inside but a small flame, 1 a cut-out product floating inside, 2 a whole photo filling the glass, 3 only the glass (the page shows the photo under it).
export const bubbleShader = `${shared}
uniform float uSeed,uPop,uStir,uPearl,uDim; uniform vec2 uLean,uFit; uniform int uMode; uniform sampler2D uPhoto; uniform vec4 uWick;
const float ROOM=1.16;
vec4 over(vec4 top,vec4 under){return top+under*(1.-top.a);}
vec4 photo(vec2 g){
  vec2 u=g/uFit*.5+.5;
  // the candle in a logo burns: the flame's own pixels sway, more the higher they are, and its foot stands still
  if(uWick.z>0.){vec2 f=(u-uWick.xy)/uWick.zw;if(f.y>0.&&f.y<1.5&&abs(f.x)<1.1){float h=min(f.y,1.2);float side=smoothstep(1.1,.75,abs(f.x))*smoothstep(1.5,1.2,f.y);
    u.x+=side*uWick.z*h*h*((vn(vec2(uT*1.2,h*1.1-uT*1.5))-.5)*1.0+(vn(vec2(uT*3.3,h*2.6-uT*3.4))-.5)*.34);u.y-=side*uWick.w*h*h*(vn(vec2(uT*2.1,3.))-.5)*.20;}}
  if(u.x<0.||u.y<0.||u.x>1.||u.y>1.)return vec4(0);return texture(uPhoto,u);}
void main(){
  vec2 q=(gl_FragCoord.xy/uRes*2.-1.)*ROOM;float an=atan(q.y,q.x);float s=uSeed*17.;
  float back=smoothstep(.52,1.,uPop);float born=uPop>.52?back*(2.-back)*(1.+.10*sin(back*9.)*(1.-back)):1.;
  float wob=1.+(.006+.030*uStir)*(sin(an*2.+uT*1.15+s)+.6*sin(an*3.-uT*1.6+s*2.));float R=wob;
  vec2 b=q/R;float r=length(b);vec4 acc=vec4(0);
  // ---- what is inside. It stays when the glass pops.
  float inR=min(r,1.);float z=sqrt(1.-inR*inR);
  if(uMode==0){float burn=.94+.10*(vn(vec2(uT*3.,s))-.5);vec2 f=(b-vec2(0.,-.30))/(.62*burn);vec4 fl=flame(f,uT+s);float g=exp(-dot(b-vec2(0,-.02),b-vec2(0,-.02))*3.6)*(.86+.24*vn(vec2(uT*2.3,s)));
    float in1=smoothstep(1.,.9,r);acc=vec4(vec3(1.,.80,.46)*g*.62,g*.52)*in1;acc=over(fl*.96*in1,acc);
    vec2 w=b-vec2(.004*sin(uT),-.36);float wick=smoothstep(.016,.008,abs(w.x))*smoothstep(-.09,-.07,w.y)*smoothstep(.09,.05,w.y);acc=over(vec4(vec3(.26,.13,.12)*wick,wick),acc);}
  else if(uMode==1){
    vec2 g=b*(.93+.10*r*r);g=rot(.030*sin(uT*.55+s)*(1.-uPearl*.7))*g;g-=vec2(.012*sin(uT*.4+s),.016*sin(uT*.62+s*1.7));
    float pearl=uPearl*smoothstep(1.02,.45,r);acc=vec4(vec3(1.,.988,.965)*pearl*.86,pearl*.86);
    if(uWick.z>0.){vec2 at=((uWick.xy+vec2(0.,uWick.w*.55))*2.-1.)*uFit;float d=length(g-at);float gl=exp(-d*d*7.)*(.80+.5*(vn(vec2(uT*2.6,1.))-.5));acc=over(vec4(vec3(1.,.80,.34)*gl*.50,gl*.42)*smoothstep(1.,.85,r),acc);}
    else{float foot=length((g-vec2(0.,-uFit.y*.98))*vec2(1./max(uFit.x,.2),5.2));float sh=smoothstep(1.05,.1,foot)*.30*smoothstep(1.,.8,r);acc=over(vec4(vec3(.42,.16,.26)*sh,sh),acc);}
    vec4 c=photo(g)*smoothstep(1.,.93,r);acc=over(c,acc);}
  else if(uMode==2){vec2 g=b*(.84+.16*pow(inR,5.))*.985;vec4 c=photo(g);float in2=smoothstep(.992,.955,r);float round_=1.-.34*pow(inR,6.)-.10*max(-b.y,0.)*inR;c.rgb*=round_;c.rgb+=c.a*vec3(.10,.075,.05)*max(dot(vec3(b,z),normalize(vec3(-.45,.7,.55))),0.)*.8;acc=c*in2;}
  acc*=1.-.42*uDim;
  // ---- the glass
  vec2 k=b/max(born,.02);float kr=length(k);float gone=0.;
  if(uPop>0.&&uPop<=.52){float p=uPop/.30;float n=.30*fbm(b*3.4+s)+.55*distance(b,vec2(.35,.55));gone=smoothstep(n*1.05-.10,n*1.05,p*1.15-.10);}
  if(kr<1.&&(uPop<.40||uPop>.52)){
    float kz=sqrt(1.-kr*kr);float rim=pow(1.-kz,1.75);float ka=atan(k.y,k.x);
    vec2 flow=rot(kr*1.5+uT*.06+s)*k*2.1+vec2(uT*.07,-uT*.11);float swirl=fbm(flow+.8*vec2(fbm(flow+3.1),fbm(flow+8.7)));
    float nm=150.+300.*(.5-.5*k.y)+330.*swirl+120.*uStir*sin(kr*9.-uT*3.);vec3 f=film(nm,kz);f=mix(vec3(dot(f,vec3(.333))),f,1.25);
    float clear=uMode==2?.35:uPearl>0.?.35:uMode==0?.9:.45;float strong=.09*clear+.90*pow(rim,1.15);
    vec4 g=vec4(mix(vec3(1.),f,.70)*strong,strong*.70);
    // the far wall of the bubble, seen through it, and thicker glass at the very edge so it stands out on a bright sky
    float ring=smoothstep(.80,.985,kr)*smoothstep(1.,.985,kr);g=over(vec4(vec3(.62,.20,.42)*ring*.34,ring*.34),g);
    float far=smoothstep(.30,.0,abs(kr-.88))*smoothstep(1.,.0,distance(k,vec2(.30,-.72)));g.rgb+=film(nm+190.,kz).bgr*far*.16;
    // warm light gathered at the bottom, opposite the light
    float pool=smoothstep(.62,.0,distance(k,vec2(.10,-.80)))*smoothstep(1.,.9,kr);g.rgb+=vec3(1.,.63,.36)*pool*.30*clear;
    // the light itself: a soft curved window, and the candle it comes from, once upright and once small and upside down like in real glass
    float win=smoothstep(.085,.015,abs(kr-.80+.015*cos(ka*3.)))*smoothstep(.50,.24,abs(ka-2.30));float twin=smoothstep(.05,.01,abs(kr-.84))*smoothstep(.36,.08,abs(ka+.90));
    vec2 m=uLean*.035;float shine=win*.92+twin*.50;
    vec4 c1=flame(rot(-.62)*(k-vec2(-.505,.475)-m)/.20,uT+s);vec4 c2=flame(rot(2.45)*(k-vec2(.545,-.46)+m)/.105,uT+s);
    g.rgb+=shine+c1.rgb*.0;g.a=min(1.,g.a+shine*.62);g=over(vec4(mix(c1.rgb,vec3(c1.a),.55),c1.a)*.86,g);g=over(vec4(mix(c2.rgb,vec3(c2.a),.45),c2.a)*.55,g);
    float line_=smoothstep(.962,.985,kr)*smoothstep(1.,.99,kr);g.rgb+=line_*mix(vec3(1.),f,.45)*.55;g.a=min(1.,g.a+line_*.40);
    g*=smoothstep(1.,.985,kr)*(1.-gone);g.rgb=min(g.rgb,vec3(1.));
    acc=vec4(acc.rgb*(1.-g.a*.72)+g.rgb,max(g.a,acc.a+g.a*(1.-acc.a)));
    if(gone>0.){float lip=smoothstep(.25,.6,gone)*smoothstep(1.,.6,gone)*.85;acc=over(vec4(mix(vec3(1.),film(300.+300.*vn(q*3.+s),.8),.30)*lip,lip),acc);}
  }
  // the droplets of a popped bubble
  if(uPop>.10&&uPop<.75){float p=(uPop-.10)/.65;float seg=floor((an/TAU+.5)*26.);for(int i=-1;i<=1;i++){float id=mod(seg+float(i),26.);vec2 h=h2(vec2(id,s+3.));float a2=((id+.2+.6*h.x)/26.-.5)*TAU;float d=.90+.24*sqrt(p)*(.5+h.y);
      vec2 c=vec2(cos(a2),sin(a2))*d-vec2(0.,p*p*.16);float rr=(.010+.020*h.y)*(1.-p);float dd=length(q-c);float dot_=smoothstep(rr,rr*.55,dd);acc.rgb=mix(acc.rgb,mix(vec3(1.),film(250.+500.*h.x,.9),.45),dot_);acc.a=max(acc.a,dot_*.95);}}
  // a little of its light falls on the air around it
  float air=exp(-max(r-1.,0.)*17.)*step(1.,r)*.16*(1.-uDim);acc=over(acc,vec4(vec3(1.,.90,.78)*air,air));
  O=vec4(min(acc.rgb,vec3(acc.a)),acc.a);
}`;

// ---- the sky behind the page: golden hour, far candle lights out of focus, small bubbles on their way up, and on a wide screen one tall candle that burns down as people scroll.
// It never gets darker than the page's navy text can be read on; scripts/manual/store-bubbles-e2e.mjs measures that.
export const skyShader = `${shared}
uniform float uScroll,uDone,uTaper; uniform vec2 uPtr; uniform vec3 uGlow;
vec3 sky(vec2 v){
  float y=clamp(v.y+.10*sin(v.x*1.7+.6)+.05*sin(uT*.05+v.x),0.,1.);
  vec3 hi=mix(vec3(1.,.890,.812),vec3(.996,.843,.808),uDone);vec3 mid=mix(vec3(.996,.796,.725),vec3(.980,.757,.745),uDone);vec3 low=mix(vec3(.973,.690,.682),vec3(.925,.682,.745),uDone);
  vec3 c=mix(low,mid,smoothstep(.0,.48,y));c=mix(c,hi,smoothstep(.40,1.,y));
  float veil=fbm(vec2(v.x*1.3+uT*.012,v.y*2.6-uScroll*.25));c+=(veil-.5)*vec3(.085,.075,.045);return c;}
vec4 small(vec2 q,float seed){
  float r=length(q);if(r>1.)return vec4(0);float z=sqrt(1.-r*r);float rim=pow(1.-z,1.8);float an=atan(q.y,q.x);
  vec3 f=film(170.+330.*(.5-.5*q.y)+260.*vn(q*2.+seed+uT*.15),z);float a=.05+.80*rim;vec3 c=mix(vec3(1.),f,.70)*a;
  float ring=smoothstep(.80,.98,r);c=c*(1.-ring*.22)+vec3(.62,.20,.42)*ring*.22*.9;a=max(a*.70,ring*.30);
  float win=smoothstep(.10,.02,abs(r-.78))*smoothstep(.50,.22,abs(an-2.30));float twin=smoothstep(.06,.01,abs(r-.82))*smoothstep(.40,.10,abs(an+.90));
  c+=win*.75+twin*.40;a=min(1.,a+win*.6+twin*.3);return vec4(c,a)*smoothstep(1.,.96,r);}
void main(){
  vec2 F=gl_FragCoord.xy;vec2 v=F/uRes.y;float asp=uRes.x/uRes.y;vec3 col=sky(vec2(v.x-.5*asp+.5,v.y));
  // the light of the big bubble at the top of the page
  if(uGlow.z>0.){float d=distance(F,uGlow.xy)/uGlow.z;float fl=.92+.16*(vn(vec2(uT*2.4,1.))-.5);col+=vec3(.95,.80,.50)*exp(-d*d*.62)*.26*fl;
    float a=atan(F.y-uGlow.y,F.x-uGlow.x);float ray=vn(vec2(a*5.,uT*.10))*.6+vn(vec2(a*11.+4.,uT*.14))*.4;col+=vec3(1.,.93,.74)*smoothstep(.48,.86,ray)*exp(-d*.70)*.20*smoothstep(.7,1.4,d);}
  // far candle lights, out of focus
  for(int i=0;i<3;i++){float k=float(i);float z=3.1+k*1.5;vec2 m=v*z+vec2(k*3.7+uT*.006*(1.+k),-uScroll*(.10+.10*k)+k*1.3)+uPtr*.03*(k+1.);vec2 id=floor(m);vec2 h=h2(id+k*31.);if(h.x>.34)continue;
    float R=.13+.24*h.y;vec2 c=.5+(.5-R)*(2.*h2(id+k*7.+2.)-1.)*.9;float d=length(fract(m)-c);float glow=.70+.55*(vn(vec2(uT*(1.2+h.y*1.6),h.x*90.))-.5);
    float disc=smoothstep(R,R*.86,d)*(.55+.45*smoothstep(R*.45,R,d));col+=mix(vec3(1.,.80,.42),vec3(1.,.66,.60),h.y)*disc*.10*glow;}
  // small bubbles rising, the far ones first
  for(int i=0;i<4;i++){float k=float(i);float z=6.4-k*1.35;vec2 m=v*z;m.y-=uT*(.085+.040*k)-uScroll*(.18+.20*k);m.x+=k*2.7+uPtr.x*.03*(k+1.);float cx=floor(m.x);m.y+=h1(vec2(cx,k+5.))*6.;vec2 id=vec2(cx,floor(m.y));vec2 h=h2(id+k*23.);if(h.x>.30)continue;
    float R=.07+.24*h.y*h.y+.05*fract(h.x*37.);vec2 c=.5+(.46-R)*vec2(sin(uT*(.30+.3*h.y)+h.x*50.),.7*cos(uT*.26+h.y*50.));vec2 q=(fract(m)-c)/R;q*=1.+.015*sin(uT*2.+h.x*40.);vec4 b=small(q,h.y*9.+k);float soft=.50+.14*k;col=col*(1.-b.a*soft)+b.rgb*soft;}
  // the tall candle at the side: it burns down as the page is read
  if(uTaper>0.){float px=uRes.y/900.;float x=(F.x-(uRes.x-uTaper*.5))/px;float top=mix(.70,.09,uDone)*900.;float y=F.y/px-top;float w=13.;
    float lit=exp(-(x*x+max(y,0.)*max(y,0.)*.55+min(y,0.)*min(y,0.)*.10)/2600.);col+=vec3(1.,.80,.46)*lit*.42;
    float lip=2.6*sin(x*.35+1.)-smoothstep(2.,0.,abs(x))*2.;float drip=0.;for(int i=0;i<4;i++){float k=float(i);float at=(h1(vec2(k,3.))-.5)*22.;float len=26.+95.*h1(vec2(k,9.));float dx=abs(x-at);float half_=2.7+.9*h1(vec2(k,1.));drip=max(drip,smoothstep(half_+1.,half_-.4,sqrt(dx*dx+pow(max(-y-len,0.),2.)))*step(y,lip));}
    float body=smoothstep(w+.7,w-.7,abs(x))*smoothstep(lip+.7,lip-.7,y);float n=clamp(x/w,-1.,1.);vec3 wax=mix(vec3(.93,.22,.42),vec3(1.,.46,.40),clamp(-y/560.,0.,1.));wax*=.80+.30*sqrt(1.-n*n*.96);wax+=vec3(1.,.50,.28)*exp(min(y,0.)/70.)*.42;wax+=vec3(1.)*smoothstep(3.,.0,abs(x+5.5))*.20;
    col=mix(col,wax,body);col=mix(col,wax*1.05+.06,drip*.9*smoothstep(w+3.5,w+1.,abs(x)));
    float wick=smoothstep(1.5,.7,abs(x+.05*y))*smoothstep(-2.,0.,y)*smoothstep(13.,10.,y);col=mix(col,vec3(.24,.12,.12),wick);vec4 fl=flame(vec2(x,y-6.)/54.,uT);col=col*(1.-fl.a*.95)+fl.rgb;}
  col+=(h1(F+fract(uT))-.5)/255.;O=vec4(min(col,1.),1.);
}`;
