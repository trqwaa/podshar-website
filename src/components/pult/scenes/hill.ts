import { NOISE, NOISE_TEX, QUAD_VS, attr, noiseTexture, program, type GL, type Program, type Scene } from './gl';
import { IRON } from './iron';
import type { MeshKind } from './mesh';
import { sculpt } from './sculpt';

/**
 * Сайлент хилл: чем ниже раздел, тем хуже место (просьба владельца от 2 января
 * 2027; втроём они фанаты второй части). Смотровая над озером → туман и один
 * фонарь → квартира → больница → ржавое нутро → мопс за пультом: у второй
 * части есть концовка, где за всем стояла собака.
 *
 * **Мест мало, и в каждом почти ничего нет.** Сначала здесь стоял город с
 * домами, и каждый дом показывал, что он картонный (владелец: «видно много
 * недочётов»). Теперь всё держит свет сзади: кто-то стоит против него, видно
 * силуэт, его тень на полу, отражение и лучи, которые он собой режет.
 *
 * Чудовища слеплены сетками (`mesh.ts`) и шевелятся в вершинном шейдере; места
 * — луч в коробку, без обхода поля. Фонарик смотрит за курсором.
 *
 * Один шейдер на всё не собирать: первая версия обходила фигуры лучом и
 * собиралась на Windows полминуты.
 */

/** Места по порядку вниз. */
const LAKE = 0;
const FOG = 1;
const HOME = 2;
const WARD = 3;
const RUST = 4;

const COMMON = `uniform vec2 res,shift,torch; uniform vec3 ro,Lp,Lc,box,win,feet[6]; uniform float t,night,aspect,F,pick,n,go,zone,lv,door,tube; ${NOISE}${NOISE_TEX}
const vec3 RED=vec3(.851,.227,.204);
mat2 R(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
float end,dark,beam; vec3 fog;
void look(){ end=smoothstep(n-1.75,n-1.1,pick); dark=zone<.5?night:zone<1.5?clamp(night+(lv-1.5)*.13,0.,1.):1.;
  fog=zone<.5?mix(vec3(.50,.545,.55),vec3(.088,.102,.114),dark):zone<1.5?mix(vec3(.335,.350,.352),vec3(.046,.051,.056),dark):zone<2.5?vec3(.030,.032,.031):zone<3.5?vec3(.030,.027,.020):vec3(.034,.016,.011);
  beam=mix(.0,1.,smoothstep(.35,.85,dark)); }
float aim(vec3 rd){ vec2 tq=torch-shift; tq.x*=aspect; return clamp(dot(rd,normalize(vec3(tq/F,-1.))),0.,1.); }
// Где на полу стоит вода. Отражения фигур спрашивают у неё же.
float wetAt(vec2 p){ return zone<.5?smoothstep(.40,.54,N(p*vec2(.62,.50)+1.7)):zone<1.5?smoothstep(.37,.53,N(p*vec2(.62,.40)+3.)):zone<2.5?.10:zone<3.5?.30+.70*smoothstep(.40,.56,N(p*vec2(.9,.45)+6.)):.22+.55*smoothstep(.44,.58,N(p*vec2(.8,.5)+2.)); }
// Круги от капель.
vec2 rings(vec2 p){ vec2 s=vec2(0.); for(int i=0;i<2;i++){ float fi=float(i); vec2 g=p*(2.1+fi*1.4)+fi*7.3,id=floor(g); float h=h1(id+fi*3.),T=t*(.8+.5*h)+h*9.,ph=fract(T),c=floor(T); vec2 e=fract(g)-.5-(vec2(h1(id+c),h1(id+c+5.))-.5)*.44; float l=length(e),k=l-ph*.30; s+=e/max(l,.02)*sin(k*64.)*exp(-k*k*420.)*(1.-ph)*step(.25,h); } return s; }
// Туман, стелющийся по земле.
float low(vec2 p){ return smoothstep(.34,.66,N(p*.42+vec2(t*.05,t*.02))*.6+N(p*1.1-vec2(t*.07,0.))*.4); }
// Тени от фигур: свет сзади, и они тянутся к нам.
float shade(vec3 p){ float s=1.; for(int i=0;i<6;i++){ vec3 f=feet[i]; if(f.z<.01) continue; vec2 a=f.xy-Lp.xz,b=p.xz-Lp.xz; float L=length(b); vec2 d=b/max(L,.01); float al=dot(a,d),pr=abs(a.x*d.y-a.y*d.x)-p.y*0.,h=p.y+(Lp.y-p.y)*(L-al)/max(L,.01),w=f.z*(1.+.35*max(L-al,0.)); s*=1.-.88*smoothstep(w*1.25,w*.45,pr)*smoothstep(2.1,1.5,h)*smoothstep(-.10,.12,L-al); } return s; }
// Воздух в тумане: светлее к фонарю.
vec3 air(vec3 rd,vec2 q){ vec3 c=fog*(1.10-.55*smoothstep(0.,.75,abs(rd.y-.05)))*(1.+.42*(N(q*vec2(.9,1.8)+vec2(t*.03,0.))-.46)); float a=length(cross(rd,normalize(Lp-ro))); return c+Lc*(exp(-a*2.6)*.16+exp(-a*9.)*.34)*mix(.35,1.,dark); }
`;
const RAY = 'vec2 ndc=gl_FragCoord.xy/res*2.-1., q=ndc-shift; q.x*=aspect; vec3 rd=normalize(vec3(q/F+vec2(0.,-.02),-1.)); look(); float ai=aim(rd),cone=pow(ai,46.),wide=pow(ai,13.);';

const PLACES = 'layout(location=0) in vec3 p; layout(location=1) in vec3 nn; layout(location=2) in vec2 sh;';

const CAR_YAW = '-0.52';
/**
 * Смотровая над озером — верх сцены: с такой площадки вторая часть и
 * начинается. Небо, горы, вода и ёлки считаются по лучу одной функцией, её же
 * зовут лужи — поэтому в них отражается настоящий лес.
 */
