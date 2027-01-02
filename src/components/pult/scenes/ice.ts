import { NOISE, QUAD_VS, attr, program, random, type GL, type Program, type Scene } from './gl';
import type { Mesh } from './mesh';
import { sculpt } from './sculpt';

/**
 * Лёд — пульт по умолчанию: айсберг в разрезе воды. Выбираешь раздел — камера
 * ныряет к нему, на самом дне сидит мопс, моргает и смотрит за курсором.
 *
 * Над водой — погода Цюриха и кровавая луна с двух до четырёх ночи, как было у
 * прежнего айсберга: решения владельца от октября 2026, рисунок новый.
 */
const ICE_COMMON = `
uniform vec2 res,shift,look; uniform float t,night,camY,aspect,F,deep,cloud,rain,snow,mist,blood;
const vec3 RED=vec3(.851,.227,.204);
// Линия воды на «стекле» камеры: медленная зыбь, без дрожи.
float waterY(float x){ float w=sin(x*2.1+t*.55)*.5+sin(x*4.7-t*.8+1.3)*.28+sin(x*9.3+t*1.25+2.)*.1; return shift.y - F*camY/1.2 + w*.011; }
float caustic(vec2 p){ float a=0.,w=1.; mat2 m=mat2(.8,.6,-.6,.8); for(int i=0;i<3;i++){ p=m*p*1.45; vec2 q=p+vec2(sin(p.y*1.7+t*.7),cos(p.x*1.6-t*.6)); a+=w*pow(1.-abs(sin(q.x)*cos(q.y)),5.); w*=.6; } return a*.5; }
vec3 sky(vec2 q){
  float y=q.y;
  vec3 d=mix(vec3(.905,.915,.925),vec3(.70,.725,.75),smoothstep(-.05,1.3,y));
  vec3 n=mix(vec3(.235,.245,.262),vec3(.052,.055,.063),smoothstep(-.1,1.05,y));
  vec2 sw=mat2(.94,.34,-.34,.94)*vec2(q.x*.8+t*.006,y*2.9); sw+=vec2(fbm(sw*1.3+9.),fbm(sw*1.3+21.))*.7; float c=fbm(sw+3.); c=smoothstep(.42,.85,c)*smoothstep(1.3,.1,y);
  d=mix(d,vec3(.965,.97,.975),c*.75); n+=c*vec3(.055,.057,.06);
  // Погода — та же, что над Цюрихом: облака, дождь, снег, туман.
  d=mix(d,vec3(.74,.755,.77)+c*.10,cloud*.62); n=mix(n,vec3(.15,.155,.165)+c*.05,cloud*.55);
  float g=exp(-dot(q-vec2(-.25,.38),q-vec2(-.25,.38))*1.5)*(1.-cloud*.7);
  d+=g*.06; n+=g*vec3(.10,.104,.112);
  vec3 s=mix(d,n,night);
  // Кровавая луна, с двух до четырёх ночи: светом, а не слоем поверх.
  if(blood>.001){ vec2 m=q-vec2(-.62,.30); float r=length(m),disc=smoothstep(.152,.146,r); float sea=fbm(m*9.+4.); s=mix(s,vec3(.20,.045,.052)*(.45+.75*smoothstep(1.1,-.1,y))+c*vec3(.05,.012,.014),blood*.72); s+=blood*(exp(-r*3.2)*vec3(.26,.040,.046)+exp(-r*12.)*vec3(.30,.07,.06)); s=mix(s,vec3(.72,.205,.165)*(.62+.55*sea)*(.72+.28*smoothstep(-.15,.15,m.y-m.x)),disc*blood*(1.-cloud*.75)); }
  if(rain>.001){ for(int i=0;i<2;i++){ float fi=float(i); vec2 g2=vec2(q.x*(26.+fi*17.)+q.y*3.2,q.y*(1.5+fi*.7)+t*(3.4+fi*1.1)); vec2 id=floor(g2); float h=h1(vec2(id.x,id.y+fi*7.)); vec2 f=fract(g2); s+=rain*step(.52,h)*smoothstep(.14,.0,abs(f.x-.5))*smoothstep(0.,.35,f.y)*smoothstep(.9,.5,f.y)*mix(-.085,.10,night)*(1.-.35*fi); } }
  if(snow>.001){ for(int i=0;i<3;i++){ float fi=float(i); vec2 g2=q*(7.+fi*5.)+vec2(sin(t*.5+fi*2.)*.5,t*(.75+fi*.16)); vec2 id=floor(g2); float h=h1(id+fi*11.); vec2 f=fract(g2)-.5-(vec2(h1(id+2.),h1(id+5.))-.5)*.65; s=mix(s,mix(vec3(1.),vec3(.80,.83,.87),night),snow*step(.50,h)*smoothstep(.060,.012,length(f))*(.50+.5*h)*(.9-.2*fi)); } }
  s=mix(s,mix(vec3(.83,.84,.85),vec3(.19,.198,.21),night),mist*(.35+.65*exp(-max(y+.25,0.)*2.2))*(.7+.5*fbm(vec2(q.x*1.4-t*.03,y*3.))));
  return s;
}
vec3 water(vec2 q){
  float wy=camY+q.y/F*4.4;
  float l=exp(min(wy,0.)*.62);
  vec3 hi=mix(vec3(.31,.35,.38),vec3(.16,.18,.20),night), lo=mix(vec3(.030,.034,.039),vec3(.022,.0245,.028),night);
  vec3 c=mix(lo,hi,l);
  float sx=q.x+q.y*.42;
  c=mix(c,c*vec3(1.25,.74,.76)+vec3(.05,.006,.008)*l,blood*.55*exp(min(wy,0.)*.9));
  float b=.5+.20*(sin(sx*2.3+t*.05+.4)+.8*sin(sx*5.3-t*.07+1.7+sin(sx*1.9)*1.2)+.55*sin(sx*11.7+t*.09+.6)+.3*sin(sx*23.-t*.11+2.));
  b=smoothstep(.42,1.02,b)*1.1*exp(min(wy,0.)*.5)*smoothstep(-1.9,.6,q.y+.4);
  c+=b*mix(vec3(.20,.22,.235),vec3(.105,.116,.127),night);
  // Поверхность снизу: рябь, уходящая к горизонту.
  float up=q.y/F; if(camY<-.02&&up>.004){ float d=-camY/up; vec2 h=vec2(q.x/F*d,d+1.); float s=caustic(h*1.5)*exp(-d*.17)*smoothstep(0.,.5,-camY); c+=s*mix(vec3(.46,.49,.51),vec3(.17,.185,.2),night); }
  return c;
}
vec2 ray(vec2 frag){ vec2 q=frag/res*2.-1.; q-=shift; q.x*=aspect; return q; }
`;

