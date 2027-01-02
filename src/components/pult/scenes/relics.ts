import { NOISE, NOISE_TEX, QUAD_VS, attr, noiseTexture, program, type GL, type Scene } from './gl';
import { IRON } from './iron';
import { sculpt } from './sculpt';

/**
 * Предметы магазина, которых нет в пульте: шар-билет и шлем в тумане —
 * витрина «сайлент хилла». Сами темы заранее не показываем (решение владельца
 * от 2 января 2027): видно, чем тема светится, но не как она работает.
 */

const HELM_COMMON = `uniform vec2 res; uniform float t,aspect; ${NOISE}${NOISE_TEX}
// Свет ходит за шлемом туда-сюда и меняет цвет: холодный туман, ржавый отсвет.
float side(){ return sin(t*.42); } vec3 glow(){ return mix(vec3(.50,.54,.53),vec3(.66,.40,.27),.5+.5*sin(t*.27+1.)); }`;
const HELM_BG = `out vec4 o; ${HELM_COMMON}
void main(){ vec2 q=gl_FragCoord.xy/res*2.-1.; q.x*=aspect; vec2 l=vec2(side()*.55,.12); float f=N(q*1.3+vec2(t*.05,-t*.02)),g=N(q*2.7-vec2(t*.07,t*.01)+4.); float d=length((q-l)*vec2(.8,1.));
  vec3 c=vec3(.042,.043,.046)+glow()*(exp(-d*1.9)*.55*(.45+1.1*f)+exp(-d*5.)*.42); c*=.72+.65*f*g*2.1; o=vec4(c*smoothstep(2.1,.35,length(q*vec2(.72,1.))),1.); }`;
const HELM_VS = `in vec3 p,nn; in vec2 sh; out vec3 W,NN,P; out float A; uniform float yaw,swing,lift; ${HELM_COMMON}
mat2 R(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
void main(){ vec3 v=p,m=nn; v.y-=2.06; v*=.80; v.xz=R(yaw)*v.xz; m.xz=R(yaw)*m.xz; v.y-=.5; v.xy=R(swing)*v.xy; m.xy=R(swing)*m.xy; v.y+=.5+lift; v.yz=R(-.10)*v.yz; m.yz=R(-.10)*m.yz; P=p; W=v; NN=m; A=sh.x; float D=3.2-v.z; gl_Position=vec4(v.x*3.2/aspect,v.y*3.2,(D-3.)*.5*D,D); }`;
const HELM_FS = `in vec3 W,NN,P; in float A; out vec4 o; ${HELM_COMMON}${IRON}
void main(){ float fine=N(P.xy*19.+P.zx*11.); vec3 V=normalize(vec3(0.,0.,3.2)-W),n=normalize(NN); if(dot(n,V)<0.) n=-n; n=normalize(n+.18*vec3(fine-.46,N(P.zy*19.)-.46,N(P.xz*19.)-.46)+.10*vec3(N(P.xy*4.)-.46,0.,N(P.zy*4.)-.46)); vec4 ir=iron(P); vec3 al=ir.rgb*1.05;
  vec3 L=normalize(vec3(side()*1.5,.35,-.55)),K=normalize(vec3(-.5-side()*.4,.8,.9)); float rim=pow(1.-max(dot(n,V),0.),2.2);
  vec3 c=al*(max(dot(n,K),0.)*1.15+.16)*A*A+glow()*(rim*smoothstep(-.3,.7,dot(n,L))*1.25+(pow(max(dot(n,normalize(K+V)),0.),40.)*.55+pow(max(dot(reflect(-V,n),L),0.),14.)*.16)*ir.a)*A;
  c=mix(c,glow()*.20,smoothstep(-.20,-.75,W.y)*.60*(.5+N(W.xy*2.+t*.06))); o=vec4(c,1.); }`;
const HELM_FRONT = `out vec4 o; ${HELM_COMMON}
mat2 R(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
void main(){ vec2 q=gl_FragCoord.xy/res*2.-1.; q.x*=aspect; vec2 w=R(.35*sin(t*.11))*q; float f=N(w*vec2(1.1,2.3)+vec2(t*.11,0.)),g=N(w*vec2(2.1,3.7)-vec2(t*.15,2.)); float band=exp(-pow((q.y+.34+.10*sin(q.x*2.+t*.3))*2.1,2.)); float a=smoothstep(.30,.72,f*.6+g*.45)*(.16+.62*band); vec3 c=glow()*.62*a*(.6+.9*f);
  for(int i=0;i<3;i++){ float fi=float(i); vec2 u=q*(5.+fi*4.)+vec2(sin(t*.3+fi)*.6,t*(.28+fi*.07)); vec2 id=floor(u); float s=h1(id+fi*13.); vec2 k=R(t*(s-.5)*1.6+s*6.)*(fract(u)-.5-(vec2(h1(id+3.),h1(id+8.))-.5)*.7); float fl=smoothstep(.07,.03,length(k*vec2(1.,2.)))*step(.80,s)*(.55-.12*fi); c=mix(c,glow()*.9,fl); a=a+fl*(1.-a); }
  c+=(h1(gl_FragCoord.xy+fract(t*7.)*61.)-.5)*.045; o=vec4(c,a); }`;