const OVER = `out vec4 o; uniform vec3 car; ${COMMON}
float cl(vec2 p){ return N(p*1.1)*.52+N(p*2.3+7.)*.30+N(p*5.3+3.)*.18; }
vec3 mist(){ return mix(vec3(.50,.545,.55),vec3(.088,.102,.114),dark); }
vec3 sky(vec3 rd){ float y=max(rd.y,0.); vec2 p=vec2(rd.x,-rd.z)/(y+.16)*.55; float c=cl(p+vec2(t*.010,t*.004)),b=smoothstep(.36,.60,c); vec3 s=mix(vec3(.205,.232,.240),vec3(.60,.635,.635),b*(.55+.45*smoothstep(.75,.05,y))); float gap=exp(-pow((rd.x-.20)*1.25,2.))*exp(-y*3.4); s=mix(s,vec3(.77,.80,.795),gap*.62);
  vec3 n=mix(vec3(.040,.047,.055),vec3(.165,.185,.205),b*(.35+1.2*exp(-pow((rd.x-.16)*2.2,2.)-pow((y-.24)*3.4,2.)))); return mix(s,n,dark); }
// Ёлка в своей клетке: ярусы лап, каждый неровный.
float fir(vec2 p,float W,float s,float gap){ float c=floor(p.x/W),h=h1(vec2(c,s)),H=(2.4+4.6*h*h1(vec2(c,s+3.))+2.2*h)*gap,x=abs(p.x-(c+.5+(h1(vec2(c,s+8.))-.5)*.42)*W),y=clamp(p.y/H,0.,1.); float saw=fract(-p.y*(1.9+1.1*h)+h*7.+N(p*3.+s)*.55); float w=(1.-y)*W*.56*(.50+.58*saw)+.018; return smoothstep(.05,-.05,x-w+(N(p*vec2(7.,9.)+c)-.46)*.26*W*(1.-y*.6))*step(p.y,H)*step(.05,gap); }
vec3 far(vec3 a,vec3 rd){ vec3 m=mist(),col=sky(rd); float az=rd.x/max(.05,-rd.z);
  // Два хребта, под ними — озеро и пар над водой.
  for(int i=0;i<2;i++){ float fi=float(i),h=.150-.050*fi+.10*(N(vec2(az*3.4+fi*5.,2.+fi*3.))-.46)+.034*(N(vec2(az*15.+fi*9.,5.))-.46)-.035*abs(az-.15); float k=smoothstep(.004,-.004,rd.y-h); vec3 mt=mix(m*mix(.86,.60,fi),m*.98,smoothstep(.10,-.02,rd.y)+.55*smoothstep(.40,.62,N(vec2(az*3.-t*.02,rd.y*18.)))*(1.-.4*fi)); col=mix(col,mt,k*.94); }
  if(rd.y<0.){ vec3 w=sky(vec3(rd.x,-rd.y*1.6+.02,rd.z))*.74; w*=.90+.20*N(vec2(az*5.,-1./min(rd.y,-.004)*.22)+vec2(0.,t*.12)); col=mix(mix(m*.97,w,smoothstep(.0,-.085,rd.y)),m,.35*smoothstep(.45,.62,N(vec2(az*2.2+t*.015,rd.y*9.)))); }
  for(int i=2;i>=0;i--){ float fi=float(i),z=-11.-fi*5.5,d=(z-a.z)/rd.z; if(d<0.) continue; vec2 p=(a+rd*d).xy; float open=smoothstep(.9+fi*.7,4.6+fi*1.2,abs(p.x-1.15-fi*.25)),base=-1.7-fi*.9; float k=max(fir(p-vec2(0.,base),1.25+fi*.1,fi*3.+1.,.16+.98*open),fir(p-vec2(.6,base),1.7,fi*3.+20.,(.10+1.22*open)*step(.02,open))); k*=step(base,p.y); float low=smoothstep(3.2,-1.2,p.y); vec3 tr=mix(vec3(.030,.040,.035),vec3(.060,.078,.062),N(p*4.))*mix(1.,.20,dark); col=mix(col,mix(tr,m,clamp(.10+fi*.24+low*(.16+.16*fi),0.,.9)),k); }
  return col; }
vec3 hut(vec3 p,vec3 n){ float u=abs(n.x)>.5?-p.z:p.x,st=N(vec2(u*2.3,p.y*.6)+9.),dt=N(vec2(u,p.y)*1.3+4.); vec3 c=vec3(.285,.262,.205)*(.45+.75*st)*(.62+.7*dt); vec2 bu=vec2(u*3.4+.5*mod(floor(p.y*9.),2.),p.y*9.); vec2 bf=abs(fract(bu)-.5); c=mix(c,mix(vec3(.175,.070,.050),vec3(.115,.055,.045),h1(floor(bu)))*(.6+.7*dt)*(1.-.5*smoothstep(.40,.47,max(bf.x,bf.y))),smoothstep(.80,.78,p.y));
  if(abs(n.z)>.5){ vec2 d=abs(vec2(u-2.86,p.y-.98))-vec2(.36,.98); float door=smoothstep(.01,-.01,max(d.x,d.y)); c=mix(c,vec3(.36,.30,.135)*(.45+.75*N(vec2(u*3.,p.y*1.2)+2.)),door); c*=1.-.6*smoothstep(.035,.01,abs(max(d.x,d.y))); c=mix(c,vec3(.05),smoothstep(.02,.0,length(vec2(u-3.12,p.y-.98))-.03)); vec2 g=abs(vec2(u-2.86,p.y-2.14))-vec2(.085,.10); c=mix(c,vec3(.19,.25,.28),smoothstep(.01,.0,max(g.x,g.y))); }
  c*=mix(1.,.45,smoothstep(1.95,2.45,p.y)); if(p.y>2.42) c=vec3(.145,.160,.160)*(.5+.5*abs(sin(u*26.)))*(.6+.6*st); c=mix(c,vec3(dot(c,vec3(.3,.5,.2))),.45)*.62; return c*(.45+.55*smoothstep(0.,.7,p.y)); }
void main(){ ${RAY} vec3 m=mist(); float T=rd.y<-.001?-ro.y/rd.y:80.,zg=ro.z+rd.z*T,d; vec3 p=ro+rd*T,up=rd; bool deck=zg>-7.4&&T<60.; if(deck){ vec2 rip=vec2(N(p.xz*9.+t*.5)-.46,N(p.xz*9.-t*.5+5.)-.46)*.05+rings(p.xz)*.11*smoothstep(13.,3.,T); up=normalize(vec3(rd.x+rip.x,-rd.y+abs(rip.y)*.3,rd.z)); } vec3 col=far(deck?p:ro,up); vec3 amb=mix(vec3(1.18,1.22,1.22),vec3(.170,.192,.212),dark); vec3 L0=vec3(-1.05,3.0,-6.7);
  if(deck){ float cz=-4.7+.5*smoothstep(-.5,2.2,p.x)*(p.x+.5)*.9,walk=smoothstep(cz+.05,cz-.05,p.z),gr=.42+.70*N(p.xz*6.); vec3 al=mix(vec3(.105,.112,.113),vec3(.175,.178,.172),walk)*gr*(.72+.6*N(p.xz*.8+5.)); al*=1.-.5*smoothstep(.030,.0,abs(N(p.xz*1.1+20.)-.47))*(1.-walk); vec2 sl=abs(fract(p.xz*vec2(.8,.9))-.5); al*=1.-.5*walk*smoothstep(.475,.49,max(sl.x,sl.y)); al=mix(al,vec3(.34,.33,.28)*gr,smoothstep(.07,.04,abs(p.z-cz))*.55);
    float ln=abs(fract((p.x+.35)/2.55)-.5)*2.55; al+=smoothstep(.055,.035,abs(ln-1.275+.0))*step(p.z,.9)*step(cz+.35,p.z)*.21*gr*smoothstep(.34,.52,N(p.xz*3.+9.));
    float wet=wetAt(p.xz),fre=.10+.90*pow(1.-clamp(-rd.y,0.,1.),3.6); vec3 re=col*.92,lamp=vec3(1.,.84,.62)*dark*1.*exp(-length(p-vec3(L0.x,.4,L0.z))*.42)*.9;
    col=al*(amb+lamp+beam*(cone*1.6+wide*.3)*vec3(1.,.95,.86)*exp(-T*.05)); vec3 lr=normalize(L0-p); re+=vec3(1.,.84,.62)*dark*1.*pow(max(dot(up,lr),0.),90.)*.9; col=mix(col,re,(wet*.92+.10*(1.-walk))*fre);
    vec3 c=p-car; c.xz=R(-(CARYAW))*c.xz; vec2 cd=max(abs(c.xz)-vec2(.62,1.95),0.); col*=1.-.88*exp(-dot(cd,cd)*9.); vec2 sp=(p.xz-vec2(0.,-6.3))*vec2(2.6,3.); col*=1.-.45*exp(-dot(sp,sp)); col=mix(col,m,clamp(1.-exp(-T*.016)+low(p.xz)*.75*smoothstep(2.,9.,T),0.,1.)); }
  // Бетонный бортик и перила у обрыва.
  d=(-7.4-ro.z)/rd.z; p=ro+rd*d; if(p.y>-.01&&p.y<1.05){ vec3 w=vec3(.155,.160,.152)*(.45+.75*N(p.xy*vec2(1.2,2.6)))*(.5+.5*smoothstep(0.,.35,p.y)); float px=smoothstep(.030,.018,abs(fract(p.x/1.25)-.5)*1.25),r=max(smoothstep(.022,.012,abs(p.y-.92)),smoothstep(.018,.010,abs(p.y-.68))); float k=max(step(p.y,.44),max(px*step(p.y,.95),r)); w=mix(w*amb,vec3(.045,.05,.05)*amb,step(.44,p.y)); col=mix(col,mix(w,m,.14),k); }
  // Фонарь с круглым плафоном.
  d=(L0.z-ro.z)/rd.z; p=ro+rd*d; { float k=max(smoothstep(.045,.03,abs(p.x-L0.x))*step(p.y,L0.y)*step(0.,p.y),smoothstep(.15,.13,length(p.xy-L0.xy))); float gl=smoothstep(.15,.10,length(p.xy-L0.xy)); col=mix(col,mix(vec3(.05,.055,.055)*amb,m,.12),k); col=mix(col,mix(vec3(.30,.33,.33)*amb,vec3(1.,.90,.72),dark*1.),gl*mix(.6,1.,dark)); }
  // Будка справа: бок, фасад с дверью, козырёк.
  vec3 hp=vec3(0.),hn=vec3(0.); float hd=1e3; d=(2.12-ro.x)/rd.x; p=ro+rd*d; if(d>0.&&p.z<-2.6&&p.z>-6.4&&p.y<2.72&&p.y>0.){ hd=d; hp=p; hn=vec3(-1.,0.,0.); } d=(-2.6-ro.z)/rd.z; p=ro+rd*d; if(d>0.&&d<hd&&p.x>2.12&&p.y<2.72&&p.y>0.){ hd=d; hp=p; hn=vec3(0.,0.,1.); } if(hd<100.){ vec3 c=hut(hp,hn)*(amb*mix(.62,.92,abs(hn.z))+beam*(cone*1.7+wide*.3)); col=mix(c,m,.10+.55*low(hp.xz)*smoothstep(1.1,.0,hp.y)); }
  // Столб с трансформаторами, от него провода через всё небо.
  d=(-3.2-ro.z)/rd.z; p=ro+rd*d; { float x=p.x-1.66+.012*p.y,k=smoothstep(.085,.065,abs(x))*step(0.,p.y); for(int i=0;i<2;i++){ vec2 b=abs(vec2(x+mix(.17,-.20,float(i)),p.y-4.55+float(i)*.55))-vec2(.085,.19); k=max(k,smoothstep(.02,.0,max(b.x,b.y))); } k=max(k,smoothstep(.05,.03,abs(p.y-5.25))*step(abs(x),.62)); float dx=1.66-p.x; if(dx>0.) for(int i=0;i<3;i++){ float fi=float(i),y=5.28-fi*.52-dx*(.155+.012*fi)+dx*dx*(.0095+.002*fi); k=max(k,smoothstep(.030,.008,abs(p.y-y))*.92); } vec3 pole=vec3(.040,.038,.034)*(.5+.9*N(p.xy*vec2(9.,1.4))); col=mix(col,pole*amb+beam*cone*.10,k); }
  col*=vec3(.95,1.,.99)*(1.-.22*dot(ndc*.7,ndc*.7)); o=vec4(col,1.); }`.replace('CARYAW', CAR_YAW);