const ICE_BG = `out vec4 o; uniform vec2 pugAt; ${NOISE} ${ICE_COMMON}
#define PUGAT pugAt
float ell(vec2 p,vec2 r){ float k=length(p/r); return (k-1.)*min(r.x,r.y); }
// На самом дне кто-то есть: сначала видно только глаза.
vec3 pug(vec3 c,vec2 p){
  p.y+=sin(t*.9)*.012; float s=abs(p.x);
  float head=ell(p-vec2(0.,.02),vec2(.80,.70)); head=min(head,ell(p-vec2(0.,-.30),vec2(.62,.50)));
  vec2 e=vec2(s-.69,p.y-.40); e=vec2(dot(e,vec2(.78,.62)),dot(e,vec2(.62,-.78))); e.x+=e.y*e.y*.35; float ear=ell(e,vec2(max(.165-.10*e.y,.05),.37));
  float top=smoothstep(-.5,.75,p.y), rim=exp(-max(-head,0.)*9.)*top;
  float fur=.5+.5*fbm(vec2(p.x*9.,p.y*16.));
  vec3 lit=vec3(.17,.185,.20)*(.20+.55*top)*fur+rim*vec3(.20,.22,.235)*.8;
  float mask=smoothstep(.10,-.16,ell(p-vec2(0.,-.27),vec2(.47,.37))); mask=max(mask,smoothstep(.07,-.07,ell(vec2(s-.35,p.y-.04),vec2(.25,.23)))*.85);
  lit*=1.-.86*mask;
  for(int i=0;i<3;i++){ float fi=float(i); float y=.30+fi*.125-s*s*(.9-fi*.25); lit*=1.-.45*exp(-pow((p.y-y)/.018,2.))*smoothstep(.36,.1,s); }
  float a=smoothstep(.012,-.012,head); vec3 r=mix(c,lit,a*deep*.95);
  float ea=smoothstep(.012,-.02,ear); vec3 el=vec3(.030,.033,.037)+exp(-abs(ear)*26.)*vec3(.12,.13,.14)*smoothstep(.1,.8,p.y); r=mix(r,el,ea*deep*.95);
  float nose=ell(p-vec2(0.,-.10),vec2(.125,.075)); r=mix(r,vec3(.012)+exp(-length((p-vec2(-.03,-.065))*vec2(1.,1.9))*26.)*.30,smoothstep(.012,-.012,nose)*deep);
  float mouth=abs(p.y+.33+.16*s*s*4.-.10*smoothstep(.1,.0,s)); r+=exp(-mouth*60.)*smoothstep(.34,.1,s)*.055*deep;
  // Глаза: моргает раз в несколько секунд и следит за мышью.
  float b=fract(t*.19); float open=1.-smoothstep(.0,.016,b)*smoothstep(.040,.022,b); open*=smoothstep(.25,.75,deep);
  vec2 ep=vec2(s-.35,p.y-.045); float eye=ell(ep,vec2(.148,.148*max(open,.03)));
  vec2 lp=vec2(p.x-sign(p.x)*.35,p.y-.045)-look*.045; float ir=length(lp);
  vec3 ec=mix(vec3(.50,.43,.34),vec3(.20,.155,.11),smoothstep(.03,.14,ir))*smoothstep(.165,.10,ir)*1.35; ec*=smoothstep(.060,.078,ir); ec+=smoothstep(.034,.018,length(lp-vec2(.045,.055)))*1.1+smoothstep(.016,.008,length(lp-vec2(-.045,-.04)))*.5;
  r=mix(r,ec,smoothstep(.010,-.010,eye)*deep); r+=exp(-max(eye,0.)*20.)*vec3(.12,.10,.075)*open*deep*(1.-smoothstep(.01,-.01,eye));
  return r;
}
void main(){
  vec2 q=ray(gl_FragCoord.xy); float ny=gl_FragCoord.y/res.y*2.-1.; float line=waterY(q.x);
  vec3 c=ny>line?sky(q):water(q);
  if(ny>line&&night>.01){ vec2 g=gl_FragCoord.xy/res.y*260.; vec2 i=floor(g); float s=h1(i); vec2 f=fract(g)-.5-(vec2(h1(i+7.),h1(i+3.))-.5)*.6; float tw=.6+.4*sin(t*(.6+s)+s*90.); c+=night*step(.9875,s)*smoothstep(.16,.0,length(f))*tw*.75*smoothstep(.0,.6,q.y); }
  if(deep>.001) c=pug(c,(q-PUGAT)/.30);
  c+=(h1(gl_FragCoord.xy+fract(t))-.5)/170.;
  o=vec4(c,1.);
}`;
const ICE_VS = `in vec3 p,n; in vec2 sh; uniform vec2 shift; uniform float yaw,camY,camX,camZ,F,aspect,flip,t,sink; out vec3 P,N; out float A,D;
void main(){ float c=cos(yaw),s=sin(yaw); mat3 m=mat3(c,0,-s,0,1,0,s,0,c); P=p; N=m*n; A=sh.x; vec3 w=m*p; w.y+=sink; if(flip<0.){ w.y=-w.y; w.x+=(sin(w.y*15.+t*1.1)+.6*sin(w.y*31.-t*1.7+w.z*5.))*.020*clamp(w.y*3.,0.,1.); } vec3 v=w-vec3(camX,camY,camZ); D=-v.z; float f=F; gl_Position=vec4(v.x*f/aspect+shift.x*D,v.y*f+shift.y*D,(D-4.)*.2*D/4.,D); gl_Position.z=(1.-2./D)*D*.9; }`;
const ICE_FS = `in vec3 P,N; in float A,D; out vec4 o; uniform vec3 tip; uniform float yaw,flip; ${NOISE} ${ICE_COMMON}
float fb(vec3 p){ return vn3(p)*.55+vn3(p*2.3+3.)*.3+vn3(p*5.1+7.)*.15; }
void main(){
  vec2 q=ray(gl_FragCoord.xy); float ny=gl_FragCoord.y/res.y*2.-1.; bool under=ny<waterY(q.x);
  if(under&&P.y>.0&&camY<-.06) discard; if(flip<0.&&(!under||P.y>0.)) discard;
  float e=.012; vec3 s=P*vec3(6.5,5.,6.5); float n0=fb(s);
  vec3 g=vec3(fb(s+vec3(e*6.,0,0)),fb(s+vec3(0,e*6.,0)),fb(s+vec3(0,0,e*6.)))-n0; g/=e*6.;
  vec3 n=normalize(N-.30*(g-dot(g,N)*N));
  vec3 L=normalize(vec3(-.62,.62,.48)), B=normalize(vec3(.75,.28,-.55)), V=normalize(vec3(-q.x/F,-q.y/F,1.));
  float k=dot(n,L), dif=clamp(k*.62+.38,0.,1.); dif=mix(dif,smoothstep(-.1,.75,k),.55);
  float rim=pow(clamp(1.-dot(n,V),0.,1.),2.6), back=clamp(dot(n,B),0.,1.);
  // Слои: лёд — это снег, который падал тысячи лет.
  float st=dot(P,normalize(vec3(.22,1.,.12)))*3.1+n0*.35; float band=smoothstep(.43,.5,abs(fract(st)-.5))*.5+smoothstep(.46,.5,abs(fract(st*2.7+.3)-.5))*.25;
  float ao=mix(1.,A,.9);
  vec3 c;
  if(!under){
    vec3 sh=mix(vec3(.47,.515,.56),vec3(.088,.096,.112),night), li=mix(vec3(.985,.99,.995),vec3(.60,.625,.66),night);
    c=mix(sh,li,dif)*mix(.62,1.,ao); c*=1.-band*.10;
    c+=(rim*.16+back*.12)*mix(vec3(.9,.95,1.),vec3(.34,.36,.40),night);
    float wet=smoothstep(.10,.0,P.y-n0*.05); c*=1.-wet*.28;
  } else {
    float dep=max(-P.y,0.); vec3 day=mix(vec3(.60,.675,.72),vec3(.40,.445,.49),night);
    float top=clamp(n.y*.45+.55,0.,1.);
    c=day*mix(.38,1.,dif)*mix(.5,1.,ao)*(.55+.45*top)*exp(-dep*.50); c*=1.-band*.14;
    c+=caustic(P.xz*3.1+P.y*.8)*exp(-dep*1.15)*clamp(n.y+.35,0.,1.)*mix(vec3(.42,.46,.48),vec3(.16,.175,.19),night);
    c+=rim*exp(-dep*.42)*mix(vec3(.16,.185,.2),vec3(.12,.137,.152),night);
    c=mix(c,water(q),1.-exp(-max(D-3.,0.)*.10-dep*.20));
    // Макушка уходит в рябь поверхности, а не обрывается ножом.
    c=mix(c,water(q)*1.18,smoothstep(-.30,-.01,P.y+n0*.12-.05)*smoothstep(.05,.7,-camY)*.45);
    if(flip<0.) c=mix(c*.92,water(q)*1.08,clamp(.34+smoothstep(0.,1.15,-P.y)*.66,0.,1.));
  }
  if(!under) c=mix(c,mix(vec3(.83,.84,.85),vec3(.19,.198,.21),night),mist*.55*smoothstep(1.3,-.1,P.y));
  float dt=length(P-tip); vec3 tl=normalize(tip+vec3(0,.05,.1)-P);
  c+=RED*(exp(-dt*9.)*.9+exp(-dt*3.2)*.34*(.4+.6*clamp(dot(N,tl)+.3,0.,1.)))*(under?0.:mix(.55,1.,night));
  c+=(h1(gl_FragCoord.xy+fract(t))-.5)/170.;
  o=vec4(c,1.);
}`;
const ICE_LINE = `out vec4 o; ${NOISE} ${ICE_COMMON}
void main(){ vec2 q=ray(gl_FragCoord.xy); float d=(gl_FragCoord.y/res.y*2.-1.-waterY(q.x))*res.y*.5*(900./res.y);
  float a=0.; vec3 c=vec3(1.);
  float hot=.55+.45*vn(vec2(q.x*6.-t*.3,t*.2));
  if(abs(d)<1.5){ a=(1.-abs(d)/1.5)*mix(.95,.6,night)*hot; c=mix(vec3(1.),vec3(.78,.81,.84),night); }
  else if(d<0.&&d>-46.){ float k=1.+d/46.; a=k*k*mix(.34,.22,night); c=mix(vec3(.72,.77,.8),vec3(.34,.37,.40),night); }
  else if(d>0.&&d<5.){ a=(1.-d/5.)*.22; c=mix(vec3(.35,.39,.42),vec3(.05),night); }
  if(a<=.002) discard; o=vec4(c,a); }`;