export function HelmetScene(gl: GL, quad: WebGLVertexArrayObject): Scene {
  const back = program(gl, QUAD_VS, HELM_BG);
  const body = program(gl, HELM_VS, HELM_FS);
  const front = program(gl, QUAD_VS, HELM_FRONT);
  const nz = noiseTexture(gl);
  let vao: WebGLVertexArrayObject | null = null;
  let count = 0;
  void sculpt('helmet').then((m) => {
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    attr(gl, body.a('p'), m.pos, 3);
    attr(gl, body.a('nn'), m.nor, 3);
    attr(gl, body.a('sh'), m.ao, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    count = m.idx.length;
  });
  return {
    maxScale: 1.5,
    pale: { head: true, list: true },
    ready: () => vao !== null && [back, body, front].every((p) => p.ok()),
    draw(s) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nz);
      const values: Record<string, number> = { t: s.t, aspect: s.w / s.h, yaw: -0.5 + Math.sin(s.t * 0.33) * 0.75 + s.px * 0.8, swing: Math.sin(s.t * 0.8) * 0.05, lift: Math.sin(s.t * 0.7) * 0.035 - 0.02 };
      const pass = (pr: typeof back, draw: () => void) => {
        gl.useProgram(pr.p);
        gl.uniform2f(pr.u.res, s.w, s.h);
        gl.uniform1i(pr.u.nz, 0);
        for (const key in values) if (pr.u[key]) gl.uniform1f(pr.u[key], values[key]);
        draw();
      };
      const full = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(quad);
      pass(back, full);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.bindVertexArray(vao);
      pass(body, () => gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0));
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad);
      pass(front, full);
      gl.disable(gl.BLEND);
    }
  };
}

/**
 * Шар. Стекло, внутри — красная жидкость: столько, сколько втроём подняли. Она
 * плещется от курсора. Холст прозрачный, светлая страница видна сквозь стекло.
 */
