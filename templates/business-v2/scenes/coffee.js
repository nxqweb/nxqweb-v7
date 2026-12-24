// Coffee table: a cup in the morning sun with the logo as foam, steam, and leaf shadows from the window. The table, saucer and beans never move, so they are drawn once and kept.
// The stripe on the saucer follows the client's own color.
export const scene = {
  base: `
const vec3 Ld=normalize(vec3(-.55,-.62,.62));
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
vec3 wood(vec2 p){p=rot(-.20)*p;float pl=floor(p.y/1.55);float fy=fract(p.y/1.55);vec2 q=vec2(p.x*.55+pl*7.3,p.y);
  float warp=fbm(q*vec2(.9,1.6)+pl*3.);float g=fbm(vec2(q.x*1.1,q.y*16.+warp*7.));float ringv=.5+.5*sin((q.y*3.+warp*5.+.25*sin(q.x*2.))*6.);
  float fine=vn(vec2(q.x*7.,q.y*120.));
  vec3 c=mix(vec3(.105,.058,.034),vec3(.255,.145,.082),g*.62+ringv*.24+fine*.12);c*=.82+.36*h1(vec2(pl,4.));
  c*=smoothstep(0.,.018,fy)*smoothstep(0.,.018,1.-fy)*.75+.25;return c;}
float bean(vec2 p,out vec3 col,float seed){vec2 a=vec2(.150,.104);float d=length(p/a)-1.;float z=sqrt(max(0.,1.-dot(p/a,p/a)));
  vec3 n=normalize(vec3(p/a*.95,z+.25));float cr=abs(p.y-.018*sin(p.x*22.));float cut=smoothstep(.006,.020,cr);
  float l=max(dot(n,Ld),0.);float s=pow(max(dot(n,normalize(Ld+vec3(0,0,1))),0.),26.);
  col=mix(vec3(.16,.078,.040),vec3(.27,.140,.072),seed)*(.28+1.15*l)+vec3(1.,.86,.66)*s*.30;col*=mix(.22,1.,cut);return d*.104;}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float px=1.3/uFocus.z;
  float r=length(p);vec3 col=wood(p*1.05+vec2(1.3,.4));float spec=.12;
  // soft shadow of the saucer on the table
  float sh=1.-smoothstep(2.25,3.15,length(p-vec2(.26,.30)));col*=1.-.78*sh;
  // beans, scattered in loose groups
  for(int oy=-1;oy<=1;oy++)for(int ox=-1;ox<=1;ox++){vec2 cs=vec2(.37);vec2 id=floor(p/cs)+vec2(ox,oy);vec2 rr=h2(id+2.7);vec2 c=(id+.5+(rr-.5)*.7)*cs;
    float grp=vn(id*.27+5.4);if(h1(id+8.)>smoothstep(.50,.80,grp)*.9||length(c)<2.86)continue;
    vec2 bp=rot(h1(id+1.)*TAU)*(p-c);float ss=.92+.3*rr.x;
    float sd=length((rot(h1(id+1.)*TAU)*(p-c-vec2(.035,.045)))/vec2(.165,.12)/ss)-1.;col*=1.-.62*(1.-smoothstep(-.2,.5,sd));
    vec3 bc;float d=bean(bp/ss,bc,rr.y);col=mix(bc,col,smoothstep(-px,px,d*ss));}
  // saucer: height by radius, lit from the window side
  vec3 glaze=vec3(.905,.865,.80);
  if(r<2.62){float e=.01;
    #define SH(x) (.16*smoothstep(1.55,2.5,x)+.05*smoothstep(2.40,2.52,x)-.09*smoothstep(2.53,2.62,x)-.03*smoothstep(1.62,1.70,x)+.03*smoothstep(1.70,1.78,x))
    float dh=(SH(r+e)-SH(r-e))/(2.*e);vec3 n=normalize(vec3(-p/r*dh*1.7,1.));float l=max(dot(n,Ld),0.);
    vec3 c=glaze*(.30+.88*l)*(.97+.05*vn(p*26.));c=mix(c,mix(vec3(.36,.215,.13),uTint.rgb*uTint.rgb,uTint.a)*(.4+l),smoothstep(2.525,2.55,r)*.85);
    c+=vec3(1.,.95,.85)*pow(max(dot(n,normalize(Ld+vec3(0,0,1))),0.),50.)*.35;
    float cs=1.-smoothstep(1.45,2.18,length(p-vec2(.24,.28)));c*=1.-.62*cs;
    float hs=1.-smoothstep(.05,.42,seg(p,vec2(1.55,1.02),vec2(2.12,1.36))-.10);c*=1.-.4*hs;
    col=mix(c,col,smoothstep(2.60-px,2.60+px,r));spec=mix(.55,spec,step(2.60,r));}
  // handle
  {vec2 a=vec2(1.18,.70),b=vec2(1.98,1.17);float d=seg(p,a,b);float wd=.155+.03*smoothstep(1.4,2.,length(p));float k=d/wd;if(k<1.1){vec2 ax=normalize(b-a);vec2 no=vec2(-ax.y,ax.x);float side=dot(p-a,no)/wd;
    vec3 n=normalize(vec3(no*side*.95+ax*.5*smoothstep(.72,1.,dot(p-a,ax)/length(b-a)),sqrt(max(.05,1.-side*side*.9))));float l=max(dot(n,Ld),0.);vec3 c=glaze*(.26+.92*l)+vec3(1.,.95,.86)*pow(max(dot(n,normalize(Ld+vec3(0,0,1))),0.),40.)*.4;
    col=mix(c,col,smoothstep(1.-px/wd,1.+px/wd,k));}}
  // cup wall and rim (the coffee itself is drawn live)
  if(r<1.60){vec2 u=p/r;float k=(r-1.50)/.085;vec3 n=normalize(vec3(u*clamp(k,-1.,1.)*1.0,sqrt(max(.08,1.-k*k))));float l=max(dot(n,Ld),0.);
    vec3 rim=glaze*(.30+.92*l)+vec3(1.,.96,.88)*pow(max(dot(n,normalize(Ld+vec3(0,0,1))),0.),36.)*.6;
    float inl=max(dot(normalize(vec3(-u*.9,.55)),Ld),0.);vec3 wall=glaze*(.20+.80*inl)*mix(.62,1.,smoothstep(1.30,1.43,r));wall=mix(wall*vec3(.62,.42,.28),wall,smoothstep(1.30,1.345,r));
    vec3 c=mix(wall,rim,smoothstep(1.415,1.43,r));c=mix(c,col,smoothstep(1.575-px,1.575+px,r));col=c;}
  O=vec4(sqrt(max(col,0.)),spec);
}`,
  main: `
// Coffee, part 2: every frame. Sun through a window with leaves moving outside, the foam logo, steam.
float leaves(vec2 q){float s=0.;q=rot(-.5)*q;float sway=.10*sin(uT*.55)+.06*sin(uT*.93+1.);q+=vec2(sway*(1.+.4*q.y),sway*.5);
  float a=fbm(q*vec2(1.25,.72)+3.);float b=fbm(rot(.9)*q*vec2(2.6,1.3)+vec2(sway*1.6,uT*.02)+11.);return smoothstep(.40,.62,a*.62+b*.44);}
float windowLight(vec2 p){vec2 q=rot(.42)*(p-vec2(.2,-.1));q.x+=q.y*.32;float a=smoothstep(-3.5,-3.05,q.x)*(1.-smoothstep(3.1,3.6,q.x));
  float bar=smoothstep(.05,.17,abs(q.x+1.85));float bar2=smoothstep(.05,.17,abs(mod(q.y-.05,3.3)-1.65));return a*bar*bar2;}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);float zoom=1.-.10*smoothstep(0.,1.6,uScroll);
  vec2 G=uFocus.xy+(F-uFocus.xy)*zoom;vec2 p=(G-uFocus.xy)/uFocus.z;float r=length(p);
  vec4 b=texture(uBase,vec2(G.x/uRes.x,1.-G.y/uRes.y));vec3 col=b.rgb*b.rgb;float spec=b.a;
  if(r<1.345){
    // slow turn and drift of the coffee; the foam bends a little and settles back
    float a=.05*sin(uT*.35)+.05*r*sin(uT*.5+r*2.);vec2 q=rot(a)*p;
    vec2 wv=vec2(fbm(q*2.3+uT*.07)-.5,fbm(q*2.3+9.-uT*.06)-.5);vec2 m=q+.075*(vec2(vn(q*1.9+uT*.09),vn(q*1.9+5.-uT*.08))-.5)+wv*.03;
    vec3 L=logo(m*1.02);float foam=smoothstep(.36,.62,L.y+.10*(vn(q*24.)-.5));float halo=smoothstep(.02,.55,L.y);
    float sw=fbm(rot(r*1.6+uT*.03)*q*2.1+wv*2.);vec3 cof=mix(vec3(.150,.060,.022),vec3(.44,.215,.085),smoothstep(.28,.78,sw)*.85);
    cof=mix(cof,vec3(.50,.27,.115),smoothstep(1.05,1.30,r)*.65);cof=mix(cof,vec3(.105,.040,.016),halo*(1.-foam)*.55);
    float bub=vn(q*46.);cof+=vec3(.22,.13,.06)*smoothstep(.80,.95,bub)*smoothstep(1.12,1.30,r)*.6;
    vec3 milk=vec3(.95,.86,.70)*(.88+.14*vn(q*9.+wv*4.))-vec3(.10,.13,.14)*(1.-L.y);milk*=mix(vec3(1),vec3(.86,.62,.38),smoothstep(.3,.7,L.z));
    vec3 c=mix(cof,milk,foam);
    float e=.05;vec2 gr=vec2(logo(m+vec2(e,0)).y-logo(m-vec2(e,0)).y,logo(m+vec2(0,e)).y-logo(m-vec2(0,e)).y);c*=1.+clamp(dot(gr,vec2(.55,.62)),-.22,.22);
    c*=.62+.38*(1.-smoothstep(1.02,1.34,length(p+vec2(.10,.12))));c*=.92;
    vec2 rq=rot(.42)*(p-vec2(-.55,-.72)+wv*.10);float refl=smoothstep(.34,.24,abs(rq.x))*smoothstep(.20,.12,abs(rq.y))*smoothstep(.012,.04,abs(rq.x));c+=vec3(1.,.93,.80)*refl*.16;
    col=mix(c,col,smoothstep(1.345-1.6/uFocus.z,1.345,r));spec=.5;}
  float w=windowLight(p),lv=leaves(p*.8);float sun=w*mix(1.,.16,lv);
  vec3 amb=vec3(.40,.43,.55),key=vec3(2.05,1.50,.95);vec3 lit=col*(amb+key*sun);
  lit+=vec3(1.,.8,.5)*sun*spec*.035;
  // steam: thin curls that climb away from the cup
  vec2 s=p-vec2(0,-.25);float up=-s.y;float wid=.85+up*.36;float body=smoothstep(-.75,.5,up)*exp(-max(up,0.)*.42)*exp(-pow(s.x/wid-.12*sin(uT*.4+up),2.)*1.7);
  vec2 sp=vec2(s.x*1.15,s.y*.62+uT*.34);vec2 wr=vec2(fbm(sp*1.2+uT*.05),fbm(sp*1.2+5.2-uT*.04));float d=fbm(sp*1.5+wr*2.3);float d2=1.-abs(2.*fbm(sp*vec2(2.2,1.2)+wr*3.1+3.)-1.);
  float st=body*(smoothstep(.44,.80,d)*.66+pow(d2,6.)*.75*smoothstep(.34,.66,d));
  lit=mix(lit,vec3(1.,.95,.88)*(.42+.75*smoothstep(.0,1.,w)),clamp(st*.95,0.,.62));
  // dust in the sunlight
  for(int k=0;k<2;k++){float z=5.+float(k)*4.;vec2 m=p*z*.45+vec2(uT*.05,-uT*.035*(1.+float(k)));vec2 id=floor(m);vec2 rr=h2(id+float(k)*31.);vec2 c=.2+.6*rr;float tw=.5+.5*sin(uT*(.6+rr.x)+rr.y*30.);lit+=vec3(1.,.85,.6)*sun*tw*step(.72,rr.x)*smoothstep(.055,.0,length(fract(m)-c))*.55;}
  vec2 v=F/uRes-.5;lit*=1.-.55*dot(v,v)*1.6;
  lit*=mix(1.,.62,smoothstep(.2,1.4,uScroll));
  lit=lit/(1.+lit*.32)*1.18;O=vec4(finish(sqrt(max(lit,0.))),1.);
}`,
};