const DOT_VS = `in vec4 p; uniform vec2 shift,res; uniform float yaw,camY,camX,camZ,F,aspect,t,mode,sink; out float K;
void main(){ vec3 w=p.xyz; if(mode<.5){ w.y=mod(w.y-t*.018*(.4+p.w),4.6)-4.4; w.x+=sin(t*.12+p.w*40.)*.12; } else w.y+=sink;
  float c=cos(yaw*(mode<.5?.35:1.)),s=sin(yaw*(mode<.5?.35:1.)); w=vec3(w.x*c+w.z*s,w.y,-w.x*s+w.z*c)-vec3(camX,camY,camZ); float D=-w.z;
  gl_Position=vec4(w.x*F/aspect+shift.x*D,w.y*F+shift.y*D,0.,D);
  if(mode<.5){ gl_PointSize=clamp(res.y/900.*(5.+p.w*9.)/D,1.,16.); K=(.10+.22*p.w)*smoothstep(.3,1.2,D)*smoothstep(.0,-.25,p.y*0.+w.y+camY); } else { gl_PointSize=res.y*.34; K=1.; } if(D<.15) gl_Position=vec4(9.); }`;
const DOT_FS = `in float K; out vec4 o; uniform float mode,night,t;
void main(){ float d=length(gl_PointCoord-.5)*2.; if(mode<.5){ o=vec4(vec3(.86,.9,.92)*mix(1.,.7,night),K*smoothstep(1.,.1,d)); }
  else { float b=.9+.1*sin(t*1.7); float core=smoothstep(.055,.035,d); float halo=exp(-d*7.5)*.62*b+exp(-d*2.9)*.16*b; halo*=smoothstep(1.,.6,d); vec3 r=vec3(.90,.235,.205); o=vec4(mix(r,vec3(1.,.80,.76),core*.55),clamp(core+halo*mix(.8,1.,night),0.,1.)); } }`;

