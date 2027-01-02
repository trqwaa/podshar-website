import { NOISE, QUAD_VS, program, type GL, type Scene } from '../pult/scenes/gl';
import type { Live } from './live';

/**
 * Переключатель дня и ночи: стеклянная капсула, в ней шар. Слева он солнце,
 * справа — луна, и перекатывается между ними по-настоящему, с кратерами.
 */
const FS = `uniform vec2 res,tilt; uniform float t,k,spin,night; out vec4 o; ${NOISE}
const float H=.66,R=.56,S=.43;
// Капсула вдоль x: вход и выход луча.
vec2 cap(vec3 a,vec3 d){ float e=1e4,x=-1e4; float A=dot(d.yz,d.yz),b=dot(a.yz,d.yz),h=b*b-A*(dot(a.yz,a.yz)-R*R); if(h>0.){ h=sqrt(h); for(int i=0;i<2;i++){ float q=(-b+(i==0?-h:h))/A; if(abs(a.x+d.x*q)<H){ e=min(e,q); x=max(x,q); } } }
  for(int s=0;s<2;s++){ vec3 c=a-vec3(s==0?-H:H,0.,0.); float B=dot(c,d),g=B*B-dot(c,c)+R*R; if(g>0.){ g=sqrt(g); for(int i=0;i<2;i++){ float q=-B+(i==0?-g:g); float px=c.x+d.x*q; if((s==0?-px:px)>=0.){ e=min(e,q); x=max(x,q); } } } } return vec2(e,x); }
void main(){ vec2 q=(gl_FragCoord.xy*2.-res)/res.y*.74; float px=1.48/res.y; vec3 ro=vec3(tilt.x*1.5,.45-tilt.y*.8,5.),f=normalize(-ro),r=normalize(cross(f,vec3(0.,1.,0.))),u=cross(r,f),rd=normalize(f*5.+r*q.x+u*q.y);
  vec2 c=cap(ro,rd); vec3 bc=vec3(mix(-H,H,k),-R+S+.045,0.),sun=vec3(.93,.28,.24); float cov=0.; vec4 C=vec4(0.);
  // Сглаживание края: насколько луч прошёл мимо капсулы.
  vec3 m=ro+rd*dot(-ro,rd); float cx=clamp(m.x,-H,H),near=length(m-vec3(cx,0.,0.)); cov=smoothstep(R+px*.9,R-px*.9,near);
  if(c.y>c.x&&cov>0.){ vec3 a=ro+rd*c.x,n=normalize(a-vec3(clamp(a.x,-H,H),0.,0.)); float nd=max(dot(n,-rd),0.),fr=pow(1.-nd,3.);
    // Внутри: светлый день или ночь со звёздами на дальней стенке.
    vec3 z=ro+rd*c.y; vec2 st=vec2(z.x,z.y)*13.+vec2(t*.05,0.); vec2 id=floor(st); float sr=h1(id); float star=step(.86,sr)*smoothstep(.10,.02,length(fract(st)-.5-(vec2(h1(id+3.),h1(id+7.))-.5)*.6))*(.5+.5*sin(t*2.+sr*40.));
    vec3 in_=mix(mix(vec3(.86,.865,.875),vec3(.95,.955,.96),smoothstep(-.5,.5,z.y)),mix(vec3(.035,.040,.052),vec3(.085,.095,.125),smoothstep(.5,-.6,z.y))+star*.85,night);
    in_+=mix(sun*.55,vec3(.45,.50,.60)*.45,night)*exp(-length(z.xy-bc.xy)*2.6); float al=mix(.55,.97,night);
    vec3 col=in_; float g=-1.;
    // Шар.
    vec3 w=ro-bc; float B=dot(w,rd); g=B*B-dot(w,w)+S*S; if(g>0.){ vec3 p=(w+rd*(-B-sqrt(g)))/S; float cs=cos(spin),sn=sin(spin); vec3 l=p; l.xy=mat2(cs,-sn,sn,cs)*l.xy; float e=max(dot(p,-rd),0.);
      vec3 K=normalize(vec3(-.55,.62,.62)); float crat=0.,rough=vn3(l*6.)*.5+vn3(l*13.)*.3; for(int i=0;i<9;i++){ float fi=float(i); vec3 v=normalize(vec3(h1(vec2(fi,1.7)),h1(vec2(fi,4.3)),h1(vec2(fi,8.1)))*2.-1.); float rr=.16+.20*h1(vec2(fi,2.9)),dd=length(l-v)/rr; crat+=smoothstep(1.,.75,dd)*-.55+exp(-pow((dd-1.)*5.,2.))*.30; }
      vec3 moon=vec3(.80,.815,.84)*(.80+.28*rough+.30*crat)*(.10+1.02*max(dot(p,K),0.)); float boil=vn3(l*3.4+t*.16)*.6+vn3(l*8.-t*.24)*.4; vec3 day=mix(vec3(.56,.10,.09),vec3(1.,.42,.30),smoothstep(.05,.95,e)*(.55+.75*boil))+vec3(.55,.34,.20)*pow(max(dot(p,K),0.),7.)*.55;
      col=mix(col,mix(day,moon,night),smoothstep(0.,px*5.,sqrt(g)*.5)); al=1.; }
    vec3 Rf=reflect(rd,n); float win=smoothstep(.50,.55,Rf.y)*smoothstep(.90,.84,Rf.y)*smoothstep(.93,.86,abs(a.x)/(H+R*.6))*(1.-.85*smoothstep(.030,.012,abs(a.x+.18))); float ins=smoothstep(.0,.25,g); float hl=win*mix(mix(.62,.30,ins),.26,night)+smoothstep(-.86,-.80,Rf.y)*smoothstep(-.66,-.72,Rf.y)*mix(.22,.10,night); col=mix(col,vec3(1.),hl); al=max(al,hl);
    col=mix(col,mix(vec3(.50,.515,.53),vec3(.46,.50,.58),night),fr*.75); al=max(al,fr*.85); float rim=smoothstep(.36,.04,nd); col=mix(col,mix(vec3(.36,.37,.39),vec3(.62,.66,.72),night),rim*.5); al=max(al,rim*.8);
    al*=cov; C=vec4(col*al,al)+C*(1.-al); }
  o=clamp(C,0.,1.); }`;

export function LampScene(gl: GL, quad: WebGLVertexArrayObject, live: Live): Scene {
  const pr = program(gl, QUAD_VS, FS);
  let k = live.night ? 1 : 0;
  let v = 0;
  let night = k;
  return {
    maxScale: 2,
    pale: { head: false, list: false },
    ready: () => pr.ok(),
    draw(s) {
      const to = live.night ? 1 : 0;
      if (s.still) k = to;
      else {
        // Докатился до стенки — отскочил.
        v += ((to - k) * 26 - v * 6.5) * s.dt;
        k += v * s.dt;
        if (k > 1 || k < 0) {
          k = Math.max(0, Math.min(1, k));
          v *= -0.35;
        }
      }
      night += (Math.max(0, Math.min(1, (k - 0.25) * 2)) - night) * (s.still ? 1 : 1 - Math.exp(-s.dt * 10));
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(quad);
      gl.useProgram(pr.p);
      const { u } = pr;
      gl.uniform2f(u.res, s.w, s.h);
      gl.uniform2f(u.tilt, s.px, s.py);
      gl.uniform1f(u.t, s.t);
      gl.uniform1f(u.k, k);
      gl.uniform1f(u.night, night);
      // Катится, а не едет: угол — путь на радиус.
      gl.uniform1f(u.spin, -(k * 1.32) / 0.43);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}