const BALL_FS = `uniform vec2 res,slosh; uniform float t,aspect,level,lit,spent; out vec4 o; ${NOISE}
const vec3 RED=vec3(.851,.227,.204);
float top(vec2 p){ return -1.02+2.04*level+dot(p,slosh)+(.018*sin(p.x*7.+t*2.1)+.012*sin(p.y*9.-t*1.7)+.010*sin((p.x+p.y)*13.+t*2.9))*smoothstep(0.,.06,level)*smoothstep(1.,.94,level); }
void main(){
  vec2 q=(gl_FragCoord.xy/res*2.-1.)*1.24; q.x*=aspect; float px=2.48/res.y; vec3 ro=vec3(0.,.42,4.6),f=normalize(-ro),r=vec3(1.,0.,0.),up=cross(r,f); vec3 rd=normalize(f*4.52+r*q.x+up*q.y);
  float b=dot(ro,rd),c=dot(ro,ro)-1.,h=b*b-c; float rad=length(q); vec4 col=vec4(0.);
  // Полный шар горит: от него расходятся кольца-рамки, как от кнопки ПХ.
  float w=fract(t*.38); col+=vec4(RED,1.)*lit*smoothstep(px*2.4,0.,abs(rad-1.02-w*.20)-.004)*(1.-w)*.75*step(1.0,rad);
  if(h>0.){ h=sqrt(h); vec3 a=ro+rd*(-b-h),z=ro+rd*(-b+h),n=a; float edge=smoothstep(0.,.10,h),fr=pow(1.-max(dot(n,-rd),0.),3.);
    // Где луч встречает поверхность жидкости.
    float L=length(z-a),s=-1.,was=a.y-top(a.xz); bool inl=was<0.; vec3 pa=a; for(int i=1;i<=18;i++){ vec3 p=a+rd*L*float(i)/18.; float d=p.y-top(p.xz); if((d<0.)!=(was<0.)){ float k=was/(was-d); s=(float(i)-1.+k)/18.*L; break; } was=d; }
    float wet=inl?(s<0.?L:s):(s<0.?0.:L-s); vec3 sp=a+rd*max(s,0.);
    vec3 glass=mix(vec3(.93,.935,.94),vec3(.60,.615,.63),fr); float ga=.16+.62*fr; vec3 C=glass*ga; float A=ga;
    if(wet>0.){ float dep=1.-exp(-wet*1.5); vec3 body=mix(vec3(.96,.40,.34),vec3(.60,.10,.10),dep*.78); float ly=inl?a.y:sp.y; body*=.80+.34*smoothstep(-1.,.9,ly); body+=RED*(.16+.34*lit)*exp(-dot(q-vec2(-.15,-.25),q-vec2(-.15,-.25))*2.2)*(1.+.25*sin(t*1.4)*lit);
      // Пузырьки поднимаются со дна.
      for(int i=0;i<2;i++){ float fi=float(i); vec2 g=q*(6.+fi*4.)+vec2(sin(t*.7+fi)*.15,-t*(.35+.2*fi)); vec2 id=floor(g); float k=h1(id+fi*9.); vec2 e=fract(g)-.5-(vec2(h1(id+2.),h1(id+6.))-.5)*.6; float m=length(e); body+=step(.80,k)*(smoothstep(.035,.0,abs(m-.10*k))*.30)*step(a.y+.02,top(a.xz))*(inl?1.:0.); }
      if(!inl){ vec3 sn=normalize(vec3(-cos(sp.x*7.+t*2.1)*.12-slosh.x,1.,cos(sp.z*9.-t*1.7)*.10-slosh.y)); body=mix(vec3(.93,.36,.31),vec3(1.,.66,.60),pow(1.-max(dot(sn,-rd),0.),2.)*.7); body+=pow(max(dot(reflect(rd,sn),normalize(vec3(-.4,.8,.45))),0.),30.)*.6; }
      float la=mix(.90,.97,dep); C=mix(C,body,la); A=mix(A,1.,la); C+=vec3(1.,.80,.76)*smoothstep(.022,.0,abs(a.y-top(a.xz)))*.38*edge; }
    // Блики: окно слева сверху, его отсвет внизу и тонкая кромка.
    vec3 R=reflect(rd,n); vec2 wi=vec2(dot(R,normalize(vec3(1.,0.,.55))),R.y)-vec2(-.42,.66); float win=smoothstep(.20,.17,abs(wi.x))*smoothstep(.155,.125,abs(wi.y))*(1.-.9*smoothstep(.016,.008,abs(wi.x)))*(1.-.9*smoothstep(.016,.008,abs(wi.y))); float hl=win*.62+smoothstep(.55,.95,dot(R,normalize(vec3(.55,-.55,.30))))*.20; C+=vec3(hl); A=max(A,hl*.9);
    float rim=smoothstep(.34,.0,h)*.55; C=mix(C,mix(vec3(.30,.31,.32),RED*.55,clamp(level*1.1,0.,1.)*(1.-spent)),rim*.6); A=max(A,rim*.7);
    col=mix(col,vec4(C,A),smoothstep(0.,px*3.,1.-sqrt(max(0.,c+1.-b*b)))); }
  o=clamp(col,0.,1.); }`;

export type Ball = { level: number; lit: boolean; poke: number };

export function BallScene(gl: GL, quad: WebGLVertexArrayObject, ball: Ball): Scene {
  const pr = program(gl, QUAD_VS, BALL_FS);
  let level = 0;
  let lit = 0;
  // Плеск: пружина за курсором, с отдачей.
  const pos = [0, 0];
  const speed = [0, 0];
  let was = 0;
  let poked = ball.poke;
  return {
    maxScale: 2,
    pale: { head: false, list: false },
    ready: () => pr.ok(),
    draw(s) {
      const ease = s.still ? 1 : Math.min(1, s.dt * 1.3);
      level += (ball.level - level) * ease;
      lit += ((ball.lit ? 1 : 0) - lit) * ease;
      const kick = (s.px - was) * 5;
      was = s.px;
      if (ball.poke !== poked) {
        poked = ball.poke;
        speed[0] += s.px > 0 ? -3.4 : 3.4;
        speed[1] += 1.6;
      }
      for (let i = 0; i < 2; i++) {
        speed[i] += (-pos[i] * 42 - speed[i] * 2.1 + (i ? 0 : -kick / Math.max(s.dt, 0.008)) * 0.5) * s.dt;
        pos[i] = s.still ? 0 : Math.max(-0.32, Math.min(0.32, pos[i] + speed[i] * s.dt));
      }
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(quad);
      gl.useProgram(pr.p);
      const { u } = pr;
      gl.uniform2f(u.res, s.w, s.h);
      gl.uniform2f(u.slosh, pos[0], pos[1] + Math.sin(s.t * 0.9) * 0.012);
      gl.uniform1f(u.t, s.t);
      gl.uniform1f(u.aspect, s.w / s.h);
      gl.uniform1f(u.level, level);
      gl.uniform1f(u.lit, lit);
      gl.uniform1f(u.spent, ball.level === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}
