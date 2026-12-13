import{G as e,H as t,J as n,K as r,N as i,R as a,V as o,Y as s,Z as c,a as l,an as u,cn as d,i as f,k as p,o as m,rn as h,sn as g}from"./index-DFy0BzSN.js";var _=d(g(),1),v=h(),y=`#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`,b=`
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uViewHeight;
uniform float uFocal;
uniform float uDistance;
uniform float uTilt;
`,x=`#version 300 es
precision highp float;
${b}
uniform float uMode;
uniform float uSweep;
uniform float uSwept;
uniform float uDirection;
uniform float uCycle;
uniform float uTrail;
uniform float uRings;
uniform float uSpokes;
uniform float uTicks;
uniform float uGrid;
uniform float uLine;
uniform float uClutter;
uniform float uTime;
uniform vec3 uAccent;
uniform vec3 uHeat;
uniform float uIntro;
uniform float uRange;
uniform float uPixel;
out vec4 outColor;

const float TAU = 6.28318531;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float stroke(float distance, float width) {
  float w = max(width, 1.0) * 0.5;
  return clamp(w + 0.5 - distance, 0.0, 1.0) * min(width, 1.0);
}

void main() {
  vec2 s = (gl_FragCoord.xy - uCenter) / uViewHeight;
  float ct = cos(uTilt);
  float st = sin(uTilt);
  vec3 forward = vec3(0.0, st, -ct);
  vec3 up = vec3(0.0, ct, st);
  vec3 dir = forward * uFocal + vec3(s.x, 0.0, 0.0) + up * s.y;
  vec3 eye = vec3(0.0, -uDistance * st, uDistance * ct);
  float hit = -eye.z / min(dir.z, -0.00001);
  vec2 p = eye.xy + dir.xy * hit;
  float r = length(p);
  vec2 dpdx = dFdx(p);
  vec2 dpdy = dFdy(p);
  if (dir.z > -0.0001 || r > 1.3) {
    outColor = vec4(0.0);
    return;
  }
  vec2 radial = p / max(r, 0.00001);
  vec2 tangent = vec2(radial.y, -radial.x);
  float pxR = max(length(vec2(dot(radial, dpdx), dot(radial, dpdy))), 0.000001);
  float pxT = max(length(vec2(dot(tangent, dpdx), dot(tangent, dpdy))), 0.000001);
  float bearing = atan(p.x, p.y);
  float turn = fract(bearing / TAU + 1.0);
  float inside = 1.0 - smoothstep(1.0 - pxR, 1.0 + pxR, r);

  float ringCoord = r * uRings;
  float ringIndex = clamp(floor(ringCoord + 0.5), 1.0, max(uRings - 1.0, 1.0));
  float rings = stroke(abs(ringCoord - ringIndex) / uRings / pxR, uLine) * step(ringIndex, uRings - 0.5);
  float arc = clamp(uIntro * (uRings + 3.0) - ringIndex, 0.0, 1.0) * 1.02;
  rings *= 1.0 - smoothstep(arc - 0.01, arc, turn);
  float outerArc = clamp(uIntro * (uRings + 3.0) - uRings, 0.0, 1.0) * 1.02;
  float outer = stroke(abs(r - 1.0) / pxR, uLine * 1.15) * (1.0 - smoothstep(outerArc - 0.01, outerArc, turn));

  float tickCoord = turn * 180.0;
  float tickIndex = floor(tickCoord + 0.5);
  float major = 1.0 - step(0.5, mod(tickIndex, 15.0));
  float middle = 1.0 - step(0.5, mod(tickIndex, 5.0));
  float tickLength = mix(mix(0.016, 0.03, middle), 0.05, major);
  float tickRadial = clamp((r - 1.0) / pxR + 0.5, 0.0, 1.0) * clamp((1.0 + tickLength - r) / pxR + 0.5, 0.0, 1.0);
  float spacing = TAU / 180.0 * r / pxT;
  float ticks = stroke(abs(tickCoord - tickIndex) / 180.0 * TAU * r / pxT, uLine) * tickRadial;
  ticks *= mix(mix(0.42 * smoothstep(2.5, 5.0, spacing), 0.7, middle), 1.0, major) * uTicks;
  ticks *= smoothstep(0.55, 0.9, uIntro);

  float spokeTotal = max(uSpokes, 1.0);
  float spokeCoord = turn * spokeTotal;
  float spokeIndex = floor(spokeCoord + 0.5);
  float spokes = stroke(abs(spokeCoord - spokeIndex) / spokeTotal * TAU * r / pxT, uLine) * smoothstep(0.05, 0.16, r);
  spokes *= inside * step(0.5, uSpokes);
  float cardinalCoord = turn * 4.0;
  float cardinal = stroke(abs(cardinalCoord - floor(cardinalCoord + 0.5)) / 4.0 * TAU * r / pxT, uLine) * smoothstep(0.02, 0.08, r) * inside;
  float hub = stroke(abs(r - 0.022) / pxR, uLine);
  float spokesIn = smoothstep(0.35, 0.8, uIntro);
  float axisDistance = abs(cardinalCoord - floor(cardinalCoord + 0.5)) / 4.0 * TAU * r / pxT;
  float rangeCoord = r * uRings * 5.0;
  float rangeMark = stroke(abs(rangeCoord - floor(rangeCoord + 0.5)) / (uRings * 5.0) / pxR, uLine);
  rangeMark *= 1.0 - smoothstep(3.0 * uPixel - 0.5, 3.0 * uPixel + 0.5, axisDistance);
  rangeMark *= smoothstep(0.06, 0.12, r) * inside;
  float bezel = stroke(abs(r - 1.065) / pxR, uLine) * uTicks * smoothstep(0.6, 0.95, uIntro);

  float grid = rings * 0.12 + outer * 0.24 + ticks * 0.22 + bezel * 0.08;
  grid += (spokes * 0.05 + cardinal * 0.08 + hub * 0.22 + rangeMark * 0.16) * spokesIn;
  grid *= uGrid;

  float behind;
  float edge;
  float trail;
  float lastPass;
  if (uMode < 0.5) {
    float ahead = fract((bearing - uSweep) / TAU + 0.5) - 0.5;
    behind = fract(uDirection * (uSweep - bearing) / TAU) * TAU;
    edge = stroke(abs(ahead) * TAU * r / pxT, uLine * 1.4) * smoothstep(0.0, 0.04, r) * inside;
    trail = exp(-behind / uTrail) * (1.0 - smoothstep(uSwept - 0.15, uSwept, behind));
    lastPass = floor(uCycle - behind / TAU);
  } else {
    behind = uSweep - r;
    edge = stroke(abs(behind) / pxR, uLine * 1.4) * inside;
    trail = behind >= 0.0 ? exp(-behind / uTrail) : 0.0;
    lastPass = behind >= 0.0 ? uCycle : uCycle - 1.0;
  }
  float sweepIn = smoothstep(0.45, 1.0, uIntro);
  trail *= inside * sweepIn;
  edge *= sweepIn;
  float glowTrail = pow(trail, 0.45);

  float returns = 0.0;
  if (uClutter > 0.0 && trail > 0.004) {
    float radialBin = floor(r * 120.0);
    float count = max(8.0, floor(radialBin * 5.0));
    float angularBin = floor(turn * count);
    vec2 drift = vec2(lastPass * 0.173, lastPass * 0.291);
    float weather = noise(p * 3.2 + drift) * 0.65 + noise(p * 7.1 - drift) * 0.35;
    float cluster = smoothstep(0.5, 0.78, weather);
    float density = uClutter * (0.02 + 0.35 * cluster) * (1.0 - smoothstep(0.55, 1.0, r));
    vec2 binSeed = vec2(radialBin, angularBin) + lastPass * 17.13;
    float speck = step(1.0 - density, hash(binSeed));
    vec2 inBin = vec2(fract(r * 120.0), fract(turn * count)) - 0.5;
    float shape = 1.0 - smoothstep(0.18, 0.5, length(inBin));
    speck *= shape * (0.45 + 0.55 * hash(binSeed + 7.7));
    returns = (speck * 1.1 + cluster * 0.16 * uClutter) * trail;
  }

  float heat = uHeat.z * exp(-dot(p - uHeat.xy, p - uHeat.xy) / 0.035);
  float lit = clamp(glowTrail * 0.9 + heat * 0.55, 0.0, 1.0);
  vec3 lineColor = mix(vec3(1.0), uAccent, lit);
  vec3 light = lineColor * grid * (1.0 + glowTrail * 3.0 + heat * 2.4);
  float fill = trail * 0.11 * (0.35 + 0.65 * smoothstep(0.0, 0.6, r));
  light += uAccent * (fill + returns * 0.55);
  light += mix(uAccent, vec3(1.0), 0.3) * edge * 1.3;
  outColor = vec4(light * uRange, 1.0);
}`,S=`#version 300 es
in vec2 aCorner;
in vec4 aSprite;
in vec4 aStyle;
${b}
out vec2 vLocal;
out vec4 vStyle;
out float vKind;
void main() {
  float ct = cos(uTilt);
  float st = sin(uTilt);
  float c = cos(aStyle.w);
  float s = sin(aStyle.w);
  vec2 local = aCorner * 1.25;
  vec2 offset = vec2(c * local.x - s * local.y, s * local.x + c * local.y) * aSprite.z;
  vec3 world = vec3(aSprite.xy + offset, 0.0);
  vec3 eye = vec3(0.0, -uDistance * st, uDistance * ct);
  vec3 rel = world - eye;
  float xc = rel.x;
  float yc = dot(rel, vec3(0.0, ct, st));
  float zc = max(dot(rel, vec3(0.0, st, -ct)), 0.0001);
  vec2 center = uCenter / uResolution * 2.0 - 1.0;
  gl_Position = vec4(center * zc + 2.0 * uFocal * uViewHeight * vec2(xc, yc) / uResolution, 0.0, zc);
  vLocal = local;
  vStyle = aStyle;
  vKind = aSprite.w;
}`,ee=`#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vStyle;
in float vKind;
uniform vec3 uAccent;
uniform float uRange;
out vec4 outColor;
void main() {
  float shape;
  vec3 tint;
  if (vKind < 0.5) {
    float d = length(vLocal * vec2(0.62, 1.0));
    float aa = max(fwidth(d), 0.0001);
    shape = clamp((1.0 - d) / aa + 0.5, 0.0, 1.0);
    shape *= 0.5 + 0.5 * exp(-d * d * 2.5);
    tint = mix(uAccent, vec3(1.0), vStyle.y * 0.45 * exp(-d * d * 5.0));
  } else {
    float d = length(vLocal);
    float aa = max(fwidth(d), 0.0001);
    shape = clamp(1.0 - abs(d - 1.0) / (aa * 0.75), 0.0, 1.0);
    tint = mix(uAccent, vec3(1.0), 0.2);
  }
  outColor = vec4(tint * shape * vStyle.x * uRange, 1.0);
}`,C=`#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform vec2 uTarget;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec4 sum = texture(uSource, uv) * 4.0;
  sum += texture(uSource, uv - uTexel);
  sum += texture(uSource, uv + uTexel);
  sum += texture(uSource, uv + vec2(uTexel.x, -uTexel.y));
  sum += texture(uSource, uv - vec2(uTexel.x, -uTexel.y));
  outColor = sum / 8.0;
}`,w=`#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform sampler2D uBase;
uniform vec2 uTexel;
uniform vec2 uTarget;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec2 h = uTexel * 0.5;
  vec4 sum = texture(uSource, uv + vec2(-h.x * 2.0, 0.0));
  sum += texture(uSource, uv + vec2(h.x * 2.0, 0.0));
  sum += texture(uSource, uv + vec2(0.0, -h.y * 2.0));
  sum += texture(uSource, uv + vec2(0.0, h.y * 2.0));
  sum += texture(uSource, uv + vec2(-h.x, h.y)) * 2.0;
  sum += texture(uSource, uv + h) * 2.0;
  sum += texture(uSource, uv + vec2(h.x, -h.y)) * 2.0;
  sum += texture(uSource, uv - h) * 2.0;
  outColor = sum / 12.0 + texture(uBase, uv);
}`,T=`#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uResolution;
uniform float uExposure;
uniform float uGlow;
uniform float uGrain;
uniform float uFade;
uniform float uOpacity;
uniform float uTime;
uniform float uLightMode;
uniform vec4 uBackground;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float smootherstep(float edge, float x) {
  float t = clamp(x / max(edge, 0.0001), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec3 hdr = texelFetch(uScene, ivec2(gl_FragCoord.xy), 0).rgb * uExposure;
  vec3 bloom = texture(uBloom, uv).rgb * uExposure * uGlow * 0.5;
  float edge = uFade * 0.5;
  float mask = smootherstep(edge, uv.x) * smootherstep(edge, 1.0 - uv.x) * smootherstep(edge, uv.y) * smootherstep(edge, 1.0 - uv.y);
  mask *= uOpacity;
  float grain = (hash(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0) - 0.5) * uGrain;
  vec4 color;
  if (uLightMode > 0.5) {
    float bloomPeak = max(bloom.r, max(bloom.g, bloom.b));
    float bloomLow = min(bloom.r, min(bloom.g, bloom.b));
    vec3 total = hdr + bloom * 0.3 * (bloomPeak - bloomLow) / max(bloomPeak, 0.0001);
    float peak = max(total.r, max(total.g, total.b));
    vec3 hue = total / max(peak, 0.0001);
    float tone = dot(hue, vec3(0.2126, 0.7152, 0.0722));
    float depth = mix(0.36, 0.09, smoothstep(0.06, 0.7, peak));
    vec3 ink = pow(clamp(hue * min(1.0, depth / max(tone, 0.001)), 0.0, 1.0), vec3(1.0 / 2.2));
    float alpha = clamp((1.0 - exp(-peak * 2.6)) * (1.0 + grain), 0.0, 1.0) * mask;
    color = vec4(ink * alpha, alpha);
  } else {
    vec3 mapped = 1.0 - exp(-(hdr + bloom));
    float level = max(mapped.r, max(mapped.g, mapped.b));
    mapped = clamp(mapped + grain * level, 0.0, 1.0) * mask;
    color = vec4(mapped, max(mapped.r, max(mapped.g, mapped.b)));
  }
  vec4 back = vec4(uBackground.rgb * uBackground.a, uBackground.a);
  outColor = color + back * (1.0 - color.a);
}`,E=Math.PI*2,D=16,O=4,k=2,A=2.2,j=2560,M=5,N=(e,t,n)=>Math.min(n,Math.max(t,e)),P=e=>{let t=e>>>0;return()=>{t=t+0x6d2b79f5>>>0;let e=t;return e=Math.imul(e^e>>>15,e|1),e^=e+Math.imul(e^e>>>7,e|61),((e^e>>>14)>>>0)/4294967296}},F=(e,t,n)=>{let r=e.createShader(t);return r?(e.shaderSource(r,n),e.compileShader(r),e.getShaderParameter(r,e.COMPILE_STATUS)?r:(e.deleteShader(r),null)):null},I=(e,t,n,r)=>{let i=F(e,e.VERTEX_SHADER,t),a=F(e,e.FRAGMENT_SHADER,n),o=e.createProgram();if(!i||!a||!o)return null;if(e.attachShader(o,i),e.attachShader(o,a),r.forEach((t,n)=>e.bindAttribLocation(o,n,t)),e.linkProgram(o),e.deleteShader(i),e.deleteShader(a),!e.getProgramParameter(o,e.LINK_STATUS))return e.deleteProgram(o),null;let s={},c=e.getProgramParameter(o,e.ACTIVE_UNIFORMS);for(let t=0;t<c;t++){let n=e.getActiveUniform(o,t);n&&(s[n.name]=e.getUniformLocation(o,n.name))}return{program:o,uniforms:s}},L=(e,t)=>{let n=e()*E,r=t?.94:.2+e()*.68,i=t?n+Math.PI+(e()-.5)*1.6:e()*E;return{x:Math.sin(n)*r,y:Math.cos(n)*r,heading:i,velocity:.012+e()*.03,turn:(e()-.5)*.18}};function R({color:e=`#3ef09a`,backgroundColor:t=`transparent`,mode:n=`sweep`,speed:r=1,trail:i=.35,scale:a=.9,ringCount:o=6,spokeCount:s=12,ticks:c=!0,targets:l=6,clutter:u=.35,glow:d=1,brightness:f=1,gridOpacity:p=1,lineWidth:m=1,tilt:h=0,centerX:g=.5,centerY:b=.5,mouseInteraction:F=!0,intro:R=!0,grain:z=.03,fade:B=0,opacity:V=1,lightMode:H=!1,paused:U=!1,dpr:W,className:G=``,...K}){let te=(0,_.useRef)(null),ne=(0,_.useRef)(null),q=(0,_.useRef)(null),J={color:String(e),backgroundColor:String(t),mode:n===`pulse`?`pulse`:`sweep`,speed:r,trail:N(i,.02,1),scale:Math.max(.05,a),ringCount:Math.round(N(o,1,24)),spokeCount:Math.round(N(s,0,72)),ticks:c,targets:Math.round(N(l,0,D)),clutter:N(u,0,1),glow:Math.max(0,d),brightness:Math.max(0,f),gridOpacity:N(p,0,2),lineWidth:N(m,.25,4),tilt:N(h,0,80)*Math.PI/180,centerX:g,centerY:b,mouseInteraction:F,intro:R,grain:Math.max(0,z),fade:N(B,0,1),opacity:N(V,0,1),lightMode:H,paused:U,dpr:W},Y=(0,_.useRef)(J);return Y.current=J,(0,_.useEffect)(()=>{let e=te.current,t=ne.current,n=t?.getContext(`webgl2`,{alpha:!0,premultipliedAlpha:!0,antialias:!1,depth:!1,stencil:!1});if(!e||!t||!n)return;let r=!!n.getExtension(`EXT_color_buffer_float`),i=r?1:.25,a={scene:I(n,y,x,[`aPosition`]),sprite:I(n,S,ee,[`aCorner`,`aSprite`,`aStyle`]),down:I(n,y,C,[`aPosition`]),up:I(n,y,w,[`aPosition`]),composite:I(n,y,T,[`aPosition`])};if(Object.values(a).some(e=>!e))return;let o=n.createBuffer(),s=n.createVertexArray();n.bindVertexArray(s),n.bindBuffer(n.ARRAY_BUFFER,o),n.bufferData(n.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),n.STATIC_DRAW),n.enableVertexAttribArray(0),n.vertexAttribPointer(0,2,n.FLOAT,!1,0,0);let c=n.createBuffer(),l=n.createBuffer(),u=n.createVertexArray();n.bindVertexArray(u),n.bindBuffer(n.ARRAY_BUFFER,c),n.bufferData(n.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),n.STATIC_DRAW),n.enableVertexAttribArray(0),n.vertexAttribPointer(0,2,n.FLOAT,!1,0,0),n.bindBuffer(n.ARRAY_BUFFER,l);for(let e=1;e<=2;e++)n.enableVertexAttribArray(e),n.vertexAttribPointer(e,4,n.FLOAT,!1,32,(e-1)*16),n.vertexAttribDivisor(e,1);n.bindVertexArray(null);let d=()=>({texture:n.createTexture(),framebuffer:n.createFramebuffer(),width:0,height:0}),f=(e,t,i)=>{(e.width!==t||e.height!==i)&&(e.width=t,e.height=i,n.bindTexture(n.TEXTURE_2D,e.texture),r?n.texImage2D(n.TEXTURE_2D,0,n.RGBA16F,t,i,0,n.RGBA,n.HALF_FLOAT,null):n.texImage2D(n.TEXTURE_2D,0,n.RGBA,t,i,0,n.RGBA,n.UNSIGNED_BYTE,null),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MIN_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MAG_FILTER,n.LINEAR),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_S,n.CLAMP_TO_EDGE),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_WRAP_T,n.CLAMP_TO_EDGE),n.bindFramebuffer(n.FRAMEBUFFER,e.framebuffer),n.framebufferTexture2D(n.FRAMEBUFFER,n.COLOR_ATTACHMENT0,n.TEXTURE_2D,e.texture,0))},p=d(),m=Array.from({length:6},d),h=Array.from({length:M},d),g=document.createElement(`canvas`).getContext(`2d`,{willReadFrequently:!0}),_=window.matchMedia?.(`(prefers-reduced-motion: reduce)`).matches??!1,v=new Map,b=e=>{let t=v.get(e);if(t)return t;let n=[1,1,1,1];if(g){g.clearRect(0,0,1,1),g.fillStyle=`rgba(0, 0, 0, 0)`,g.fillStyle=e,g.fillRect(0,0,1,1);let[t,r,i,a]=g.getImageData(0,0,1,1).data;n=a?[t/a,r/a,i/a,a/255]:[0,0,0,0]}return v.set(e,n),n},F=e=>b(e).slice(0,3).map(e=>e**2.2),R=P(7919),z=Array.from({length:D},()=>({...L(R,!1),echoes:[]})),B={x:0,y:0,inside:!1,echoes:[]},V={x:0,y:0,inside:!1},H={width:1,height:1,ratio:1},U={time:0,sweep:0,swept:0,cycle:0,intro:Y.current.intro&&!_?0:1,heat:0,heatVelocity:0,heatX:0,heatY:0},W=new Float32Array(1280),G=0,K=0,J=!0,re=e=>e.scale*Math.min(H.width,H.height)/H.height,ie=e=>({distance:4/re(e),focal:k,tilt:e.tilt}),ae=(e,t,n)=>{let{distance:r,focal:i,tilt:a}=ie(e),o=(t-e.centerX*H.width)/H.height,s=(e.centerY*H.height-n)/H.height,c=Math.cos(a),l=Math.sin(a),u=o,d=i*l+s*c,f=-i*c+s*l;if(f>-1e-4)return null;let p=-r*l,m=-(r*c)/f;return[u*m,p+d*m]},oe=e=>e.mode===`pulse`?3.2:6,se=(e,t)=>{let n=t*Math.abs(e.speed),r=e.mode===`pulse`,i=r?1.15:E,a=n/oe(e)*i,o=e.speed<0&&!r?-1:1,s=U.sweep;U.swept+=a;let c=e=>{e.echoes.unshift({x:e.x,y:e.y,time:U.time}),e.echoes.length>O&&(e.echoes.length=O)},l=(e,t)=>{if(r){let n=Math.hypot(e,t),r=s,o=s+a;return n>r&&n<=o||o>i&&n<=o-i}let n=(o*(Math.atan2(e,t)-s)%E+E)%E;return n>0&&n<=a};for(let t=0;t<e.targets;t++){let e=z[t];e.heading+=e.turn*n,e.x+=Math.sin(e.heading)*e.velocity*n,e.y+=Math.cos(e.heading)*e.velocity*n,Math.hypot(e.x,e.y)>.96&&Object.assign(e,L(R,!0)),l(e.x,e.y)&&c(e)}for(B.inside&&l(B.x,B.y)&&c(B),U.sweep+=o*a;U.sweep>=i;)U.sweep-=i,U.cycle+=1;for(;U.sweep<0;)U.sweep+=i,U.cycle+=1},ce=e=>{let t=2/(re(e)*H.height),n=oe(e)/Math.max(Math.abs(e.speed),.05)*1.1,r=0,i=(e,t,n,i,a,o,s)=>{r*8+8>W.length||(W.set([e,t,n,i,a,o,0,s],r*8),r++)},a=(e,r)=>{e.echoes.forEach((e,a)=>{let o=U.time-e.time,s=Math.exp(-o/n)*(a===0?1:.8);if(s<.01)return;let c=-Math.atan2(e.x,e.y);if(i(e.x,e.y,t*(a===0?3.4:2.4),0,s*r*2.2,a===0?1:.3,c),a===0&&o<1.4){let n=o/1.4,a=1-(1-n)**3;i(e.x,e.y,t*(4+26*a),1,(1-n)*(1-n)*r*1.4,0,0)}})};for(let t=0;t<e.targets;t++)a(z[t],1);return a(B,1.3),r},X=(e,t,r,i)=>{n.bindFramebuffer(n.FRAMEBUFFER,t?t.framebuffer:null),n.viewport(0,0,r,i),n.useProgram(e.program),n.drawArrays(n.TRIANGLES,0,3)},Z=(e,t,r,i)=>{n.activeTexture(n.TEXTURE0+r),n.bindTexture(n.TEXTURE_2D,i),n.uniform1i(e.uniforms[t],r)},le=(e,r)=>{let i=e.uniforms,{distance:a,focal:o,tilt:s}=ie(r);n.uniform2f(i.uResolution,t.width,t.height),n.uniform2f(i.uCenter,r.centerX*t.width,(1-r.centerY)*t.height),n.uniform1f(i.uViewHeight,t.height),n.uniform1f(i.uFocal,o),n.uniform1f(i.uDistance,a),n.uniform1f(i.uTilt,s)},ue=()=>{let e=Y.current,o=F(e.color),c=U.intro;f(p,t.width,t.height);let d=a.scene,g=d.uniforms;n.useProgram(d.program),le(d,e),n.uniform1f(g.uMode,+(e.mode===`pulse`)),n.uniform1f(g.uSweep,U.sweep),n.uniform1f(g.uSwept,Math.min(U.swept,E+1)),n.uniform1f(g.uDirection,e.speed<0&&e.mode!==`pulse`?-1:1),n.uniform1f(g.uCycle,U.cycle),n.uniform1f(g.uTrail,e.mode===`pulse`?e.trail*.22:e.trail*E*.5),n.uniform1f(g.uRings,e.ringCount),n.uniform1f(g.uSpokes,e.spokeCount),n.uniform1f(g.uTicks,+!!e.ticks),n.uniform1f(g.uGrid,e.gridOpacity),n.uniform1f(g.uLine,e.lineWidth*H.ratio),n.uniform1f(g.uClutter,e.clutter*(e.lightMode?.6:1)),n.uniform1f(g.uTime,U.time),n.uniform3fv(g.uAccent,o),n.uniform3f(g.uHeat,U.heatX,U.heatY,U.heat),n.uniform1f(g.uIntro,c),n.uniform1f(g.uRange,i),n.uniform1f(g.uPixel,H.ratio),n.bindVertexArray(s),X(d,p,t.width,t.height);let _=ce(e);if(_>0){let t=a.sprite;n.useProgram(t.program),le(t,e),n.uniform3fv(t.uniforms.uAccent,o),n.uniform1f(t.uniforms.uRange,i*Math.min(1,c*2)),n.enable(n.BLEND),n.blendFunc(n.ONE,n.ONE),n.bindVertexArray(u),n.bindBuffer(n.ARRAY_BUFFER,l),n.bufferData(n.ARRAY_BUFFER,W.subarray(0,_*8),n.DYNAMIC_DRAW),n.drawArraysInstanced(n.TRIANGLE_STRIP,0,4,_),n.disable(n.BLEND)}n.bindVertexArray(s);let v=p;for(let e=0;r&&e<=M;e++){let t=m[e],r=e===0?Math.round(H.width/2):v.width>>1,i=e===0?Math.round(H.height/2):v.height>>1;f(t,Math.max(1,r),Math.max(1,i)),n.useProgram(a.down.program),n.uniform2f(a.down.uniforms.uTexel,1/v.width,1/v.height),n.uniform2f(a.down.uniforms.uTarget,t.width,t.height),Z(a.down,`uSource`,0,v.texture),X(a.down,t,t.width,t.height),v=t}for(let e=4;r&&e>=0;e--){let t=e===4?m[M]:h[e+1],r=h[e];f(r,m[e].width,m[e].height),n.useProgram(a.up.program),n.uniform2f(a.up.uniforms.uTexel,1/t.width,1/t.height),n.uniform2f(a.up.uniforms.uTarget,r.width,r.height),Z(a.up,`uSource`,0,t.texture),Z(a.up,`uBase`,1,m[e].texture),X(a.up,r,r.width,r.height)}let y=a.composite,x=y.uniforms;n.useProgram(y.program),n.uniform2f(x.uResolution,t.width,t.height),n.uniform1f(x.uExposure,1.5*e.brightness/i),n.uniform1f(x.uGlow,r?e.glow:0),n.uniform1f(x.uGrain,e.grain),n.uniform1f(x.uFade,e.fade),n.uniform1f(x.uOpacity,e.opacity),n.uniform1f(x.uTime,U.time%1e3),n.uniform1f(x.uLightMode,+!!e.lightMode);let S=b(e.backgroundColor);n.uniform4f(x.uBackground,S[0],S[1],S[2],S[3]),Z(y,`uScene`,0,p.texture),Z(y,`uBloom`,1,h[0].texture),X(y,null,t.width,t.height)},de=e=>{if(G=0,!J||document.hidden)return;let t=Y.current,n=K?Math.min(.05,(e-K)/1e3):1/60;K=e;let r=!t.paused&&!_;!t.intro||_?U.intro=1:U.intro<1&&(U.intro=Math.min(1,U.intro+n/A));let i=t.mouseInteraction&&V.inside&&!_?ae(t,V.x,V.y):null;B.inside=!!i&&Math.hypot(i[0],i[1])<.98,i&&(B.x=i[0],B.y=i[1],U.heatX+=(i[0]-U.heatX)*(1-Math.exp(-n*10)),U.heatY+=(i[1]-U.heatY)*(1-Math.exp(-n*10)));let a=+!!B.inside;if(U.heatVelocity+=(120*(a-U.heat)-19*U.heatVelocity)*n,U.heat=N(U.heat+U.heatVelocity*n,0,1.2),r){U.time+=n;let e=.25+.75*N((U.intro-.35)/.65,0,1);se(t,n*e)}ue();let o=U.intro<1||U.heat>.001||Math.abs(U.heatVelocity)>.001;r||o?G=requestAnimationFrame(de):K=0},Q=()=>{!G&&J&&!document.hidden&&(G=requestAnimationFrame(de))},$=()=>{let n=Y.current,r=Math.max(1,e.clientWidth),i=Math.max(1,e.clientHeight),a=Math.min(n.dpr||window.devicePixelRatio||1,2),o=Math.max(r,i)*a,s=o>j?a*j/o:a;H.width=r,H.height=i,H.ratio=s,t.width=Math.max(1,Math.round(r*s)),t.height=Math.max(1,Math.round(i*s)),ue(),Q()},fe=t=>{let n=e.getBoundingClientRect();V.x=t.clientX-n.left,V.y=t.clientY-n.top,V.inside=V.x>=0&&V.y>=0&&V.x<=n.width&&V.y<=n.height,Q()},pe=()=>{V.inside=!1,Q()},me=()=>{K=0,Q()},he=new ResizeObserver($);he.observe(e);let ge=new IntersectionObserver(e=>{J=e.some(e=>e.isIntersecting),J&&(K=0,Q())});ge.observe(e),window.addEventListener(`pointermove`,fe,{passive:!0}),document.documentElement.addEventListener(`pointerleave`,pe),document.addEventListener(`visibilitychange`,me),$();let _e=Y.current.dpr;return q.current=()=>{Y.current.dpr===_e?(G||ue(),Q()):(_e=Y.current.dpr,$())},()=>{cancelAnimationFrame(G),q.current=null,he.disconnect(),ge.disconnect(),window.removeEventListener(`pointermove`,fe),document.documentElement.removeEventListener(`pointerleave`,pe),document.removeEventListener(`visibilitychange`,me);for(let e of[p,...m,...h])n.deleteTexture(e.texture),n.deleteFramebuffer(e.framebuffer);for(let e of Object.values(a))n.deleteProgram(e.program);n.deleteBuffer(o),n.deleteBuffer(c),n.deleteBuffer(l),n.deleteVertexArray(s),n.deleteVertexArray(u),t.isConnected||n.getExtension(`WEBGL_lose_context`)?.loseContext()}},[]),(0,_.useEffect)(()=>{q.current?.()}),(0,v.jsx)(`div`,{ref:te,className:`radar-container${G?` ${G}`:``}`,...K,children:(0,v.jsx)(`canvas`,{ref:ne,className:`radar-canvas`,"aria-hidden":`true`})})}var z=[{key:`clean`,label:`Clean`,note:`a perfect altimeter`},{key:`sigma10`,label:`Noise σ 10 m`,note:`random error on every sample`},{key:`keep25`,label:`25 % of samples`,note:`three in four readings lost`},{key:`bias20`,label:`Altitude bias`,note:`barometric offset, 20 m std`},{key:`drift20`,label:`Drift`,note:`error growing along the track`},{key:`combined`,label:`Everything`,note:`noise, gaps, bias and drift`}],B=[0,1700,3400],V=8500,H=e=>e<1e3?`${Math.round(e)} m`:`${(e/1e3).toFixed(1)} km`;function U(){let{data:d}=c(),h=u(),[g,y]=(0,_.useState)(null),[b,x]=(0,_.useState)(null),[S,ee]=(0,_.useState)(`combined`),[C,w]=(0,_.useState)(null),[T,E]=(0,_.useState)({}),[D,O]=(0,_.useState)(!1),k=(0,_.useRef)([]),A=(0,_.useRef)(0);(0,_.useEffect)(()=>{d&&l(d).then(y)},[d]),(0,_.useEffect)(()=>{n(`/api/queries?split=test`).then(x).catch(()=>x(null))},[]),(0,_.useEffect)(()=>()=>k.current.forEach(clearTimeout),[]);let j=(0,_.useCallback)(async e=>{if(!b)return;k.current.forEach(clearTimeout),k.current=[];let t=++A.current,n=Math.floor(Math.random()*b.xy.length);w({index:n,condition:e,m:null,step:0});try{let r=await s({split:`test`,index:n,condition:e,maps:[]});if(t!==A.current)return;w({index:n,condition:e,m:r,step:0}),k.current.push(window.setTimeout(()=>t===A.current&&w(e=>e&&{...e,step:1}),B[1])),k.current.push(window.setTimeout(()=>{t===A.current&&(w(e=>e&&{...e,step:2}),E(e=>{let t={...e};for(let[e,n]of Object.entries(r.results)){let r=t[e]??{hits:0,n:0,err:[]};t[e]={hits:r.hits+ +!!n.hit,n:r.n+1,err:[...r.err,n.error_m]}}return t}))},B[2]))}catch(r){t===A.current&&w({index:n,condition:e,m:null,step:0,error:r instanceof Error?r.message:`request failed`})}},[b]);(0,_.useEffect)(()=>{if(!D)return;j(S);let e=window.setInterval(()=>j(S),V);return()=>clearInterval(e)},[D,S,j]);let M=C?.m,N=C&&b?[b.xy[C.index][0]/30,b.xy[C.index][1]/30]:null,P=M?Object.entries(M.results).sort((e,t)=>e[1].error_m-t[1].error_m):[],F=M&&C.step>=2?[{key:`truth`,row:M.true_xy[0]/30,col:M.true_xy[1]/30,color:`#121417`,size:1.25},...P.map(([t,n])=>({key:t,row:n.top[0].xy[0]/30,col:n.top[0].xy[1]/30,color:e(t)}))]:[],I=(()=>{if(!N)return{focus:null,zoom:1};if(F.length===0)return{focus:[N[0]+30,N[1]+30],zoom:1};let e=F.map(e=>e.row),t=F.map(e=>e.col),[n,r,i,a]=[Math.min(...e),Math.max(...e),Math.min(...t),Math.max(...t)],o=Math.max(r-n,a-i)*30/1e3;return{focus:[(n+r)/2,(i+a)/2],zoom:Math.min(3.6,Math.max(1,o/9))}})(),L=Math.max(0,...Object.values(T).map(e=>e.n)),U=t.map(e=>e.key).filter(e=>T[e]).sort((e,t)=>T[t].hits/T[t].n-T[e].hits/T[e].n),W=a(Object.keys(T)),G=z.find(e=>e.key===S);return(0,v.jsxs)(`div`,{className:`home demo-page`,children:[(0,v.jsx)(`div`,{className:`home-canvas`,children:d&&g&&(0,v.jsx)(_.Suspense,{fallback:null,children:(0,v.jsx)(f,{meta:d,hm:g,mode:`3d`,showBlocks:!0,selected:N&&b?{start:N,heading:b.heading[C.index]}:null,pins:F,focus:I.focus,zoom:I.zoom})})}),(0,v.jsxs)(`aside`,{className:`demo-panel fade-in`,children:[(0,v.jsx)(`div`,{className:`label`,children:`Live demonstration`}),(0,v.jsx)(`h1`,{className:`demo-title`,children:`Find the aircraft`}),(0,v.jsx)(`p`,{className:`small muted`,style:{margin:`6px 0 16px`},children:`An unseen test flight is picked at random. Its altimeter measurement is corrupted, then every method searches all 295,704 reference profiles of the test area. Pins show each guess; black marks the true position.`}),(0,v.jsx)(`div`,{className:`label`,style:{marginBottom:8},children:`Measurement`}),(0,v.jsx)(`div`,{className:`scen`,children:z.map(e=>(0,v.jsx)(`button`,{"aria-pressed":S===e.key,onClick:()=>ee(e.key),children:e.label},e.key))}),(0,v.jsx)(`p`,{className:`small muted`,style:{margin:`8px 0 16px`},children:G.note}),(0,v.jsxs)(`div`,{style:{display:`flex`,gap:8},children:[(0,v.jsx)(`button`,{className:`btn accent`,style:{flex:1},disabled:!b||!g,onClick:()=>{O(!1),j(S)},children:C?`Fly another`:`▶ Fly`}),(0,v.jsx)(`button`,{className:`btn ${D?``:`ghost`}`,disabled:!b||!g,onClick:()=>O(e=>!e),children:D?`❚❚ Stop tour`:`Auto-tour`})]}),!b&&(0,v.jsx)(`p`,{className:`notice`,style:{marginTop:12},children:`Waiting for the matching server…`}),L>0&&(0,v.jsxs)(`div`,{className:`board`,children:[(0,v.jsxs)(`div`,{className:`board-head`,children:[(0,v.jsx)(`span`,{className:`label`,children:`Scoreboard`}),(0,v.jsxs)(`span`,{className:`small muted`,children:[L,` flight`,L===1?``:`s`,` this session`]})]}),U.map(t=>{let n=T[t],i=[...n.err].sort((e,t)=>e-t)[Math.floor(n.err.length/2)];return(0,v.jsxs)(`div`,{className:`board-row ${t===W?`star`:``}`,children:[(0,v.jsxs)(`span`,{className:`name`,children:[(0,v.jsx)(`i`,{style:{background:e(t)}}),r(t).replace(`Normalised cross-correlation`,`NCC`).replace(` + altitude`,` + alt.`).replace(` + re-rank`,` + RR`)]}),(0,v.jsx)(`span`,{className:`bar`,children:(0,v.jsx)(`span`,{style:{width:`${n.hits/n.n*100}%`,background:e(t)}})}),(0,v.jsxs)(`span`,{className:`mono`,children:[n.hits,`/`,n.n]}),(0,v.jsx)(`span`,{className:`mono muted`,children:H(i)})]},t)}),(0,v.jsx)(`button`,{className:`btn ghost small`,style:{marginTop:8},onClick:()=>E({}),children:`Reset scoreboard`})]})]}),C&&(0,v.jsxs)(`div`,{className:`profile-dock demo-dock fade-in`,children:[(0,v.jsxs)(`div`,{className:`head`,children:[(0,v.jsxs)(`div`,{children:[(0,v.jsxs)(`div`,{className:`t`,children:[`Flight #`,C.index,` · `,z.find(e=>e.key===C.condition)?.label]}),(0,v.jsx)(`div`,{className:`s`,children:C.error?`Matching failed: ${C.error}`:M?C.step===0?`Flying to ${d?p(i(d,N[0],N[1])):``}, heading ${o[M.true_heading]} — ${M.terrain} terrain.`:C.step===1?`The measured profile (orange) differs from the true ground (grey).`:`${P.filter(([,e])=>e.hit).length} of ${P.length} methods located it within 150 m.`:`Contacting the matching server…`})]}),!C.error&&(!M||C.step<2)&&(0,v.jsx)(`div`,{className:`demo-radar`,children:(0,v.jsx)(R,{color:`#2a45c9`,backgroundColor:`#f4f6ff`,speed:1.6,ringCount:3,spokeCount:8,targets:3,clutter:.15,mouseInteraction:!1,grain:0})})]}),M&&C.step>=1&&(0,v.jsx)(m,{height:110,compact:!0,animateKey:`d-${C.index}-${C.condition}`,series:[{key:`c`,label:`True ground`,values:M.clean,color:`#121417`,width:1.2,opacity:.5},{key:`q`,label:`Measured`,values:M.query,color:`#f0612e`,width:1.7}]}),M&&C.step>=2&&(0,v.jsx)(`div`,{className:`demo-results`,children:P.map(([t,n],i)=>(0,v.jsxs)(`div`,{className:`demo-row`,style:{animationDelay:`${i*140}ms`},children:[(0,v.jsx)(`span`,{className:`dot`,style:{background:e(t)}}),(0,v.jsx)(`span`,{className:`name`,children:r(t)}),(0,v.jsx)(`span`,{className:`mono ${n.hit?`hit`:`miss`}`,children:n.hit?`located`:`missed`}),(0,v.jsx)(`span`,{className:`mono err`,children:H(n.error_m)})]},t))}),!M&&!C.error&&(0,v.jsx)(`div`,{className:`skeleton`,style:{height:110,margin:`10px 0`}}),M&&(0,v.jsx)(`div`,{style:{display:`flex`,justifyContent:`flex-end`,padding:`8px 0`},children:(0,v.jsx)(`button`,{className:`btn ghost small`,onClick:()=>h(`/match?index=${C.index}&condition=${C.condition}`),children:`Inspect in the matching lab →`})})]}),!g&&(0,v.jsx)(`div`,{className:`hint`,children:`Loading terrain…`})]})}export{U as default};