/** Туман, фонарь, мокрый асфальт. Больше здесь ничего нет — в этом и дело. */
const VOID = `out vec4 o; ${COMMON}
float post(vec2 p){ p.x=-p.x; float d=abs(p.x)-.032-.02*smoothstep(.5,.0,p.y); d=max(d,p.y-3.62); vec2 a=p-vec2(.42,3.50); d=min(d,max(abs(length(a*vec2(1.,1.4))-.42)-.020,-a.y)); return min(d,max(abs(p.x-.84)-.17,abs(p.y-3.45)-.045)); }
void main(){ ${RAY} float T=rd.y<-.001?-ro.y/rd.y:90.,d; vec3 p=ro+rd*T,up=rd; bool deck=T<60.; if(deck){ vec2 rip=vec2(N(p.xz*7.+t*.4)-.46,N(p.xz*7.-t*.4+5.)-.46)*.07+rings(p.xz)*.12*smoothstep(12.,3.,T); up=normalize(vec3(rd.x+rip.x,-rd.y+abs(rip.y)*.4,rd.z)); }
  vec3 col=air(up,deck?vec2(q.x,-q.y-.1):q);
  // Дальше по дороге горят ещё два — иначе не понять, что это дорога.
  for(int i=1;i<3;i++){ float fi=float(i); float a=length(cross(up,normalize(Lp+vec3(fi*.9,.1*fi,-8.5*fi)-ro))); col+=Lc*(exp(-a*55.)*.30+exp(-a*13.)*.055)/fi*mix(.25,1.,dark); }
  if(deck){ float wet=wetAt(p.xz),gr=.45+.62*N(p.xz*6.),crack=smoothstep(.030,.0,abs(N(p.xz*.9+20.)-.47))*smoothstep(9.,2.,T); vec3 al=vec3(.115,.118,.118)*gr*(1.-.6*crack); al+=smoothstep(.07,.05,abs(p.x+.95))*step(.45,fract(p.z*.28))*.13*gr*smoothstep(.30,.52,N(p.xz*3.+9.));
    vec3 l=Lp-p; float d2=dot(l,l),sh=shade(p); l/=sqrt(d2); vec3 g=al*(fog*1.25+Lc*l.y*16./(d2+4.)*sh*mix(.5,1.,dark)+beam*(cone*1.1+wide*.18)*vec3(1.,.96,.88)*exp(-T*.06));
    float fre=.10+.90*pow(1.-clamp(-rd.y,0.,1.),3.4); vec3 m=normalize(up+.02); col+=Lc*pow(max(dot(up,l),0.),130.)*1.5*(.4+.6*sh); g=mix(g,col,wet*fre*.95+.05); col=mix(air(rd,q),g,exp(-T*mix(.105,.085,dark))); }
  d=(Lp.z-ro.z)/rd.z; p=ro+rd*d; if(d<T){ float hz=exp(-d*mix(.14,.10,dark)); col=mix(col,mix(air(rd,q),fog*.15,hz),smoothstep(.012,-.012,post(p.xy-vec2(Lp.x+.84,0.)))); vec2 h=p.xy-vec2(Lp.x,Lp.y+.05); col+=Lc*smoothstep(.17,.13,abs(h.x))*smoothstep(.035,.015,abs(h.y))*1.1*mix(.5,1.,dark);
    // Конус под плафоном.
    float a=Lp.y-p.y,w=.16+a*.52; col+=Lc*smoothstep(w,w*.25,abs(h.x))*exp(-a*.62)*step(0.,a)*.30*(.55+.9*N(p.xy*vec2(1.4,.8)+vec2(t*.1,t*.05)))*mix(.35,1.,dark); }
  o=vec4(col*(1.-.20*dot(ndc*.7,ndc*.7)),1.); }`;

/**
 * Дыра, в которую светит: окно, дверной проём или вентилятор. `h` — точка на
 * дальней стене, `w` — насколько размыто. Одна на стену, блики и лучи.
 */
const HOLE = `float hole(vec2 h,float w){ h.y-=win.x; if(zone>3.5){ float r=length(h),a=atan(h.y,h.x)+t*.42,bl=abs(fract(a*.7957747+.9*r)-.5)*2.,s=w*1.6+.03/max(r,.1); return smoothstep(w,-w,r-win.y)*smoothstep(-w,w,r-.17)*mix(smoothstep(.34-s,.34+s,bl),.62,clamp(w*2.2,0.,1.)); }
  float d=max(abs(h.x)-win.y,abs(h.y)-win.z),k=smoothstep(w,-w,d); if(zone<2.5&&door<.5) k*=1.-smoothstep(.05+w,.02,min(abs(h.x),abs(h.y-.16)))*(1.-clamp(w*3.,0.,.8)); return k; }
`;

/** Помещения: коробка, в которую идёт луч, и три отделки — квартира, больница, ржавчина. */
const ROOM = `out vec4 o; ${COMMON}${HOLE}
vec2 bump(vec2 u,float s,float k){ float a=N(u*s); return vec2(N(u*s+vec2(.22,0.))-a,N(u*s+vec2(0.,.22))-a)*k; }
// Стена: цвет, наклон мелочи и насколько блестит.
vec3 wall(vec2 u,float s,out vec2 b,out float gl){ float fine=N(u*9.+s),big=N(u*1.1+s*9.),run=N(vec2(u.x*3.1,u.y*.42)+s*5.); vec3 c; b=bump(u,5.,.55)+bump(u,17.,.30);
  if(zone<2.5){ float st=smoothstep(.40,.60,abs(fract(u.x*2.6)-.5)*2.); vec2 m=(fract(vec2(u.x*2.6,u.y*2.1+.5*step(.5,fract(u.x*1.3))))-.5)*vec2(1.,1.25); float mo=smoothstep(.20,.16,length(m))-.7*smoothstep(.13,.09,length(m-vec2(0.,.05))); c=mix(vec3(.195,.190,.140),vec3(.150,.150,.112),st)+mo*.045; float pe=smoothstep(.555,.570,N(u*vec2(.95,.8)+s*3.)+.10*(fine-.46)),ed=smoothstep(.525,.56,N(u*vec2(.95,.8)+s*3.)+.10*(fine-.46))-pe; c=mix(c,vec3(.205,.185,.155)*(.7+.6*fine),pe); c*=1.-.6*ed; b*=mix(.5,1.,pe); c=mix(c,vec3(.060,.045,.030),smoothstep(.45,.66,run)*smoothstep(.6,2.5,u.y)*.85); gl=.10;
    float w=smoothstep(.82,.80,u.y); vec3 wd=vec3(.090,.055,.034)*(.45+1.1*N(vec2(u.x*14.,u.y*1.6)))*(1.-.6*smoothstep(.03,.0,abs(fract(u.x*2.4)-.5))); c=mix(c,wd,w); gl=mix(gl,.45,w); c*=1.-.6*smoothstep(.03,.0,abs(u.y-.81)); }
  else if(zone<3.5){ vec2 g=u/.19,id=floor(g),f=fract(g)-.5; float k=h1(id+s*7.),gr=smoothstep(.455,.485,max(abs(f.x),abs(f.y))),gone=step(.965,k); vec3 ti=vec3(.190,.196,.150)*(.84+.22*k)*(.45+.95*big)*(.7+.6*fine); ti=mix(ti,vec3(.050,.040,.030),max(gr,gone)); vec2 tl=(vec2(h1(id+2.),h1(id+9.))-.5)*.055+f*gr*1.1; float up=smoothstep(1.50,1.53,u.y); vec3 pl=vec3(.150,.152,.112)*(.55+.8*big); float pe=smoothstep(.47,.50,N(u*1.6+s*9.)+.12*(fine-.46)); pl=mix(pl,vec3(.120,.050,.030)*(.5+fine),pe); c=mix(ti,pl,up); b=mix(tl+b*.25,b,up); gl=mix(.95*(1.-gr)*(1.-gone),.12,up); c*=1.-.7*smoothstep(.05,.02,abs(u.y-1.52));
    float ru=smoothstep(.43,.62,run+.16*(big-.46)); c=mix(c,vec3(.125,.046,.024)*(.45+fine),ru*.88); gl*=1.-.55*ru; c=mix(c,vec3(.040,.010,.008),smoothstep(.56,.66,N(vec2(u.x*1.3,u.y*.8)+s*3.+40.))*.8*smoothstep(6.,8.,lv)); }
  else { vec2 g=u/vec2(1.25,1.12),f=abs(fract(g)-.5); float seam=smoothstep(.478,.492,max(f.x,f.y)),rv=smoothstep(.030,.018,length((fract(vec2(u.x,u.y)*vec2(7.2,7.2))-.5)/7.2*1.6))*step(.435,max(f.x,f.y))*(1.-seam); float ve=1.-abs(2.*N(u*vec2(1.5,1.1)+s*4.)-.95),v2=1.-abs(2.*N(u*3.7+s)-.95); float meat=smoothstep(.86,.97,ve)*.9+smoothstep(.90,.98,v2)*.4; c=mix(vec3(.120,.046,.026),vec3(.055,.030,.024),big)*(.40+1.3*fine); c=mix(c,vec3(.020,.012,.010),smoothstep(.46,.66,run)*.8); c*=1.-.8*seam; c+=rv*.03; c=mix(c,vec3(.150,.022,.018)*(.5+fine),meat*.75); b+=bump(u,1.5,1.4)+bump(u,3.7,.8); gl=.16+.75*meat; }
  return c; }
void main(){ ${RAY} float tx=((rd.x<0.?-box.x:box.x)-ro.x)/rd.x,ty=((rd.y<0.?0.:box.y)-ro.y)/rd.y,tz=(box.z-ro.z)/rd.z,T=min(min(tx,ty),tz); vec3 p=ro+rd*T,N0,al=vec3(0.); vec2 b=vec2(0.); float gl=0.,em=0.,rough=.05,ao=1.;
  if(T==tz){ al=wall(p.xy,9.,b,gl); N0=normalize(vec3(-b,1.)); em=hole(p.xy,.012); vec2 h=p.xy-vec2(0.,win.x); float fr=zone>3.5?length(h)-win.y:max(abs(h.x)-win.y,abs(h.y)-win.z); al=mix(al,vec3(.045,.036,.028),smoothstep(.13,.11,fr)); }
  else if(T==tx){ float s=rd.x<0.?-1.:1.; vec2 u=vec2(-p.z,p.y); al=wall(u,s,b,gl); float du=abs(mod(u.x+(s>0.?.9:2.3),3.3)-1.65),dd=max(du-.46,u.y-2.06),dr=smoothstep(.01,-.01,dd)*step(zone,3.5); vec3 dc=(zone<2.5?vec3(.085,.052,.034):vec3(.082,.088,.074))*(.45+.9*N(vec2(u.x*5.,u.y*1.1)+s)); dc*=1.-.5*smoothstep(.02,.0,abs(max(abs(du)-.30,abs(u.y-1.45)-.36))); al=mix(al,dc,dr); b=mix(b,b*.3,dr); gl=mix(gl,.28,dr); float fr=smoothstep(.085,.075,abs(dd-.04)*1.9)*step(zone,3.5); al=mix(al,vec3(.060,.048,.036),fr*(1.-dr)); b.x+=fr*(1.-dr)*.5; ao*=1.-.6*smoothstep(.05,.0,abs(dd+.02))*step(zone,3.5);
    N0=normalize(vec3(-s,-b.y,b.x)); ao*=.45+.55*smoothstep(0.,.35,min(p.y,box.y-p.y)); }
  else if(rd.y<0.){ float fine=N(p.xz*9.),big=N(p.xz*1.3),fade=smoothstep(11.,3.,T); if(zone<2.5){ float id=floor(p.x/.135),f=fract(p.x/.135); al=vec3(.125,.082,.052)*(.55+.7*h1(vec2(id,floor(p.z*.55+h1(vec2(id,2.))*3.))))*(.45+1.1*N(vec2(p.x*13.,p.z*1.1+id*3.)))*(1.-.75*smoothstep(.44,.49,abs(f-.5))*fade); b=bump(p.xz,7.,.20); gl=.55*(.4+big); rough=.11; }
    else if(zone<3.5){ vec2 g=p.xz/.42,id=floor(g),f=abs(fract(g)-.5); al=mix(vec3(.120,.118,.092),vec3(.062,.064,.054),mod(id.x+id.y,2.))*(.45+1.1*big)*(.6+.8*fine); al*=1.-.6*smoothstep(.465,.49,max(f.x,f.y))*fade; al=mix(al,vec3(.070,.026,.015),smoothstep(.44,.60,N(p.xz*.8+14.))*.8); gl=wetAt(p.xz); b=bump(p.xz,5.,.10*(1.-gl)+.03); rough=.03; }
    else { vec2 g=abs(fract(p.xz*vec2(4.6,13.))-.5); float ho=smoothstep(.06,.14,min(g.x,g.y*.6)); al=mix(vec3(.120,.050,.030)*(.4+1.2*fine),vec3(.006,.003,.002),mix(.55,ho,fade)); gl=wetAt(p.xz)*(1.-.75*ho*fade); b=bump(p.xz,5.,.22); rough=.07; }
    N0=normalize(vec3(-b.x,1.,-b.y)); ao*=.45+.55*smoothstep(0.,.45,box.x-abs(p.x)); }
  else { float pn=zone>2.5&&zone<3.5?smoothstep(.47,.49,max(abs(fract(p.x/.6)-.5),abs(fract(p.z/.6)-.5))):0.; al=vec3(.070,.064,.052)*(.4+1.1*N(p.xz*1.6))*(1.-.7*pn); N0=vec3(0.,-1.,0.); gl=.05; ao*=.5+.5*smoothstep(0.,.5,box.x-abs(p.x)); if(zone>2.5&&zone<3.5){ float l=max(abs(p.x)-.62,abs(p.z+2.4)-.075); em=smoothstep(.01,-.01,l)*0.; al=mix(al,vec3(.9,.95,.85)*(.10+tube*9.),smoothstep(.01,-.01,l)); } else if(zone>3.5) al=mix(al,vec3(.100,.036,.020),.7); }
  vec3 l=Lp-p; float d2=dot(l,l),sh=shade(p); l/=sqrt(d2); vec3 c=al*ao*(fog*1.1+Lc*max(dot(N0,l),0.)*win.y*win.y*9./(d2+1.2)*sh*2.4);
  if(tube>.001){ vec3 k=vec3(0.,box.y-.04,-2.4)-p; float e=dot(k,k); c+=al*ao*vec3(.80,.92,.74)*tube*max(dot(N0,k/sqrt(e)),0.)*3.4/(e+.5); }
  c+=al*ao*beam*(cone*1.25+wide*.20)*vec3(1.,.96,.88)*(.3+.7*max(dot(N0,-rd),0.))*2.2*exp(-T*.10);
  vec3 rf=reflect(rd,N0); float fr=.05+.95*pow(1.-clamp(dot(N0,-rd),0.,1.),4.); if(rf.z<-.02){ float s=(box.z-p.z)/rf.z; vec3 h=p+rf*s; c+=Lc*hole(h.xy,.05+(abs(N0.y)>.5?rough:.11)*s*1.7+.10*(1.-gl))*fr*gl*(.25+.75*sh)*1.15; }
  c+=beam*cone*gl*pow(max(dot(rf,-rd),0.),14.)*.20;
  // Пыль в воздухе светится у проёма.
  vec2 lq=(Lp-ro).xy/(ro.z-Lp.z)*F; float a=length((q-lq-vec2(0.,.02*F))*vec2(.85,1.)); c=mix(c,fog+Lc*(.05+.30*exp(-a*2.4)),1.-exp(-T*.060)); c=mix(c,Lc*(1.05+.35*N(p.xy*1.3+t*.1)),em);
  o=vec4(c*(1.-.30*dot(ndc*.7,ndc*.7)),1.); }`;

