/** Железо шлема: окалина, ржавые потёки от вершины, царапины. Общее у пульта и витрины магазина. */
export const IRON = `
vec4 iron(vec3 P){ float big=N(P.xy*2.6+P.z*2.),fine=N(P.xy*17.+P.zx*9.),run=N(vec2((P.x+P.z)*8.,P.y*.8)+3.),scr=smoothstep(.60,.70,N(vec2(P.x*3.+P.z*2.+P.y*.6,P.y*21.+P.x*8.)));
  vec3 c=mix(vec3(.060,.057,.058),vec3(.135,.125,.120),big); float rust=smoothstep(.40,.60,run*.6+big*.5); c=mix(c,vec3(.205,.064,.040)*(.45+1.1*fine),rust*.85);
  c=mix(c,vec3(.185,.020,.018)*(.5+fine),smoothstep(.50,.63,N(vec2((P.x-P.z)*5.,P.y*.6)+11.))*.8); c*=.50+1.0*fine; c+=scr*.085*(1.-rust*.7);
  return vec4(c,mix(1.,.28,rust)*(.55+.9*fine)); }`;
