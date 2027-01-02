import { NOISE, QUAD_VS, program, type GL, type Scene } from './gl';

/**
 * Ядро: чёрная дыра на месте кнопки ПХ. Свет гнётся по-честному — луч идёт
 * шагами и притягивается, поэтому диск виден и над дырой, и под ней. У каждого
 * раздела своя орбита: выбираешь — загорается она. Днём это тушь на бумаге,
 * ночью — свет.
 */
const CORE_FS = `out vec4 o; uniform vec2 res,shift; uniform float t,night,aspect,F,ring,ringOn,tilt,spin,keep; uniform vec2 jit; uniform sampler2D was; ${NOISE}
const vec3 RED=vec3(.851,.227,.204);
float pn(vec2 p,float per){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); float a=mod(i.y,per),b=mod(i.y+1.,per); return mix(mix(h1(vec2(i.x,a)),h1(vec2(i.x+1.,a)),f.x),mix(h1(vec2(i.x,b)),h1(vec2(i.x+1.,b)),f.x),f.y); }
float swirl(float r,float a,float tt){ float w=a/6.28318+tt*.62*pow(r,-1.5)*1.6; return pn(vec2(r*2.1,w*7.),7.)*.44+pn(vec2(r*4.7+9.,w*15.),15.)*.33+pn(vec2(r*9.+3.,w*22.),22.)*.23*smoothstep(2.4,4.2,r)+.115*(1.-smoothstep(2.4,4.2,r)); }
vec4 disk(vec3 c,vec3 v){
  float r=length(c.xz),a=atan(c.z,c.x);
  // Вихрь не закручивается в кашу: два слоя по очереди начинают заново.
  float T=26.,f1=fract(t/T),f2=fract(t/T+.5); float n=mix(swirl(r,a,(f1-.5)*T+40.),swirl(r,a+2.,(f2-.5)*T+40.),abs(f1*2.-1.));
  float edge=smoothstep(2.35,3.1,r)*smoothstep(10.5,5.2,r);
  float d=edge*(.10+1.5*pow(n,2.1));
  float heat=exp(-(r-2.5)*.62);
  vec3 tang=normalize(vec3(-c.z,0.,c.x)); float be=.62/sqrt(r); float D=1./(1.-be*dot(tang,-v)*.95); D=pow(D,2.1);
  float hl=ringOn*(exp(-pow((r-ring)/.055,2.))*1.0+exp(-pow((r-ring)/.34,2.))*.22);
  vec3 em=mix(mix(vec3(.42,.43,.45),RED*1.25,smoothstep(.06,.42,heat)),vec3(1.,.90,.84),smoothstep(.38,1.,heat));
  em=em*(.25+1.9*heat+.22)*D; vec3 ink=mix(vec3(.17,.172,.18),RED*.98,smoothstep(.16,.62,heat));
  float al=clamp(d*(.75+heat*.9)*mix(mix(.55,1.3,clamp(D*.5,0.,1.)),1.,night),0.,1.);
  vec3 col=mix(ink,em,night);
  col=mix(col,mix(RED,vec3(1.,.93,.90),night),clamp(hl*1.2,0.,1.)); al=clamp(al+hl*.75*edge,0.,1.);
  if(night>.5) col+=hl*vec3(.9,.5,.45)*.8;
  return vec4(col,al);
}
void main(){
  vec2 q=(gl_FragCoord.xy+jit)/res*2.-1.; q-=shift; q.x*=aspect;
  float ro=.30; q=mat2(cos(ro),-sin(ro),sin(ro),cos(ro))*q;
  vec3 p=vec3(0.,0.,15.),v=normalize(vec3(q/F,-1.)); float c1=cos(tilt),s1=sin(tilt); mat3 m=mat3(1,0,0,0,c1,s1,0,-s1,c1); p=m*p; v=m*v;
  float c2=cos(spin),s2=sin(spin); mat3 m2=mat3(c2,0,s2,0,1,0,-s2,0,c2); p=m2*p; v=m2*v;
  vec3 far=v; vec3 cr=cross(p,v); float h2=dot(cr,cr),H=sqrt(h2); vec3 col=vec3(0.); float tr=1.; int seen=0;
  p+=v*(max(0.,length(p)-13.)+h1(gl_FragCoord.xy)*.02);
  for(int i=0;i<120;i++){
    float r2=dot(p,p),r=sqrt(r2); if(r<1.02) break; if(r>13.5&&dot(p,v)>0.) break;
    float dt=clamp(r*.105,.035,.85); if(abs(p.y)<dt*1.2) dt=max(dt*.6,.03);
    vec3 ac=-1.5*h2*p/(r2*r2*r),v0=v; v+=.5*ac*dt; vec3 np=p+v*dt; float n2=dot(np,np); v+=-.75*h2*np/(n2*n2*sqrt(n2))*dt;
    if(p.y*np.y<0.){ float k1=dt*p.y/(p.y-np.y); for(int j=0;j<3;j++){ float dy=v0.y+ac.y*k1; k1-=(p.y+v0.y*k1+.5*ac.y*k1*k1)/(abs(dy)<1e-3?1e-3:dy); } k1=clamp(k1,0.,dt); vec3 c=p+v0*k1+.5*ac*k1*k1; float rc=length(c.xz); if(rc>2.3&&rc<10.5){ vec4 k=disk(c,normalize(v)); if(seen>0) k.a*=smoothstep(2.64,2.9,H); seen++; col+=tr*k.a*k.rgb; tr*=1.-k.a; if(tr<.02) break; } }
    p=np;
  }
  vec3 bgD=vec3(.949),bgN=vec3(.050,.052,.058);
  float vg=dot(q,q); bgN*=1.+.55*exp(-vg*1.1); bgD-=.0*vg;
  vec3 bg=mix(bgD,bgN,night);
  float hole=1.-smoothstep(2.598-fwidth(H),2.598+fwidth(H),H);
  { vec3 g=far*58.,i=floor(g); vec2 k=vec2(i.x+i.z*37.,i.y+i.z*17.); float s=h1(k); vec3 f=fract(g)-.5-(vec3(h1(k+3.),h1(k+9.),h1(k+5.))-.5)*.5; float st=step(.975,s)*smoothstep(.12,.02,length(f))*(.65+.35*sin(t*(.4+s)+s*80.)); bg+=night*st*.75*(1.-hole); }
  // Фотонное кольцо: свет, обернувшийся вокруг дыры.
  float ph=exp(-pow((H-2.645)/.034,2.))+exp(-pow((H-2.66)/.13,2.))*.25;
  vec3 hc=mix(vec3(.118,.118,.122),vec3(.012,.012,.014),night);
  vec3 c=col+tr*mix(bg,hc,hole); c=mix(c,mix(RED,vec3(1.,.86,.80),night),clamp(ph*mix(.9,.75,night)*(.25+.75*tr),0.,1.));
  if(night>.5) c=c/(1.+c*.18)*1.12;
  // Кадры копятся со сдвигом в доли точки: тонкие кольца перестают рябить.
  c=min(c,vec3(1.6)); o=vec4(mix(c,texelFetch(was,ivec2(gl_FragCoord.xy),0).rgb,keep),1.);
}`;
const BLIT_FS = `${NOISE} uniform float t; uniform sampler2D tx; uniform vec2 res; uniform float night; out vec4 o;
void main(){ vec2 uv=gl_FragCoord.xy/res; vec3 c=texture(tx,uv).rgb; vec3 b=(textureLod(tx,uv,3.).rgb+textureLod(tx,uv,4.5).rgb+textureLod(tx,uv,6.).rgb)/3.; c+=max(b-.09,0.)*.62*night; o=vec4(c+(h1(gl_FragCoord.xy+fract(t))-.5)/170.,1.); }`;
export function CoreScene(gl: GL, quad: WebGLVertexArrayObject, at?: { shift: [number, number]; F: number }): Scene {
  const trace = program(gl, QUAD_VS, CORE_FS);
  const blit = program(gl, QUAD_VS, BLIT_FS);
  const half = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const pair = [0, 1].map(() => ({ tex: gl.createTexture(), fb: gl.createFramebuffer() }));
  const halton = (i: number, b: number) => {
    let f = 1;
    let r = 0;
    while (i > 0) {
      f /= b;
      r += f * (i % b);
      i = Math.floor(i / b);
    }
    return r - 0.5;
  };
  let size = '';
  let turn = 0;
  let fresh = 2;
  const scene: Scene = {
    maxScale: 1.5,
    pale: { head: false, list: false },
    ready: () => trace.ok() && blit.ok(),
    draw(s) {
      const w = Math.max(64, Math.round(s.w * s.soft));
      const h = Math.max(64, Math.round(s.h * s.soft));
      if (size !== `${w}x${h}`) {
        size = `${w}x${h}`;
        fresh = 2;
        for (const o of pair) {
          gl.bindTexture(gl.TEXTURE_2D, o.tex);
          if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
          else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          for (const [key, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, v);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.tex, 0);
        }
      }
      turn++;
      scene.pale = { head: s.night > 0.5, list: s.night > 0.5 };
      const next = pair[turn & 1];
      const prev = pair[(turn + 1) & 1];
      const keep = fresh > 0 ? 0 : 0.84;
      fresh--;
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(quad);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, prev.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, next.fb);
      gl.viewport(0, 0, w, h);
      gl.useProgram(trace.p);
      const { u } = trace;
      const shift = at?.shift ?? (s.phone ? [0.2, 0.545] : [0.3, 0.04]);
      gl.uniform2f(u.res, w, h);
      gl.uniform1i(u.was, 0);
      gl.uniform1f(u.keep, keep);
      gl.uniform2f(u.jit, halton((turn % 16) + 1, 2), halton((turn % 16) + 1, 3));
      gl.uniform2f(u.shift, shift[0] * (1 - s.go * 0.6), shift[1] * (1 - s.go * 0.6));
      gl.uniform1f(u.t, s.t);
      gl.uniform1f(u.night, s.night);
      gl.uniform1f(u.aspect, w / h);
      // Выбрал раздел — падаешь внутрь.
      gl.uniform1f(u.F, (at?.F ?? (s.phone ? 0.86 : 1.95)) * (1 + s.go * s.go * 3.2));
      gl.uniform1f(u.ring, 3.3 + (s.pick / Math.max(1, s.n - 1)) * 5.2);
      gl.uniform1f(u.ringOn, 1);
      gl.uniform1f(u.tilt, 0.19 + s.py * 0.05 + Math.sin(s.t * 0.07) * 0.03);
      gl.uniform1f(u.spin, s.px * 0.15);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, next.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.viewport(0, 0, s.w, s.h);
      gl.useProgram(blit.p);
      gl.uniform2f(blit.u.res, s.w, s.h);
      gl.uniform1f(blit.u.t, s.t);
      gl.uniform1f(blit.u.night, s.night);
      gl.uniform1i(blit.u.tx, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
  return scene;
}