/** Машина: краска тёмная и мокрая, видно на ней только небо и лес. */
const CAR_VS = `${PLACES} out vec3 P,W,NN; out vec2 S; out float D; uniform vec3 car; uniform float flip; ${COMMON}
void main(){ vec3 v=p,m=nn; v.xz=R(CARYAW)*v.xz; m.xz=R(CARYAW)*m.xz; P=p; NN=m; S=sh; W=v+car; vec3 g=W; g.y*=flip; vec3 c=g-ro; D=-c.z; gl_Position=vec4(c.x*F/aspect+shift.x*D,(c.y+.02*D)*F+shift.y*D,(30.1/29.9)*D-.2*30./29.9,D); }`.replaceAll('CARYAW', CAR_YAW);
/** Отражение в луже: где на полу вода и насколько косо на неё смотрят. */
const MIRROR = `float mirror(vec3 rd,float y){ if(y<.0) return 0.; float T=-ro.y/rd.y; vec2 p=(ro+rd*T).xz; return wetAt(p)*(.10+.90*pow(1.-clamp(-rd.y,0.,1.),3.))*(1.-exp(-3.*max(0.,1.2-y*.35))); }`;
const CAR_FS = `in vec3 P,W,NN; in vec2 S; in float D; out vec4 o; uniform float flip; ${COMMON}${MIRROR}
vec3 sky(vec3 r){ float y=max(r.y,0.); vec2 p=vec2(r.x,-r.z)/(y+.16)*.55; float b=smoothstep(.36,.60,N(p*1.1)*.52+N(p*2.3+7.)*.30+N(p*5.3+3.)*.18); vec3 s=mix(mix(vec3(.190,.215,.222),vec3(.66,.70,.70),b*(.5+.5*smoothstep(.75,.05,y))),mix(vec3(.036,.043,.050),vec3(.185,.208,.230),b),dark); float az=atan(r.x,-r.z); return mix(s,vec3(.024,.032,.029)*mix(1.,.25,dark),smoothstep(.05,-.03,r.y-.10-.16*N(vec2(az*5.,1.))-.10*abs(fract(az*5.)-.5))); }
void main(){ ${RAY} vec3 n=normalize(NN),V=normalize(ro-W); float fine=N(P.xz*9.+P.y*7.),big=N(P.zy*2.2+P.x),me=smoothstep(.66,.84,S.y);
  // Стекло — формулой, а не сеткой: край ровный.
  float up=P.y-.84,hi=smoothstep(.86,.90,P.y); float side=step(-.045,abs(P.x)*.96+up*.27-.725),e1=max(max(.895-P.y,P.y-1.245),max(-.64+up*1.15-P.z,P.z-.84+up*1.02)); e1=max(e1,.028-abs(P.z-.16)); float e2=max(max(.905-P.y,P.y-1.25),abs(P.x)-.63+up*.27); float aa=.006,gl=smoothstep(aa,-aa,side>.5?e1:e2)*(1.-me)*step(P.y,1.27);
  // Капли: мелкий бисер, у каждой свой блик.
  vec2 dq=(abs(n.y)>.5?P.xz:vec2(P.z,P.y))*34.; vec2 di=floor(dq),df=fract(dq)-.5-(vec2(h1(di),h1(di+4.))-.5)*.5; float dr=h1(di+9.),dl=length(df),bead=smoothstep(.30*dr,.0,dl)*step(.45,dr)*(1.-me)*smoothstep(9.,4.,D); vec3 nb=normalize(n+vec3(df.x,0.,df.y)*bead*1.6+.05*vec3(fine-.46,0.,big-.46));
  float nv=max(dot(nb,V),0.),fr=.045+.955*pow(1.-nv,4.2); vec3 rf=reflect(-V,nb); vec3 amb=mix(vec3(.95,1.0,1.0),vec3(.085,.097,.108),dark)*(.25+.75*clamp(.5+.6*n.y,0.,1.));
  vec3 paint=vec3(.020,.040,.037)*(.75+.5*big); float ru=smoothstep(.57,.66,N(P.zy*3.+7.)+.16*smoothstep(.55,.3,P.y)); paint=mix(paint,vec3(.062,.034,.022)*(.5+fine),ru*.8); float sp=mix(1.,.15,ru);
  float seam=smoothstep(.011,.005,min(abs(P.z+.58),abs(P.z-.52)))*step(.80,abs(P.x))*step(P.y,.84)*step(.36,P.y)+smoothstep(.010,.005,abs(P.z+1.02-.02*P.x*P.x))*step(.80,P.y)*step(abs(P.x),.80)+smoothstep(.010,.005,abs(P.z-1.28))*step(.79,P.y)*step(P.y,.85)*step(abs(P.x),.80); paint*=1.-.8*clamp(seam,0.,1.); sp*=1.-.9*clamp(seam,0.,1.);
  vec3 al=mix(paint,vec3(.008,.010,.011),gl); float tyre=step(P.y,.68)*step(.6,abs(P.x))*step(abs(abs(P.z)-1.36),.36); al=mix(al,mix(vec3(.075,.078,.080),vec3(.010),tyre),me); sp=mix(sp,mix(.85,.03,tyre),me); fr=mix(fr,.30+.7*fr,me*(1.-tyre));
  if(P.z>2.14&&me<.5){ vec2 a=abs(vec2(abs(P.x)-.60,P.y-.66))-vec2(.19,.055); float k=smoothstep(.006,-.002,max(a.x,a.y)); al=mix(al,vec3(.120,.008,.006)*(.6+.5*step(.5,fract(P.x*22.))),k); a=abs(vec2(P.x,P.y-.62))-vec2(.16,.055); al=mix(al,vec3(.115,.115,.100),smoothstep(.006,-.002,max(a.x,a.y))); }
  vec3 c=al*amb*S.x+sky(rf)*fr*sp*mix(.95,.75,gl)*(.35+.65*S.x); c*=.35+.65*smoothstep(.02,.45,P.y);
  vec3 L=normalize(vec3(-1.05,3.,-6.7)-W); c+=dark*vec3(1.,.84,.62)*(pow(max(dot(rf,L),0.),160.)*1.3+pow(max(dot(rf,L),0.),18.)*.06)*sp; c+=beam*(cone*1.1+wide*.16)*(al*1.6+pow(max(dot(nb,normalize(V+vec3((torch.x-shift.x)*.5,.25,0.))),0.),50.)*sp*.14);
  float hz=clamp(1.-exp(-D*.016)+low(W.xz)*smoothstep(.55,.0,W.y)*.50,0.,1.); c=mix(c,fog,hz); o=vec4(c,1.); if(flip<0.) o.a=mirror(rd,W.y)*.9; }`;

