// Soft silk: satin that moves in slow folds, with the logo embroidered into it in shining thread, and specks of gold light in the air. The cloth takes a light shade of the client's own color, the thread a deep one.
export const scene = {
  main: `
float cloth(vec2 q,float t){                                       // long folds that run up to the right, slowly wandering
  float along=dot(q,vec2(.86,-.50)),a=dot(q,vec2(.50,.86));
  float w=vn(vec2(along*.55+t*.045,a*.45))-.5,w2=vn(vec2(along*.9-t*.035+7.,a*.8+3.))-.5;
  a+=w*1.05+.13*sin(along*1.3+t*.12);float h=.5+.5*sin(a*3.3+w2*2.6);h=pow(h,1.45);float f=.5+.5*sin(a*7.4+w*7.+w2*4.+along*.5);return h*.66+f*f*.17*(.4+h)+.045*sin(a*15.+w2*12.);}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;float t=uT;
  vec2 q=p*.86+vec2(uPtr.x*.02,uScroll*.55);float flat_=1.-.62*smoothstep(1.75,.70,length(p));                          // the cloth lies calmer under the logo
  float e=.030;float h=cloth(q,t);vec2 g=vec2(cloth(q+vec2(e,0),t)-h,cloth(q+vec2(0,e),t)-h)/e*flat_;
  vec3 pale=mix(vec3(.985,.895,.865),mix(vec3(1.),uTint.rgb/max(max(uTint.r,uTint.g),max(uTint.b,.02)),.26)*.97,uTint.a);
  vec3 dark=mix(vec3(.86,.67,.635),mix(uTint.rgb,pale,.62),uTint.a);
  vec3 Ld=normalize(vec3(-.50,-.62,.70));vec3 H=normalize(Ld+vec3(0,0,1.));
  vec3 n=normalize(vec3(-g*.95,1.));
  // the logo follows the folds a little; its threads run at a slant
  vec2 m=p+g*.016+.010*vec2(sin(t*.4+p.y*2.),cos(t*.35+p.x*2.));vec3 L=logo(m);float s=smoothstep(.40,.60,L.x);
  float d=.04;vec2 lg=vec2(logo(m+vec2(d,0)).y-logo(m-vec2(d,0)).y,logo(m+vec2(0,d)).y-logo(m-vec2(0,d)).y);
  float lit=max(0.,dot(n,Ld));float sheen=pow(max(0.,1.-abs(dot(n,H)-.985)*7.5),3.);float gleam=pow(max(0.,dot(n,H)),26.);
  float weave=.985+.030*(vn(F*vec2(.9,.22)/max(1.,uFocus.z*.006))-.5);
  vec3 col=mix(dark,pale,smoothstep(.12,.92,lit*.92+h*.16))*weave;col+=(pale*.35+vec3(.62,.58,.55))*gleam*.30+pale*sheen*.05;
  col*=.86+.20*smoothstep(-.05,.62,h);
  // pressed in around the stitches
  float ring=smoothstep(.02,.45,L.y)*(1.-s);col*=1.-.34*ring*smoothstep(-.35,.35,dot(lg,vec2(-.5,-.75))+.12);
  if(s>0.){
    bool two=L.z>.5&&uTones>.02;float an=two?-.62:.52;vec2 u=rot(an)*m;float th=u.x*92.;float row=floor(th);float k=fract(th)-.5;float len=u.y*5.+h1(vec2(row,3.))*7.;float stitch=smoothstep(.0,.06,abs(fract(len)-.5));
    float px=fwidth(th);float soft=1.-smoothstep(.35,.9,px);float round_=mix(.80,sqrt(max(0.,1.-k*k*3.4)),soft);
    vec3 thread=two?mix(vec3(.99,.95,.88),pale*1.05,.25):mix(vec3(.80,.53,.20),mix(uTint.rgb*1.25+.03,vec3(1),.02),uTint.a);
    vec2 across=rot(-an)*vec2(1.,0.);vec2 along=vec2(-across.y,across.x);vec2 slope=-lg*1.35-g*.8+across*k*1.1*soft;vec3 nn=normalize(vec3(slope,1.));
    float sh=pow(max(0.,1.-pow(dot(nn.xy*1.4-Ld.xy*.62,along),2.)*2.6),7.);float df=max(0.,dot(nn,Ld));
    vec3 c=thread*(.42+.78*df)*(.72+.36*round_)*(.90+.14*h1(vec2(row,1.)))*mix(1.,.80,(1.-stitch)*soft);c+=mix(thread,vec3(1.,.97,.90),.62)*sh*.46*round_;
    float run=dot(m,normalize(vec2(1.,.6)))-3.2*fract(t*.075)+1.6;c+=mix(thread,vec3(1.,.96,.86),.7)*exp(-run*run*34.)*.42*round_;
    col=mix(col,c,s);
  }
  // specks of light in the air
  vec3 speck=mix(vec3(1.,.90,.66),vec3(1.),uTint.a*.5);for(int i=0;i<3;i++){float k=float(i);vec2 v=F/uRes.y*(4.5+k*3.);v.y-=t*(.05+.02*k)-uScroll*(.3+.3*k);v.x+=.25*sin(t*.2+k*2.+v.y*.6);vec2 id=floor(v);vec2 r=h2(id+k*13.+4.);if(r.x>.5)continue;
    float d=length(fract(v)-.2-.6*vec2(r.y,fract(r.y*7.3)));float tw=pow(.5+.5*sin(t*(.6+r.y)+r.x*70.),3.);col+=speck*tw*(smoothstep(.034-.006*k,.004,d)*.85+.16*exp(-d*16.));}
  vec2 v=F/uRes-.5;col*=1.03-.26*dot(v,v);
  O=vec4(finish(clamp(col,0.,1.)),1.);
}`,
};
