import { NOISE, QUAD_VS, program, type GL, type Scene } from '../pult/scenes/gl';
import type { Live } from './live';

/**
 * Бар магазина — настоящий бар: штанга со стеклянным грифом. Внутри та же
 * красная жидкость, что и в шаре: сколько подняли втроём, столько и налито,
 * деления — каждые две с половиной тонны, длинные — каждые десять.
 *
 * Всё считается аналитически: луч против цилиндров, без raymarching — шейдер
 * собирается за доли секунды. Ткнёшь — штангу отрывают от пола и роняют.
 */
const FS = `uniform vec2 res; uniform float t,level,lit,dark,L,dist,up,roll,yaw,high,rock,shift,wave,lean,half_,cut[4],hot[4]; uniform vec3 pr,pw; uniform sampler2D tx; out vec4 o; ${NOISE}
const vec3 RED=vec3(.851,.227,.204); const float G=.215;
float T,I,Q,E,Y; vec3 M;
// Ближайшее твёрдое: T — где, M — нормаль, I — что это, Q — радиус, E — место поперёк обода.
void cyl(vec3 a,vec3 d,float cx,float w,float r,float id){ float A=dot(d.yz,d.yz),b=dot(a.yz,d.yz),h=b*b-A*(dot(a.yz,a.yz)-r*r); if(h<0.) return; float k=(-b-sqrt(h))/A,x=a.x+d.x*k-cx;
  if(abs(x)<w){ if(k>0.&&k<T){ T=k; M=vec3(0.,(a.yz+d.yz*k)/r); I=id; Q=r; E=x/w; } return; }
  float s=d.x>0.?-1.:1.; k=(cx+s*w-a.x)/d.x; vec2 p=a.yz+d.yz*k; if(k>0.&&k<T&&dot(p,p)<r*r){ T=k; M=vec3(s,0.,0.); I=id; Q=r; E=0.; } }
// Студия вокруг: светлый верх, тёмная полоса у горизонта, длинная лампа сверху.
vec3 env(vec3 d){ float y=d.y; vec3 c=mix(vec3(.20,.205,.215),vec3(.80,.805,.815),smoothstep(-.45,.55,y)); c*=1.-.62*smoothstep(.20,.0,abs(y+.04)); return c+smoothstep(.50,.62,y)*smoothstep(.97,.88,y)*smoothstep(.95,.5,abs(d.x))*.85; }
vec3 solid(vec3 p,vec3 rd){ vec3 n=M; float face=step(.5,abs(n.x)),e=abs(E);
  if(I<1.){ n.x+=sign(E)*smoothstep(.70,1.,e)*.9*(1.-face); float br=vn(vec2(p.x*90.,atan(p.y,p.z)*4.)); n=normalize(n+vec3((br-.5)*.10,0.,0.)); vec3 c=env(reflect(rd,n))*vec3(.84,.85,.87)*(.86+.2*br); if(face>.5){ float r=length(p.yz)/Q; c*=.72+.28*smoothstep(.55,.60,r); } return c; }
  vec3 al=vec3(.064,.066,.071); float glow=0.;
  if(face>.5){ vec2 q=p.yz/Q; float r=length(q),c=cos(roll),s=sin(roll); vec2 rad=q/max(r,.001);
    float g=exp(-pow((r-.905)/.014,2.))-exp(-pow((r-.865)/.014,2.))-exp(-pow((r-.43)/.016,2.))+exp(-pow((r-.395)/.016,2.))+smoothstep(.95,1.,r)*.9; n=normalize(n+vec3(0.,rad*g*.75));
    vec2 w=vec2(q.y*-sign(M.x),q.x); w=mat2(c,-s*sign(M.x),s*sign(M.x),c)*w; float ink=texture(tx,w*.5+.5).r; al=mix(al,vec3(.80,.81,.82),ink*.92);
    float ring=smoothstep(.016,.007,abs(r-.885)); al=mix(al,RED,ring); glow=ring*(.10+lit*(.75+.25*sin(t*2.2))); }
  else { n=normalize(n+vec3(sign(E)*smoothstep(.62,1.,e)*1.1,0.,0.)); al*=1.-.5*smoothstep(.10,.04,abs(e-.34)); }
  vec3 R=reflect(rd,n),K=normalize(vec3(-.35,.80,.62)); float fr=pow(1.-max(dot(n,-rd),0.),4.);
  return al*(.55+.95*max(dot(n,K),0.)+.20*max(-n.y,0.))+env(R)*(.05+.42*fr)+pow(max(dot(n,normalize(K-rd)),0.),26.)*.13+RED*glow+dark*(al*.9+env(R)*.10+vec3(.20,.21,.23)*pow(1.-max(dot(n,-rd),0.),2.)*(1.-face*.6)); }
float top(vec3 p,float xf){ float far=abs(p.x-xf); float w=sin(p.x*5.-t*2.6)*.5+sin(p.x*11.+t*3.7+p.z*6.)*.28+sin(p.x*2.3+t*1.3)*.4; float air=mix(.60,1.4,smoothstep(.93,1.,level));
  return min((xf-p.x)*lean+w*G*(.10+wave*1.2)*exp(-far*.9),G*air+w*G*(.055+wave*.55)); }
vec4 trace(vec3 ro,vec3 rd){ T=1e4; I=-1.; Y=9.;
  for(int s=0;s<2;s++){ float g=s==0?-1.:1.,x=L; cyl(ro,rd,g*(x+.045),.045,.305,0.); x+=.115;
    for(int i=0;i<3;i++) if(pw[i]>0.){ cyl(ro,rd,g*(x+pw[i]),pw[i],pr[i],2.); x+=2.*pw[i]+.022; }
    cyl(ro,rd,g*(x+.05),.05,.235,0.); cyl(ro,rd,g*(x+.16),.16,.120,0.); }
  vec4 C=vec4(0.); if(T<1e3){ vec3 p=ro+rd*T; C=vec4(solid(p,rd),1.); Y=p.y; }
  float A=dot(rd.yz,rd.yz),b=dot(ro.yz,rd.yz),h=b*b-A*(dot(ro.yz,ro.yz)-G*G); if(h<=0.) return C; h=sqrt(h); float ta=(-b-h)/A,tz=min((-b+h)/A,T); vec3 a=ro+rd*ta; if(ta>T||abs(a.x)>L) return C; Y=a.y;
  vec3 n=vec3(0.,a.yz/G); float nd=max(dot(n,-rd),0.),fr=pow(1.-nd,3.),edge=smoothstep(0.,.30,nd),xf=mix(-L-.20,L+.34,level);
  float len=max(tz-ta,0.),was=a.y-top(a,xf),at=-1.; bool in_=was<0.; for(int i=1;i<=12;i++){ vec3 p=a+rd*len*float(i)/12.; float d=p.y-top(p,xf); if((d<0.)!=(was<0.)){ at=(float(i)-1.+was/(was-d))/12.*len; break; } was=d; }
  float wet=in_?(at<0.?len:at):(at<0.?0.:len-at);
  vec3 c=mix(vec3(.94,.945,.95),vec3(.56,.575,.59),fr); float al=.20+.62*fr;
  if(wet>0.&&level>.0005){ float dep=1.-exp(-wet*5.2); vec3 sp=a+rd*max(at,0.); float ly=in_?a.y:sp.y; vec3 body=mix(vec3(.97,.42,.36),vec3(.62,.10,.10),dep*.80); body*=.80+.30*smoothstep(-G,G,ly);
    // Свет проходит сквозь и собирается у дна, как в настоящей трубке.
    body+=vec3(1.,.34,.26)*(.34+.30*lit)*smoothstep(-.35,-.95,a.y/G)*edge*.8; body+=RED*.10*vn(vec2(a.x*3.-t*.6,a.y*9.));
    float q=(a.x+L)/(2.*L)/max(level,.001),from=0.; for(int i=0;i<4;i++){ float in1=smoothstep(from-.004,from+.004,q)*smoothstep(cut[i]+.004,cut[i]-.004,q+(cut[i]>.999?-1.:0.)); body=mix(body,body*1.16+vec3(.26,.10,.07),hot[i]*in1); from=cut[i]; }
    for(int i=0;i<3;i++){ float fi=float(i); vec2 g=vec2(a.x*(7.+fi*5.)-t*(1.1+fi*.5),a.y*(7.+fi*5.)+sin(a.x*2.+t+fi)*.25); vec2 id=floor(g); float k=h1(id+fi*9.); vec2 e=fract(g)-.5-(vec2(h1(id+2.),h1(id+6.))-.5)*.5; float m=length(e); body+=step(.80-.1*wave,k)*(smoothstep(.05,.0,abs(m-.13*k))*.34+smoothstep(.05,.0,length(e-vec2(-.05,.06)))*.35)*(in_?1.:0.)*edge; }
    if(!in_){ vec3 sn=normalize(vec3(lean*.5*smoothstep(1.,.0,abs(sp.x-xf))-cos(sp.x*11.+t*3.7)*.25,1.,0.)); body=mix(vec3(.94,.38,.33),vec3(1.,.70,.64),pow(1.-max(dot(sn,-rd),0.),2.)*.75)+pow(max(dot(reflect(rd,sn),normalize(vec3(-.35,.8,.5))),0.),24.)*.5; }
    float la=mix(.90,.98,dep); c=mix(c,body,la); al=mix(al,1.,la); c+=vec3(1.,.80,.76)*smoothstep(.020,.0,abs(a.y-top(a,xf)))*.42*edge; }
  // Деления мерной трубки.
  float f=(a.x+L)/(2.*L)*20.,k=floor(f+.5),maj=step(mod(k,4.),.5),near=abs(f-k)*L*.1; float tick=smoothstep(.011+.004*maj,.004,near)*step(.5,k)*step(k,19.5)*smoothstep(mix(-.42,.22,maj)+.04,mix(-.42,.22,maj)-.04,a.y/G)*smoothstep(-.96,-.86,a.y/G); c=mix(c,wet>0.?vec3(1.,.90,.88):vec3(.30,.31,.33),tick*.72); al=max(al,tick*.72);
  // Длинная лампа отражается по всей трубке, снизу — её слабый отсвет.
  vec3 R=reflect(rd,n); float pane=smoothstep(.010,.030,abs(fract(a.x*.42+shift*.2+.25)-.5)); float hl=smoothstep(.50,.56,R.y)*smoothstep(.86,.80,R.y)*pane*.74+smoothstep(-.86,-.80,R.y)*smoothstep(-.66,-.72,R.y)*.20; c+=hl; al=max(al,hl*.95);
  float rim=smoothstep(.42,.06,nd); c=mix(c,wet>0.?vec3(.46,.08,.08):vec3(.33,.34,.36),rim*.55); al=max(al,rim*.72); float ao=exp(-(L-abs(a.x))*7.); c*=1.-.5*ao; al=max(al,.5*ao);
  al=clamp(al,0.,1.); return vec4(c*al,al)+C*(1.-al); }
void main(){ vec2 q=gl_FragCoord.xy/res*2.-1.; float W=half_*res.x/res.y; vec3 at=vec3(0.,-.10,0.),ro=vec3(sin(yaw)*dist,high,cos(yaw)*dist),f=at-ro; float D=length(f); f/=D; vec3 r=normalize(cross(f,vec3(0.,1.,0.))),u=cross(r,f),rd=normalize(f*D+r*q.x*W+u*q.y*half_);
  float c=cos(rock),s=sin(rock); mat2 K=mat2(c,-s,s,c); vec3 a=ro-vec3(shift,up,0.),d=rd; a.xy=K*a.xy; d.xy=K*d.xy; vec4 C=trace(a,d);
  // Пол глянцевый: штанга стоит на своём отражении.
  if(C.a<.99&&rd.y<0.){ vec3 p=ro+rd*((-pr.x-ro.y)/rd.y); vec3 e=vec3(rd.x,-rd.y,rd.z); p-=vec3(shift,up,0.); p.xy=K*p.xy; e.xy=K*e.xy; vec4 m=trace(p,e); m*=.36*exp(-(Y+pr.x+up)*1.75)*smoothstep(0.,.16,gl_FragCoord.y/res.y); C+=m*(1.-C.a); }
  o=clamp(C,0.,1.); }`;