const BODY_VS = `${PLACES} out vec3 P,W,NN; out vec2 S; out float D; uniform float kind,ph,face,beat,mir,flip; uniform vec3 at; ${COMMON}
// Судорога: долго ничего, потом рывок. Так не двигается ничто живое.
float jerk(float s){ float T=t+ph*3.7,i=floor(T*1.3+s); return step(.66,h1(vec2(i,s+ph)))*sin(T*46.+s*9.)*exp(-fract(T*1.3+s)*4.); }
// Поза медсестры: меняется только в темноте, пока свет моргнул.
float po(float s){ return h1(vec2(beat*1.7+ph*3.1,s))*2.-1.; }
void main(){ float live=step(kind,7.5),j=jerk(1.)*min(kind,1.)*live,j2=jerk(4.7)*min(kind,1.)*live; vec3 v=p,m=nn; float top=smoothstep(.7,1.9,v.y),T=t+ph*5.;
  float neck=1.58,wd=.10,sway=.07,turnH=.16; if(kind>1.5&&kind<2.5){ neck=1.16; wd=.14; sway=.10; turnH=.24; }
  float on=smoothstep(neck-wd,neck+wd,v.y); if(kind>3.5&&kind<4.5||kind>5.5) on=0.; if(kind>6.5){ on=live; sway=.028; turnH=.16; }
  float a=sin(T*.53)*sway+j*(kind>5.5?.03:.34),c=sin(T*.37+1.)*turnH+j2*.30*(kind>5.5?.1:1.); if(kind>4.5&&kind<5.5){ a=po(1.)*.26+j*.22; c=po(4.)*.65+j2*.3; }
  vec3 b=vec3(0.,neck,0.); a*=on; c*=on; v-=b; v.xy=R(a)*v.xy; m.xy=R(a)*m.xy; v.xz=R(c)*v.xz; m.xz=R(c)*m.xz; v+=b;
  if(kind>2.5&&kind<3.5){ float arm=smoothstep(.20,.42,abs(p.x))*(1.55-p.y); v.z+=arm*(sin(T*.8+sign(p.x)*1.4)*.13+j*.05); v.x+=arm*sin(T*.6+sign(p.x))*.05; }
  if(kind>4.5&&kind<5.5){ float arm=smoothstep(.20,.32,abs(p.x))*(1.45-p.y)*step(.35,p.y); v.z+=arm*po(7.+sign(p.x))*.20; float w=po(2.)*.10*smoothstep(.3,1.3,p.y)+j*.03; v.xy=R(w*.7)*v.xy; m.xy=R(w*.7)*m.xy; v.z+=po(3.)*.06*top; v.x*=mir; m.x*=mir; }
  if(kind>5.5&&kind<6.5&&ph>.5){ float arm=smoothstep(.35,1.1,p.z)*step(.15,p.x); v.y+=arm*(sin(t*.9)*.055+j*.03); v.x+=arm*sin(t*.57)*.030; v.z+=arm*(sin(t*.43)*.05+j2*.06); float cl=smoothstep(.05,.17,length(p.xy-vec2(.9,1.195)))*step(.93,p.z)*(.5+.5*sin(t*1.3)); v.xy-=(p.xy-vec2(.9,1.195))*cl*.28; v.z+=cl*.05; }
  float body=face+(zone<.5?3.14159*(1.-smoothstep(.45,1.,pick)):0.); if(kind>3.5&&kind<4.5){ v.y-=abs(j)*.05*smoothstep(.2,.8,p.y); body+=sin(t*.35)*.22+j2*.05; v.x+=sin(t*2.3+p.z*4.)*.018*smoothstep(.1,.7,p.y); } else if(kind<4.5||kind>5.5) body+=sin(T*.28)*(kind>5.5?(ph>.5?.0:.07):.13)*min(kind,1.)*live; else body+=po(5.)*.35;
  v.xz=R(body)*v.xz; m.xz=R(body)*m.xz; v.x+=(sin(T*.55)*(kind>4.5&&kind<5.5?.0:.03)+j*.02)*top*live; v.y+=sin(T*1.5)*.006*top*live;
  P=p; NN=m; S=sh; W=v+at; vec3 g=W; g.y*=flip; if(flip<0.) g.x+=sin(W.y*17.+t*2.1)*.012+sin(W.y*41.-t*3.)*.006; vec3 e=g-ro; D=-e.z; gl_Position=vec4(e.x*F/aspect+shift.x*D,(e.y+.02*D)*F+shift.y*D,(30.1/29.9)*D-.2*30./29.9,D); }`;
const BODY_FS = `in vec3 P,W,NN; in vec2 S; in float D; out vec4 o; uniform float kind,flip; ${COMMON}${MIRROR}${IRON}
void main(){ ${RAY} float tex=N(P.xy*4.+P.z*3.),fine=N(P.xy*17.+P.z*9.),veins=N(P.yx*vec2(9.,26.)+P.z*7.),fe=smoothstep(.66,.84,S.y),cl=smoothstep(.16,.34,S.y)*(1.-fe),ao=S.x*S.x;
  vec3 V=normalize(vec3(ro.x,ro.y*flip,ro.z)-W),N1=normalize(NN); if(dot(N1,V)<0.&&kind>6.5) N1=-N1; N1=normalize(N1+(kind>6.5?.20:.45)*vec3(fine-.46,N(P.xy*17.+5.)-.46,N(P.zy*17.+9.)-.46)+(kind>6.5?.10:.40)*vec3(tex-.46,0.,N(P.xy*4.+8.)-.46));
  float meat=smoothstep(7.6,9.4,lv); vec3 skin=mix(vec3(.40,.37,.34),vec3(.27,.185,.16),smoothstep(.34,.60,tex)); skin*=.62+.85*fine; skin=mix(skin,vec3(.16,.105,.11),smoothstep(.52,.62,veins)*.5); skin=mix(skin,vec3(.110,.026,.020),smoothstep(.45,.64,N(P.xy*2.2+11.)+.16*(fine-.46))*meat*.9); skin=mix(vec3(dot(skin,vec3(.3,.55,.15)))*vec3(.92,.97,.97),skin,.35+.65*meat); skin*=kind>5.5?.50:kind>3.5&&kind<4.5?.55:kind>2.5&&kind<3.5?.34:kind>1.5&&kind<2.5?.60:.85; float wetS=.45;
  if(kind>1.5&&kind<5.5&&(kind<3.5||kind>4.5)){ float spot=N(P.xy*vec2(3.7,2.6)+kind*7.),run=N(P.xy*vec2(9.,1.3)+kind*3.); vec3 f=kind<2.5?vec3(.34,.32,.28):kind<3.5?vec3(.150,.115,.075):vec3(.37,.355,.30); f*=(.55+.55*tex)*(.72+.5*fine); f=mix(f,kind<3.5&&kind>2.5?vec3(.045,.032,.022):vec3(.165,.098,.042)*(.5+.9*fine),smoothstep(.40,.60,spot+.10*smoothstep(1.,.55,P.y))*.86); f=mix(f,vec3(.115,.018,.014)*(.5+.9*fine),smoothstep(.56,.70,run+.14*(spot-.46))*smoothstep(6.5,8.5,lv)*.9); if(kind>4.5){ // Халат: планка с пуговицами, карман, швы, край подола темнее.
      float fr=step(0.,P.z),b2=smoothstep(.0035,.0015,abs(P.x-.045))*step(P.y,1.5); float bt=smoothstep(.011,.007,length(vec2(P.x-.022,fract(P.y*9.5)/9.5-.053)))*step(.62,P.y)*step(P.y,1.5); vec2 pk=abs(vec2(abs(P.x-.03)-.115,P.y-.915))-vec2(.048,.050); float fl=smoothstep(.0045,.0015,abs(P.y-.935))*step(pk.x,0.); float pe=smoothstep(.004,.001,abs(max(pk.x,pk.y))); f*=1.-.6*fr*max(max(b2,pe),fl); f=mix(f,vec3(.50,.48,.40)*(.6+.5*fine),bt*fr*.8); f*=.45+.55*smoothstep(.545,.66,P.y); }
    skin=mix(skin,f,cl);
    if(kind>4.5){ float hd=step(1.63,P.y)*(1.-cl); vec3 bd=vec3(.36,.34,.30)*(.5+.6*tex)*(.7+.5*fine); float hole=exp(-dot((P.xy-vec2(.0,1.74))*vec2(13.,10.),(P.xy-vec2(.0,1.74))*vec2(13.,10.)))*step(0.,P.z)*.7; skin=mix(skin,mix(bd,vec3(.050,.010,.009),clamp(hole*1.6,0.,1.)),hd); } }
  if(kind>4.5&&kind<5.5){ // Ноги: грязь к щиколоткам, побитые колени; туфли — белая кожа, давно не белая.
    float lg=step(P.y,.60)*(1.-cl)*(1.-fe); skin=mix(skin,skin*vec3(.50,.40,.34),lg*smoothstep(.40,.60,N(P.xy*vec2(11.,2.2)+9.)+.22*smoothstep(.45,.1,P.y))); skin=mix(skin,skin*vec3(.72,.34,.30),lg*exp(-pow((P.y-.49)*15.,2.))*.7);
    float so=max(step(P.y,.064+.030*step(P.z,.02)),step(abs(P.y-.098),.011))*lg; vec3 sh2=vec3(.40,.385,.34)*(.55+.9*fine); sh2=mix(sh2,vec3(.085,.060,.040),smoothstep(.42,.62,N(P.xz*13.+P.y*9.))); sh2*=.35+.65*smoothstep(.008,.022,P.y); skin=mix(skin,sh2,so); wetS=mix(wetS,1.3,so); }
  if(kind>5.5){ vec3 cloth=vec3(.120,.070,.046)*(.45+.8*tex)*(.6+.8*fine); cloth=mix(cloth,vec3(.120,.016,.012)*(.5+.9*fine),smoothstep(.46,.64,N(P.xy*vec2(3.1,1.1)+2.))*.9); skin=mix(skin,cloth,cl); wetS=mix(wetS,1.,cl); }
  vec4 ir=iron(P); vec3 al=mix(skin,ir.rgb,fe); float gloss=mix(wetS,ir.a*1.5,fe);
  // Свет сзади: на фигуре от него остаётся кромка.
  vec3 L=Lp-W; float ld=length(L); L/=ld; float nv=clamp(dot(N1,V),0.,1.),rim=pow(1.-nv,2.6)*smoothstep(-.45,.45,dot(N1,L)),att=zone<1.5?10./(ld*ld+6.):win.y*win.y*16./(ld*ld+5.); vec3 rf=reflect(-V,N1);
  vec3 c=al*ao*(fog*mix(1.3,.9,dark)*(.5+.5*N1.y)+Lc*max(dot(N1,L)*.95+.05,0.)*att*.55)+Lc*rim*att*mix(.35,.60,gloss)*ao+Lc*pow(max(dot(rf,L),0.),12.)*att*gloss*.5*ao;
  // Отсвет от стен перед ним: без него перёд — дыра, а не железо.
  if(zone>1.5) c+=ao*Lc*(al*max(dot(N1,vec3(.35,.25,.90)),0.)*.10+pow(max(dot(rf,vec3(-.42,.30,.86)),0.),9.)*gloss*.045)*(kind>6.5?3.2:kind>4.5&&kind<5.5?2.3:1.);
  if(tube>.001){ vec3 k=vec3(0.,box.y-.04,-2.4)-W; float e=dot(k,k); k/=sqrt(e); c+=ao*vec3(.80,.92,.74)*tube*(al*max(dot(N1,k),0.)+pow(max(dot(N1,normalize(k+V)),0.),30.)*gloss*.2)*3.4/(e+.5); }
  vec3 K=normalize(vec3((torch.x-shift.x)*1.2+.35,.45,1.3)); float dl=clamp(dot(N1,K)*.9+.1,0.,1.); c+=beam*(cone*.80+wide*.11)*(al*dl*(kind>4.5&&kind<6.5?.75:1.5)+pow(max(dot(N1,normalize(K+V)),0.),34.)*gloss*.20)*ao*vec3(1.,.96,.88);
  if(zone<.5){ float up=smoothstep(.2,1.,N1.y); c=mix(vec3(.030,.037,.039),vec3(.012,.014,.016),dark)+fog*(rim*0.+up*.16+pow(1.-nv,3.)*.10); vec3 lk=normalize(vec3(-1.05,3.,-6.7)-W); c+=dark*vec3(1.,.84,.62)*pow(1.-nv,3.2)*smoothstep(-.1,.8,dot(N1,lk))*.50; c=mix(c,fog,clamp(.11+low(W.xz)*smoothstep(1.,.0,W.y)*.6,0.,1.)); }
  else if(zone<1.5) c=mix(air(rd,q),c,exp(-D*mix(.155,.105,dark))*(1.-.45*low(W.xz)*smoothstep(.9,.0,W.y)));
  else c=mix(c,fog+Lc*.06,1.-exp(-D*.055));
  o=vec4(c,1.); if(flip<0.){ o.rgb*=.62; o.a=mirror(rd,W.y); } }`;
