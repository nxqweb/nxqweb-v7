// Pool water: a tiled floor under moving water, with the logo laid in tiles and rings where drops land. The colors of the middle circle follow the client's own color.
export const scene = {
  follow: 0.5, // the floor slides by at half the speed of the page
  ripples: true,
  main: `
// Water surface height: slow swell, small chop, and rings from drops.
float ring(vec2 q,vec2 c,float age){if(age<0.||age>5.)return 0.;float d=length(q-c)-age*.62;return .030*sin(d*17.)*exp(-d*d*16.)*exp(-age*.62)*smoothstep(0.,.12,age);}
float height(vec2 q){float t=uT;float h=.018*sin(dot(q,vec2(1.3,.8))+t*.9)+.014*sin(dot(q,vec2(-.9,1.7))-t*1.1)+.008*sin(dot(q,vec2(3.1,-1.4))+t*1.7);
  h+=.020*(vn(q*2.1+vec2(t*.32,-t*.21))-.5)+.007*(vn(q*5.3-vec2(t*.5,t*.37))-.5);
  float n=floor(t/3.4);for(int j=0;j<2;j++){float k=n-float(j);vec2 z=h2(vec2(k,3.7));vec2 c=vec2(cos(z.x*TAU),sin(z.x*TAU))*(1.0+.5*z.y);h+=ring(q,c,t-k*3.4)*.62;}
  for(int i=0;i<6;i++)if(uRip[i].z>-50.)h+=ring(q,uRip[i].xy,t-uRip[i].z)*.8;
  return h;}
float net(vec2 uv,float t){vec2 p=mod(uv*TAU,TAU)-250.;vec2 i=p;float c=1.;for(int n=0;n<4;n++){float tt=t*(1.-3.5/float(n+1));i=p+vec2(cos(tt-i.x)+sin(tt+i.y),sin(tt-i.y)+cos(tt+i.x));c+=1./length(vec2(p.x/(sin(i.x+tt)/.005),p.y/(cos(i.y+tt)/.005)));}c/=4.;c=1.17-pow(c,1.4);return clamp(pow(abs(c),8.),0.,1.4);}
void main(){
  vec2 F=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 p=(F-uFocus.xy)/uFocus.z;
  float w=max(.35,1.+.085*p.y);vec2 q=p/w;                       // the far side of the pool leans away
  float e=.02;float h=height(q);vec2 g=vec2(height(q+vec2(e,0))-h,height(q+vec2(0,e))-h)/e;
  vec2 b=q+g*.34;                                                // what the bent light shows of the floor
  float s=1./21.;vec2 id=floor(b/s),f=fract(b/s);vec2 c=(id+.5)*s;
  float px=1.6/(uFocus.z*s*w);float gr=smoothstep(.055,.055+px,f.x)*smoothstep(.055,.055+px,1.-f.x)*smoothstep(.055,.055+px,f.y)*smoothstep(.055,.055+px,1.-f.y);
  float r=h1(id+3.1),r2=h1(id*1.7+9.);
  vec3 tile=mix(vec3(.36,.82,.88),vec3(.52,.92,.94),r);tile=mix(tile,vec3(.80,.99,.98),step(.86,r2)*.8);tile=mix(tile,vec3(.16,.62,.78),step(r2,.12)*.7);
  float R=length(c);
  float band=smoothstep(1.27,1.28,R)*(1.-smoothstep(1.39,1.40,R));float band2=smoothstep(1.46,1.47,R)*(1.-smoothstep(1.52,1.53,R));
  float disc=1.-smoothstep(1.26,1.28,R);
  vec3 deck=mix(mix(vec3(.03,.34,.60),vec3(.07,.46,.72),r),uTint.rgb*(.85+.35*r),uTint.a);tile=mix(tile,deck,disc);
  tile=mix(tile,mix(mix(vec3(.03,.18,.38),vec3(.05,.25,.47),r),uTint.rgb*(.42+.2*r),uTint.a),max(band,band2));
  vec3 L=vec3(0);for(int i=0;i<4;i++)L+=logo(c+(vec2(float(i&1),float(i>>1))-.5)*s*.5)*.25;
  tile=mix(tile,mix(vec3(1.,.99,.94),vec3(1.,.87,.55),max(step(.80,r)*.6*(1.-step(.02,uTones)),smoothstep(.35,.6,L.z)))*1.12,smoothstep(.40,.52,L.x));
  vec3 col=mix(tile*.74+vec3(.02,.09,.11),tile,gr);
  vec2 cu=b*.42+g*.25;float ca=min(net(cu,uT*.42+23.),net(rot(.7)*cu*.83+.37,uT*.36+61.)+.05);ca=ca*2.3+.45*net(cu*.5+.2,uT*.3+11.);ca=ca/(1.+ca*.35);
  float deep=smoothstep(-1.,1.,dot(p,normalize(vec2(.75,-.5)))*.28+vn(q*.5)*.25);
  vec3 water=mix(vec3(.82,1.,1.),vec3(.26,.74,.90),deep);
  col*=water*(.86+.55*ca);col+=vec3(.62,.86,.80)*ca*(.46-.16*deep);
  vec3 n=normalize(vec3(-g*1.6,1.));vec3 hv=normalize(vec3(-.32,-.42,1.));
  float sp=pow(max(dot(n,hv),0.),420.);float sky=pow(1.-n.z,1.2)*2.2;
  col+=vec3(1.,.98,.9)*sp*1.5+vec3(.55,.85,1.)*sky*.32;
  col=mix(col,vec3(.03,.30,.50),smoothstep(0.,2.6,uScroll)*.35);
  O=vec4(finish(col),1.);
}`,
};