export function IceScene(gl: GL, quad: WebGLVertexArrayObject): Scene {
  const bg = program(gl, QUAD_VS, ICE_BG);
  const berg = program(gl, ICE_VS, ICE_FS);
  const edge = program(gl, QUAD_VS, ICE_LINE);
  const dot = program(gl, DOT_VS, DOT_FS);
  const SNOW = 420;
  const snow = new Float32Array((SNOW + 1) * 4);
  const rand = random(5);
  for (let i = 0; i < SNOW; i++) snow.set([(rand() - 0.5) * 7, -rand() * 4.6, (rand() - 0.3) * 4.6, rand()], i * 4);
  let tip: [number, number, number] = [0, 0, 0];
  let count = 0;
  let vao: WebGLVertexArrayObject | null = null;
  let dots: WebGLVertexArrayObject | null = null;
  /** Льдина проявляется, когда слеплена: вода и небо её не ждут. */
  let born = 0;
  const assemble = (m: Mesh) => {
    tip = m.tip;
    count = m.idx.length;
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    attr(gl, berg.a('p'), m.pos, 3);
    attr(gl, berg.a('n'), m.nor, 3);
    attr(gl, berg.a('sh'), m.ao, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    snow.set([tip[0], tip[1] + 0.015, tip[2], 0], SNOW * 4);
    dots = gl.createVertexArray();
    gl.bindVertexArray(dots);
    attr(gl, dot.a('p'), snow, 4);
    gl.bindVertexArray(null);
  };
  let mesh: Mesh | null = null;
  void sculpt('ice').then((m) => (mesh = m));

  const scene: Scene = {
    maxScale: 1.6,
    pale: { head: false, list: true },
    ready: () => [bg, berg, edge, dot].every((p) => p.ok()),
    draw(s) {
      if (mesh && !vao) assemble(mesh);
      // Ныряем за выбранным разделом: сверху — над водой, на последнем — почти дно.
      const k = s.pick / Math.max(1, s.n - 1);
      const camY = -3.05 * Math.pow(k, 0.92) - s.go * 0.5;
      const shift = s.phone ? [0.42, 0.5] : [0.36, 0.46];
      const F = s.phone ? 1.36 : 1.72;
      born = s.still || !vao ? (vao ? 1 : 0) : Math.min(1, born + s.dt / 0.9);
      const rise = 1 - Math.pow(1 - born, 3);
      const values: Record<string, number> = {
        t: s.t,
        night: s.night,
        aspect: s.w / s.h,
        F,
        camY,
        camX: s.px * 0.16,
        camZ: 4.75 - 0.75 * k - s.go * 1.1,
        yaw: -0.35 + Math.sin(s.t * 0.05) * 0.28 + s.px * 0.12 + k * 0.9,
        cloud: s.weather.cloud,
        rain: s.weather.rain,
        snow: s.weather.snow,
        mist: s.weather.fog,
        blood: s.weather.blood,
        sink: (1 - rise) * -0.55
      };
      const d = Math.min(1, Math.max(0, (k - 0.9) / 0.1));
      values.deep = d * d * (3 - 2 * d);
      const set = (pr: Program) => {
        gl.useProgram(pr.p);
        const { u } = pr;
        gl.uniform2f(u.res, s.w, s.h);
        gl.uniform2f(u.shift, shift[0], shift[1]);
        for (const key in values) if (u[key]) gl.uniform1f(u[key], values[key]);
        if (u.tip) gl.uniform3f(u.tip, ...tip);
        if (u.look) gl.uniform2f(u.look, s.px, -s.py);
        if (u.pugAt) gl.uniform2f(u.pugAt, s.phone ? -0.19 : -0.02, s.phone ? -1.06 : -0.62);
      };
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(quad);
      set(bg);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (vao && dots) {
        gl.enable(gl.DEPTH_TEST);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.bindVertexArray(vao);
        set(berg);
        gl.uniform1f(berg.u.flip, 1);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
        // Снизу поверхность воды — зеркало: льдина отражается в ней вверх ногами.
        if (camY < -0.06) {
          gl.uniform1f(berg.u.flip, -1);
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
        }
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(dots);
        set(dot);
        gl.uniform1f(dot.u.mode, 0);
        gl.drawArrays(gl.POINTS, 0, SNOW);
        if (camY > -0.9) {
          gl.uniform1f(dot.u.mode, 1);
          gl.drawArrays(gl.POINTS, SNOW, 1);
        }
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad);
      set(edge);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      // Список всегда под водой. Строка поиска — над ней, пока не нырнули: линия
      // воды уходит вверх, и буквы светлеют, когда она их накрыла.
      const line = 0.5 - (shift[1] - (F * camY) / 1.2) / 2;
      scene.pale = { head: s.night > 0.45 || line < 0.15, list: true };
    }
  };
  return scene;
}