/** Тот же силуэт чёрным: им режутся лучи. */
const DARK_FS = 'in vec3 P,W,NN; in vec2 S; in float D; out vec4 o; void main(){ o=vec4(0.,0.,0.,1.); }';
const LIGHT = `out vec4 o; ${COMMON}${HOLE}
void main(){ ${RAY} float k; if(zone<1.5){ float a=length(cross(rd,normalize(Lp-ro))); k=exp(-a*7.)*.8+smoothstep(.055,.025,a); } else { vec3 p=ro+rd*((box.z-ro.z)/rd.z); k=hole(p.xy,.03); } o=vec4(k,0.,0.,1.); }`;
/** Лучи: размазываем свет от источника. Кто стоит на пути — от того полоса темноты. */
const RAYS = `out vec4 o; uniform vec2 res,Ls; uniform float t; uniform sampler2D lit; ${NOISE}
void main(){ vec2 u=gl_FragCoord.xy/res,d=(Ls-u)/30.; u+=d*h1(gl_FragCoord.xy+fract(t)*37.); float s=0.,w=1.; for(int i=0;i<30;i++){ s+=texture(lit,u).r*w; w*=.965; u+=d; } o=vec4(s/18.,0.,0.,1.); }`;

// Перед всем: лучи, туман, дождь, пепел и зерно плёнки. Чем ниже, тем сильнее шипит.
const FRONT = `out vec4 o; uniform sampler2D ray; uniform float shut; uniform vec4 spark; ${COMMON}
void main(){ ${RAY} float f1=N(q*vec2(.9,1.7)+vec2(t*.045,t*.008)),f2=N(q*vec2(1.7,2.9)-vec2(t*.07,3.)),out0=1.-end; bool outdoor=zone<1.5;
  float a=smoothstep(.36,.74,f1*.62+f2*.42)*(zone<.5?.12:outdoor?mix(.50,.34,dark):.10)*(1.-.45*exp(-dot(q,q)*2.))*out0; vec3 add=(outdoor?fog*1.06:fog+Lc*.05)*a;
  if(zone<.5){ float g=exp(-pow((q.y+.17)*3.6,2.))*smoothstep(.34,.64,f1*.55+f2*.5)*.55; add=mix(add,fog*mix(1.02,1.25,dark),g); a=1.-(1.-a)*(1.-g); add+=dark*vec3(1.,.86,.66)*(exp(-length(cross(rd,normalize(vec3(-1.05,3.0,-6.7)-ro)))*9.)*.22+exp(-length(cross(rd,normalize(vec3(-1.05,3.0,-6.7)-ro)))*34.)*.4); }
  float ry=texture(ray,gl_FragCoord.xy/res).r; if(zone>.5) add+=Lc*ry*(1.-.55*min(ry,1.))*(.45+1.15*N(q*1.5+vec2(t*.06,-t*.03)))*(outdoor?mix(.14,.62,dark):zone>2.5&&zone<3.5?.66:.85)*out0;
  add+=beam*(cone*.050+wide*.030)*(.35+1.3*f2)*vec3(.92,.90,.84)*out0;
  // Дождь.
  if(outdoor){ float dz=0.; for(int i=0;i<2;i++){ float fi=float(i); vec2 g=vec2(q.x*(38.+fi*26.)+q.y*2.2,q.y*(1.3+fi*.5)+t*(3.1+fi*.9)),id=floor(g),f=fract(g); dz+=step(.62,h1(id+fi*5.))*smoothstep(.13,.0,abs(f.x-.5))*smoothstep(0.,.4,f.y)*smoothstep(1.,.5,f.y)*(1.-.4*fi); } dz*=mix(.16,.13,dark); add=mix(add,fog*1.35+.03+Lc*.10,dz); a=a+dz*(1.-a); }
  // Пыль в лучах, ниже — пепел.
  else for(int i=0;i<3;i++){ float fi=float(i),dn=zone>3.5?1.:-.15; vec2 g=q*(8.+fi*7.)+vec2(sin(t*.3+fi)*.8+fi*3.,t*(.45+fi*.12)*dn); vec2 id=floor(g); float s=h1(id+fi*13.); vec2 f=R(t*(s-.5)*2.+s*6.)*(fract(g)-.5-(vec2(h1(id+3.),h1(id+8.))-.5)*.7); float big=zone>3.5?1.:.45,fl=smoothstep(.075*big,.03*big,length(f*vec2(1.,1.9)))*step(zone>3.5?.78:.86,s)*(.55-.10*fi)*out0; add=mix(add,fog*2.+Lc*(.10+.55*texture(ray,gl_FragCoord.xy/res).r)+beam*wide*.25,fl); a=a+fl*(1.-a); }
  // Искры от тесака по решётке.
  if(spark.w>0.){ for(int i=0;i<16;i++){ float fi=float(i),k=h1(vec2(fi,floor(spark.w)+3.)),k2=h1(vec2(fi,floor(spark.w)+9.)),s=fract(spark.w)*3.2-k*.7; if(s<0.||s>1.1) continue; vec3 w=spark.xyz+vec3((k2-.35)*2.6,1.2+2.2*k,(k-.4)*1.4)*s-vec3(0.,3.6*s*s,0.); w.y=max(w.y,.01); vec3 e=w-ro; vec2 sc=vec2(e.x,e.y)/-e.z*F; float r=length((q-vec2(0.,.02*F)-sc)*vec2(1.,.8)); add+=vec3(1.,.55,.20)*(exp(-r*260.)*1.6+exp(-r*60.)*.10)*(1.-s/1.1)*out0; } }
  // Слева темнее: там стоят названия разделов.
  float lf=smoothstep(.15,-.75,ndc.x)*step(1.,aspect)*(outdoor?mix(.46,.30,dark):.34)*out0; if(zone<.5) lf*=.75; add=mix(add,fog*(outdoor?.62:.4),lf*(1.-a)/max(.001,1.-a+a*(1.-lf))); a=1.-(1.-a)*(1.-lf);
  vec3 cover=outdoor?fog:vec3(.004,.003,.003); add=mix(add,cover,shut); a=mix(a,1.,shut);
  float vig=(outdoor?mix(.16,.34,dark):.42)*dot(ndc*.72,ndc*.72)*(1.-end*.4),out1=go*go; a=1.-(1.-a)*(1.-vig); add*=1.-vig; add=mix(add,mix(fog,vec3(0.),dark),out1); a=mix(a,1.,out1);
  add+=(h1(gl_FragCoord.xy+fract(t*7.)*61.)-.5)*mix(.030,.062,clamp(lv*.1,0.,1.)); o=vec4(add,a); }`;