/** Надпись на блине — по кругу, как у настоящих. */
function plate(gl: GL): WebGLTexture {
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, size, size);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.translate(size / 2, size / 2);
  const family = getComputedStyle(document.body).fontFamily;
  const around = (text: string, radius: number, px: number, mid: number, step: number) => {
    c.font = `800 ${px}px ${family}`;
    [...text].forEach((ch, i) => {
      c.save();
      c.rotate(mid + (i - (text.length - 1) / 2) * step);
      c.fillText(ch, 0, -radius);
      c.restore();
    });
  };
  around('PODSHAR', 164, 62, 0, 0.33);
  around('50 T', 164, 62, Math.PI, 0.3);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, cv);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return tex;
}

/** Полвысоты кадра в метрах сцены: блин, его отражение и место подпрыгнуть. */
const HALF = 1.36;
const soft = (a: number, b: number, x: number) => {
  const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export function BarbellScene(gl: GL, quad: WebGLVertexArrayObject, live: Live): Scene {
  const pr = program(gl, QUAD_VS, FS);
  const tex = plate(gl);
  const hot = [0, 0, 0, 0];
  let level = 0;
  let lit = 0;
  /** На тёмной странице чёрным блинам нужен контур светом. */
  let dark = live.night ? 1 : 0;
  /** Вкатывается слева; дальше — только чуть катается за курсором. */
  let enter = 1;
  let up = 0;
  let fall = 0;
  let rock = 0;
  let rockV = 0;
  let wave = 0;
  let lean = 1.1;
  let leanV = 0;
  let poked = live.poke;
  let was = 0;
  return {
    maxScale: 2,
    // Края блинов сглаживает только плотность: на обычном экране считаем вдвое мельче.
    minScale: 2,
    pale: { head: false, list: false },
    ready: () => pr.ok(),
    draw(s) {
      const dt = s.dt;
      const near = (k: number) => (s.still ? 1 : 1 - Math.exp(-dt * k));
      const W = (HALF * s.w) / s.h;
      const wide = soft(2.6, 5, W);
      const [R, r2, r3] = [0.8 + 0.18 * wide, 0.64 + 0.14 * wide, 0.56 * wide];
      const w = [0.085 + 0.045 * wide, 0.07 + 0.03 * wide, wide > 0.5 ? 0.075 : 0];
      const L = W - (0.115 + (w[0] + w[1] + w[2]) * 2 + 0.06 + 0.3) - (0.16 + 0.34 * wide);
      enter += (0 - enter) * near(2.1);
      // В конце — ровным шагом, а не всё медленнее: число рядом должно встать на место.
      const gap = (enter < 0.12 || s.still ? live.level : 0) - level;
      level += s.still ? gap : Math.sign(gap) * Math.min(Math.abs(gap), dt * 0.07 + Math.abs(gap) * near(1.6));
      live.shown = level;
      dark += ((live.night ? 1 : 0) - dark) * near(6);
      lit += ((live.lit && enter < 0.1 ? 1 : 0) - lit) * near(2);
      hot.forEach((v, i) => (hot[i] = v + ((live.hot === i ? 1 : 0) - v) * near(9)));
      // Рывок: вверх рукой, вниз сама, два отскока резиной.
      if (live.poke !== poked) {
        poked = live.poke;
        if (!s.still && up < 0.1) {
          fall = 2.35;
          rockV += (s.px > 0 ? -1 : 1) * 0.42;
          wave = 1;
        }
      }
      if (up > 0 || fall > 0) {
        fall -= 11.5 * dt;
        up += fall * dt;
        if (up <= 0) {
          up = 0;
          wave = Math.min(1, wave + Math.abs(fall) * 0.25);
          leanV += fall * 1.6;
          fall = fall < -0.7 ? -fall * 0.4 : 0;
        }
      }
      rockV += (-rock * 70 - rockV * (up > 0 ? 2 : 16)) * dt;
      rock += rockV * dt;
      const kick = s.px - was;
      was = s.px;
      leanV += (-(lean - 1.1) * 30 - leanV * 2.4) * dt - kick * 16;
      lean = s.still ? 1.1 : Math.max(0.42, Math.min(2.6, lean + leanV * dt));
      wave += (Math.min(1, Math.abs(kick) * 12 + enter * 0.8 + Math.abs(live.level - level) * 1.2) * 0.5 - wave) * near(1.5);
      const shift = -enter * W * 2.1 + s.px * 0.1;
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(quad);
      gl.useProgram(pr.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const { u } = pr;
      const dist = Math.max(4.6, Math.min(10.5, W * 1.5));
      const one: Record<string, number> = { t: s.t, level, lit, L, dist, up, roll: shift / R + s.t * 0.05, yaw: s.px * 0.13 + Math.sin(s.t * 0.23) * 0.035, high: 0.78 - s.py * 0.3, rock: rock * 0.35, shift, wave, lean, half_: HALF, dark };
      for (const key in one) gl.uniform1f(u[key], one[key]);
      gl.uniform1i(u.tx, 0);
      gl.uniform2f(u.res, s.w, s.h);
      gl.uniform3f(u.pr, R, r2, r3);
      gl.uniform3f(u.pw, w[0], w[1], w[2]);
      gl.uniform1fv(u['cut[0]'], Array.from({ length: 4 }, (_, i) => live.cut[i] ?? 1));
      gl.uniform1fv(u['hot[0]'], hot);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}