const PUG = `out vec4 o; ${COMMON}
float eyeL(vec2 p,vec2 r){ float k=length(p/r); return (k-1.)*min(r.x,r.y); }
// На дне за всем сидит мопс, и свет на нём — от экрана, в который он смотрит.
vec3 pug(vec3 c,vec2 p,float a){
  float fl=.82+.18*h1(vec2(floor(t*14.),3.))-.3*step(.965,h1(vec2(floor(t*9.),8.))); p.y+=sin(t*.9)*.012; float s=abs(p.x);
  float head=min(eyeL(p-vec2(0.,.02),vec2(.80,.70)),eyeL(p-vec2(0.,-.30),vec2(.62,.50)));
  vec2 e=vec2(s-.69,p.y-.40); e=vec2(dot(e,vec2(.78,.62)),dot(e,vec2(.62,-.78))); e.x+=e.y*e.y*.35; float ear=eyeL(e,vec2(max(.165-.10*e.y,.05),.37));
  float low=smoothstep(.75,-.75,p.y); vec3 scr=vec3(.62,.70,.68)*fl; float fur=.55+.45*N(vec2(p.x*9.,p.y*16.));
  vec3 lit=scr*(.05+.52*low*low+.30*exp(-max(-head,0.)*9.)*low)*fur*vec3(1.,.93,.84);
  float mask=smoothstep(.10,-.16,eyeL(p-vec2(0.,-.27),vec2(.47,.37))); mask=max(mask,smoothstep(.07,-.07,eyeL(vec2(s-.35,p.y-.04),vec2(.25,.23)))*.85); lit*=1.-.80*mask;
  for(int i=0;i<3;i++){ float fi=float(i); float y=.30+fi*.125-s*s*(.9-fi*.25); lit*=1.-.5*exp(-pow((p.y-y)/.018,2.))*smoothstep(.36,.1,s); }
  vec3 r=mix(c,lit,smoothstep(.012,-.012,head)*a); r=mix(r,scr*.05+scr*.20*exp(-abs(ear)*22.)*low,smoothstep(.012,-.02,ear)*a);
  // Наушники: он всё это время слушал.
  float band=abs(length((p-vec2(0.,.05))*vec2(1.,1.06))-.86)-.040; band=max(band,-(p.y-.12)); float cup=max(abs(s-.86)-.085,abs(p.y-.02)-.20)-.03; float hp=min(band,cup); r=mix(r,vec3(.030)+scr*.16*low+scr*.10*exp(-abs(hp)*40.),smoothstep(.012,-.012,hp)*a); r=mix(r,RED*1.1,smoothstep(.030,.018,length(vec2(s-.86,p.y-.02)))*a);
  float nose=eyeL(p-vec2(0.,-.10),vec2(.125,.075)); r=mix(r,vec3(.016)+scr*exp(-length((p-vec2(0.,-.14))*vec2(1.,1.9))*22.)*.5,smoothstep(.012,-.012,nose)*a);
  float mouth=abs(p.y+.33+.16*s*s*4.-.10*smoothstep(.1,.0,s)); r+=exp(-mouth*60.)*smoothstep(.34,.1,s)*.10*scr*a;
  float b=fract(t*.19); float open=1.-smoothstep(.0,.016,b)*smoothstep(.040,.022,b); vec2 ep=vec2(s-.35,p.y-.045); float eye=eyeL(ep,vec2(.148,.148*max(open,.03)));
  vec2 lp=vec2(p.x-sign(p.x)*.35,p.y-.045)-torch*vec2(.045,.045); float ir=length(lp); vec3 ec=mix(vec3(.46,.36,.26),vec3(.16,.11,.08),smoothstep(.03,.14,ir))*smoothstep(.165,.10,ir)*1.3; ec*=smoothstep(.060,.078,ir); vec2 gl=(lp-vec2(.0,-.045))/vec2(.055,.032); ec+=scr*1.3*smoothstep(1.,.75,max(abs(gl.x),abs(gl.y)));
  return mix(r,ec,smoothstep(.010,-.010,eye)*a);
}
void main(){ ${RAY} vec2 pq=(q-vec2(0.,-.04))/.44; vec3 room=vec3(.014,.013,.013)+vec3(.13,.15,.145)*exp(-dot(pq-vec2(0.,-1.3),pq-vec2(0.,-1.3))*.55)*(.85+.15*h1(vec2(floor(t*14.),3.))); room*=.8+.4*N(pq*2.); vec3 pc=pug(room,pq,1.);
    // Пульт перед ним: кнопки, и одна красная.
    float ty=pq.y+.86+.05*pq.x*pq.x; float desk=smoothstep(.012,-.012,ty); vec2 bq=vec2(pq.x*7.,(ty+.10)*13.); vec2 bi=floor(bq); float bn=step(length((fract(bq)-.5)*vec2(1.,1.)),.20)*step(-3.5,bi.y)*step(bi.y,-.5); float lit=step(.55,h1(bi+floor(t*.8+h1(bi)*9.))); vec3 dc=vec3(.045,.047,.048)*(1.+1.5*exp(-abs(ty)*26.)); dc+=bn*mix(vec3(.05),vec3(.60,.62,.58),lit)*.55; float rd1=length((pq-vec2(.52,-1.13))*vec2(1.,1.25)); dc=mix(dc,RED,smoothstep(.095,.080,rd1)); dc+=RED*exp(-rd1*7.)*.5*(.7+.3*sin(t*2.)); pc=mix(pc,dc,desk);
  o=vec4(pc,end); }`;

/** Чья сетка и каким числом её знает шейдер. */
const KIND: Partial<Record<MeshKind, number>> = { figure: 0, wrapped: 1, mannequin: 2, sleeves: 3, bridge: 4, nurse: 5, reach: 5, slump: 5, pyramid: 6, grasp: 6, helmet: 7, gate: 8 };

/** Сосед по стае: сетка, сдвиг, зерно позы, поворот и зеркало. */
type Mate = [MeshKind, number, number, number, number, number];
const PACK: Mate[] = [['nurse', 0.12, 0, 0, 0.1, 1], ['reach', -0.82, -0.8, 1, 0.2, -1], ['reach', 1.02, -1.2, 2, -0.15, 1], ['slump', -0.42, -2.1, 3, 0.3, -1], ['slump', 0.66, -2.8, 4, -0.2, 1]];
const ALONE: Mate[] = [['nurse', 0, 0, 7, 2.85, 1]];
const HIM: Mate[] = [['pyramid', 0, 0, 0, 0, 1], ['helmet', 0, 0, 0, 0, 1]];
/** За решёткой посреди коридора; рука — сквозь прутья (идея владельца). */
const CAGED: Mate[] = [['grasp', -0.34, 0, 1, 0, 1], ['helmet', -0.34, 0, 1, 0, 1], ['gate', 0, 0.55, 0, 0, 1]];
const one = (kind: MeshKind, face = 0): Mate[] => [[kind, 0, 0, 0, face, 1]];

/**
 * Глубины сверху вниз: где это, кто стоит, как далеко, чем и откуда светит.
 * `box` — полуширина, высота и дальняя стена; `win` — дыра в ней: высота
 * середины и полразмеры. Свет книзу слабеет и рыжеет.
 */
type Depth = { zone: number; who: Mate[]; z: number; eye: number; lamp: [number, number, number]; box?: [number, number, number]; win?: [number, number, number]; door?: boolean };
const DOOR: [number, number, number] = [1.3, 1.25, 1.3];
const DEPTHS: Depth[] = [
  { zone: LAKE, who: one('figure'), z: -6.3, eye: 2.28, lamp: [0, 0, 0] },
  { zone: LAKE, who: one('figure'), z: -6.3, eye: 2.06, lamp: [0, 0, 0] },
  { zone: FOG, who: one('wrapped'), z: -0.7, eye: 1.22, lamp: [1, 0.9, 0.74] },
  { zone: FOG, who: one('sleeves'), z: -0.45, eye: 0.95, lamp: [0.95, 0.83, 0.66] },
  { zone: HOME, who: one('mannequin'), z: -0.5, eye: 1.3, lamp: [0.6, 0.69, 0.74], box: [1.75, 2.7, -5.2], win: [1.55, 0.72, 0.82] },
  { zone: HOME, who: CAGED, z: -1.25, eye: 0.62, lamp: [0.78, 0.5, 0.33], box: [1.5, 3.1, -4.2], win: [1.5, 1.28, 1.3], door: true },
  { zone: WARD, who: one('bridge'), z: -0.5, eye: 1.0, lamp: [0.8, 0.84, 0.66], box: [1.75, 2.8, -8.5], win: DOOR },
  { zone: WARD, who: ALONE, z: -1.9, eye: 0.85, lamp: [0.78, 0.8, 0.6], box: [1.85, 2.9, -6.6], win: DOOR },
  { zone: WARD, who: PACK, z: -0.15, eye: 0.8, lamp: [0.8, 0.72, 0.48], box: [1.85, 2.9, -5.8], win: [1.3, 1.5, 1.3] },
  { zone: RUST, who: HIM, z: -3.4, eye: 1.0, lamp: [0.86, 0.43, 0.24], box: [2.6, 5.2, -7.6], win: [2.7, 1.9, 0] },
  { zone: RUST, who: HIM, z: -0.75, eye: 0.68, lamp: [0.8, 0.31, 0.17], box: [2.6, 5.2, -7.6], win: [2.7, 1.9, 0] }
];
const KINDS: MeshKind[] = ['figure', 'car', 'wrapped', 'sleeves', 'mannequin', 'grasp', 'helmet', 'gate', 'bridge', 'nurse', 'reach', 'slump', 'pyramid'];

export function HillScene(gl: GL, vao: WebGLVertexArrayObject): Scene {
  const lookout = program(gl, QUAD_VS, OVER);
  const street = program(gl, QUAD_VS, VOID);
  const room = program(gl, QUAD_VS, ROOM);
  const car = program(gl, CAR_VS, CAR_FS);
  const body = program(gl, BODY_VS, BODY_FS);
  const black = program(gl, BODY_VS, DARK_FS);
  const light = program(gl, QUAD_VS, LIGHT);
  const rays = program(gl, QUAD_VS, RAYS);
  const front = program(gl, QUAD_VS, FRONT);
  const pug = program(gl, QUAD_VS, PUG);
  const all = [lookout, street, room, car, body, black, light, rays, front, pug];
  const nz = noiseTexture(gl);

  // Два маленьких холста для лучей: свет с вырезанными фигурами и он же, размазанный.
  const small = [0, 1].map(() => ({ tex: gl.createTexture(), fb: gl.createFramebuffer() }));
  let [sw, sh] = [0, 0];
  const fit = (w: number, h: number) => {
    const [a, b] = [Math.max(2, Math.round(w / 3)), Math.max(2, Math.round(h / 3))];
    if (a === sw && b === sh) return;
    [sw, sh] = [a, b];
    for (const s of small) {
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.tex, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const made: Partial<Record<MeshKind, { vao: WebGLVertexArrayObject; n: number } | 'coming'>> = {};
  const mesh = (kind: MeshKind) => {
    const known = made[kind];
    if (known) return known === 'coming' ? null : known;
    made[kind] = 'coming';
    void sculpt(kind).then((m) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      // Места атрибутов у всех программ одни: см. `PLACES`.
      attr(gl, 0, m.pos, 3);
      attr(gl, 1, m.nor, 3);
      attr(gl, 2, m.ao, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      made[kind] = { vao: v, n: m.idx.length };
    });
    return null;
  };

  let now = DEPTHS[0];
  let z = now.z;
  let eye = now.eye;
  let shut = 0;
  let wait = 0;
  let full = true;
  let tx = 0.4;
  let ty = 0.1;
  return {
    maxScale: 1.5,
    pale: { head: true, list: true },
    ready: () => all.every((p) => p.ok()),
    draw(s) {
      const lv = Math.min(DEPTHS.length - 1, (s.pick / Math.max(1, s.n - 2)) * (DEPTHS.length - 1));
      const next = DEPTHS[Math.max(0, Math.round(lv))];
      // Место меняется, пока не видно: в тумане — в тумане, в доме — когда погас свет.
      const same = next.zone === now.zone && next.who === now.who && next.box?.[2] === now.box?.[2];
      if (same || s.still) {
        now = next;
        shut = s.still ? 0 : Math.max(0, shut - s.dt * 2.6);
      } else {
        shut = Math.min(1, shut + s.dt * 7);
        // В темноте ждём, пока тот, кто там стоит, слепится, но не дольше секунды.
        wait = shut < 1 ? 0 : wait + s.dt;
        if (shut === 1 && (wait > 1 || next.who.map((m) => mesh(m[0])).every(Boolean))) {
          now = next;
          z = now.z - (now.zone === LAKE ? 0 : 0.55);
          eye = now.eye;
        }
      }
      // Кто-то долепился, когда место уже на виду: свет моргнёт, и он стоит.
      const there = now.who.every((m) => mesh(m[0]));
      if (there && !full && !s.still) shut = 1;
      full = there;
      const ease = s.still ? 1 : Math.min(1, s.dt * 1.9);
      z += (now.z - z) * ease;
      eye += (now.eye - eye) * ease;
      // Грузим по дороге вниз: то, что уже видно, и следующее.
      const first = KINDS.findIndex((k) => !made[k]);
      if (first >= 0 && !KINDS.some((k) => made[k] === 'coming')) mesh(KINDS[first]);
      for (const m of now.who) mesh(m[0]);
      if (now.zone === LAKE) mesh('car');

      // Свет моргает дважды и гаснет на миг; пока темно, медсёстры переставились.
      const inside = now.zone >= HOME;
      const cycle = now.zone === WARD ? 6.4 : now.zone === RUST ? 9.7 : 8.3;
      const phase = (s.t % cycle) / 1;
      const beat = Math.floor((s.t + cycle - 0.1) / cycle);
      const off = phase < 0.2 || (phase > 0.3 && phase < 0.38);
      const lamp = s.still || now.zone === LAKE ? 1 : off ? (now.zone === FOG ? 0.25 : 0.03) : 0.94 + 0.06 * Math.sin(s.t * 31) * Math.sin(s.t * 7.3);
      // Трубка под потолком больницы: мёртвая, но иногда пробует включиться.
      const buzz = (s.t * 0.37) % 1;
      const tube = now.zone !== WARD || s.still ? 0 : buzz < 0.13 ? (Math.sin(s.t * 57) > 0.1 ? 0.5 : 0.06) : 0;
      const strength = (inside ? 1.15 : 1) * lamp;
      const lc = now.lamp.map((v) => v * strength);

      const shift = s.phone ? [0.04, 0.46] : [0.34, -0.06];
      const aspect = s.w / s.h;
      const F = s.phone ? 0.98 : 1.85;
      // Без мыши фонарик ищет сам.
      const free = s.mx > 5;
      const pull = s.still ? 1 : Math.min(1, s.dt * 7);
      tx += ((free ? shift[0] + Math.sin(s.t * 0.5) * 0.2 : s.mx) - tx) * pull;
      ty += ((free ? shift[1] + 0.1 + Math.sin(s.t * 0.37) * 0.24 : s.my) - ty) * pull;
      const ro = [Math.sin(s.t * 0.31) * 0.03 + (inside ? s.px * 0.16 : 0), eye + Math.sin(s.t * 0.43) * 0.02, 3.5 - s.go * 1.4];
      const box = now.box ?? [1, 1, -1];
      const win = now.win ?? [1, 1, 1];
      const lp = now.zone === FOG ? [0.85, 3.4, -3.9] : [0, win[0], box[2] + 0.04];
      const far = ro[2] - lp[2];
      const ls = [((lp[0] - ro[0]) * F) / aspect / far + shift[0], ((lp[1] - ro[1]) / far + 0.02) * F + shift[1]].map((v) => v * 0.5 + 0.5);
      const parked = [s.phone ? -0.95 : -1.35, 0, s.phone ? -3.2 : -2.9];

      const feet = new Float32Array(18);
      if (now.zone !== LAKE) now.who.forEach(([kind, dx, dz], i) => void (kind !== 'helmet' && kind !== 'gate' && feet.set([dx, z + dz, kind === 'bridge' ? 0.5 : KIND[kind] === 6 ? 0.46 : 0.25], i * 3)));
      // Раз в несколько секунд тесак задевает решётку.
      const scrape = now.zone === RUST && !s.still ? s.t / 4.7 : 0;
      const values: Record<string, number> = { t: s.t, night: s.night, aspect, F, pick: s.pick, n: s.n, go: s.go, zone: now.zone, lv, door: now.door ? 1 : 0, tube, beat, shut: now.zone === LAKE && s.pick < 0.5 && !shut ? 0 : shut * shut * (3 - 2 * shut), nz: 0 };
      const set = (pr: Program, w = s.w, h = s.h) => {
        gl.useProgram(pr.p);
        const { u } = pr;
        gl.uniform2f(u.res, w, h);
        for (const key in values) if (u[key]) (key === 'nz' ? gl.uniform1i(u[key], 0) : gl.uniform1f(u[key], values[key]));
        if (u.shift) gl.uniform2f(u.shift, shift[0], shift[1]);
        if (u.torch) gl.uniform2f(u.torch, tx, ty);
        for (const [key, v] of [['ro', ro], ['Lp', lp], ['Lc', lc], ['box', box], ['win', win], ['car', parked]] as const) if (u[key]) gl.uniform3f(u[key], v[0], v[1], v[2]);
        if (u['feet[0]']) gl.uniform3fv(u['feet[0]'], feet);
        if (u.Ls) gl.uniform2f(u.Ls, ls[0], ls[1]);
        if (u.spark) gl.uniform4f(u.spark, -1.34, 0.06, z + 0.42, scrape);
      };
      const cover = () => {
        gl.bindVertexArray(vao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const stand = (pr: Program, flip: number, w?: number, h?: number) => {
        set(pr, w, h);
        gl.uniform1f(pr.u.flip, flip);
        for (const [kind, dx, dz, ph, face, mir] of now.who) {
          const it = mesh(kind);
          if (!it) continue;
          gl.bindVertexArray(it.vao);
          gl.uniform3f(pr.u.at, dx, 0, z + dz);
          for (const [key, v] of [['kind', KIND[kind] ?? 0], ['ph', ph], ['face', face], ['mir', mir]] as const) gl.uniform1f(pr.u[key], v);
          gl.drawElements(gl.TRIANGLES, it.n, gl.UNSIGNED_INT, 0);
        }
      };
      const park = (flip: number) => {
        const it = now.zone === LAKE && mesh('car');
        if (!it) return;
        set(car);
        gl.uniform1f(car.u.flip, flip);
        gl.bindVertexArray(it.vao);
        gl.drawElements(gl.TRIANGLES, it.n, gl.UNSIGNED_INT, 0);
      };
      const end = s.pick - (s.n - 1.75);

      gl.activeTexture(gl.TEXTURE0);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      const beams = now.zone !== LAKE && end < 0.65;
      if (beams) {
        fit(s.w, s.h);
        gl.bindTexture(gl.TEXTURE_2D, nz);
        gl.viewport(0, 0, sw, sh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, small[0].fb);
        set(light, sw, sh);
        cover();
        stand(black, 1, sw, sh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, small[1].fb);
        gl.bindTexture(gl.TEXTURE_2D, small[0].tex);
        set(rays, sw, sh);
        cover();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, s.w, s.h);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, small[1].tex);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.bindTexture(gl.TEXTURE_2D, nz);
      if (end < 0.65) {
        set(now.zone === LAKE ? lookout : now.zone === FOG ? street : room);
        cover();
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        // Сначала отражения в воде, поверх — сами.
        for (const flip of [-1, 1]) {
          gl.clear(gl.DEPTH_BUFFER_BIT);
          if (flip > 0) gl.disable(gl.BLEND);
          if (flip > 0 || now.zone !== LAKE) stand(body, flip);
          park(flip);
        }
        gl.disable(gl.DEPTH_TEST);
      }
      gl.enable(gl.BLEND);
      if (end > 0) {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        set(pug);
        cover();
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      set(front);
      gl.uniform1i(front.u.ray, 1);
      cover();
      gl.disable(gl.BLEND);
    }
  };
}
