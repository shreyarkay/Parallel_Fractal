import{cn as e,rn as t,sn as n}from"./index-DFy0BzSN.js";var r=e(n(),1),i=t(),a=.32,o=9,s=.05,c=160,l=1.7,u=.45,d=2.8,f=4,p=4,m=256,h=48,ee=2e5,te=[-.81,.58,-.02],g={forward:[0,1],backward:[0,-1],left:[-1,0],right:[1,0]},_=[`lift`,`trace`,`light`],v={plus:0,dots:1},ne=1.25,y=`
precision highp float;
precision highp int;

uniform float uFrequency;
uniform vec2 uMorph;
uniform sampler2D uSculpt;
uniform float uSculptOn;
uniform vec4 uPulses[${f}];
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec3 uNear;

uint lattice(ivec2 p) {
  uvec2 q = uvec2(p + 1073741824);
  uint h = q.x * 2654435761u + q.y * 2246822519u;
  h = (h ^ (h >> 15u)) * 739982445u;
  h = (h ^ (h >> 12u)) * 695872825u;
  return h ^ (h >> 15u);
}

float corner(ivec2 c, vec2 f) {
  uint h = lattice(c);
  vec2 g = vec2(float(h & 65535u), float(h >> 16u)) / 32767.5 - 1.0;
  return dot(g, f);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  ivec2 c = ivec2(i);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = corner(c, f);
  float b = corner(c + ivec2(1, 0), f - vec2(1.0, 0.0));
  float d = corner(c + ivec2(0, 1), f - vec2(0.0, 1.0));
  float e = corner(c + ivec2(1, 1), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
}

vec2 octave(vec2 p, vec2 shift) {
  return vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y) + shift;
}

float relief(vec2 t) {
  vec2 p = t * uFrequency;
  vec2 w = vec2(noise(p * 0.42 + uMorph), noise(p * 0.42 - uMorph.yx + vec2(5.2, 1.3)));
  p += w * 0.8;
  float n = noise(p) * 0.55;
  p = octave(p, vec2(7.1, 3.7));
  n += noise(p) * 0.15;
  p = octave(p, vec2(1.9, 8.3));
  n += noise(p) * 0.04;
  float s = log(1.0 + exp(7.0 * (3.0 * n + 0.05))) / 7.0;
  return s * s * 1.4 + 0.1 * n;
}

float swell(vec2 t) {
  float lift = 0.0;
  for (int i = 0; i < ${f}; i++) {
    vec4 p = uPulses[i];
    if (p.w <= 0.0) continue;
    float x = (length(t - p.xy) - p.z) / (0.28 + p.z * 0.05);
    lift += exp(-x * x) * p.w;
  }
  return lift;
}

vec4 sculpted(vec2 t) {
  return uSculptOn > 0.5 ? textureLod(uSculpt, t / ${h}.0, 0.0) : vec4(0.0);
}

float settle(vec2 world) {
  float depth = dot(vec3(world.x, 0.0, world.y) - uEye, uForward);
  float x = clamp((depth - uNear.x) / max(uNear.y - uNear.x, 1e-3), 0.0, 1.0);
  return mix(uNear.z, 1.0, x * x * x * (x * (x * 6.0 - 15.0) + 10.0));
}
`,b=`#version 300 es
${y}
uniform ivec2 uBase;
uniform float uCell;
uniform float uDetail;
layout(location = 0) out vec4 outField;
layout(location = 1) out vec4 outHeight;

void main() {
  vec2 t = vec2(uBase + ivec2(gl_FragCoord.xy)) * uCell;
  vec4 carved = sculpted(t);
  float ring = swell(t);
  float ground = relief(t) + carved.r + ring * 0.14;
  vec2 dp = t * uFrequency * 5.0 + vec2(13.1, 4.7);
  float fine = noise(dp) * 0.6 + noise(octave(dp, vec2(2.3, 6.1))) * 0.3;
  outField = vec4(carved.g, ring, ground, carved.r);
  outHeight = vec4(ground + uDetail * 0.1 * fine, 0.0, 0.0, 1.0);
}`,re=e=>`#version 300 es
#define BAKED ${+!!e}
${y}
uniform sampler2D uField;
uniform ivec2 uOrigin;
uniform ivec2 uCamCell;
uniform vec2 uCamFrac;
uniform float uCell;
uniform int uStride;
uniform float uHeight;
uniform mat4 uViewProj;
out vec2 vTexel;
out vec2 vTerrain;
out float vDepth;
out float vLift;
out vec3 vNormal;

float ground(vec2 t) {
  return relief(t) + swell(t) * 0.14;
}

void main() {
  ivec2 step = ivec2(gl_VertexID >> 1, gl_InstanceID + (gl_VertexID & 1)) * uStride;
  ivec2 local = uOrigin + step;
  vec2 terrain = vec2(local + uCamCell) * uCell;
  vec2 world = vec2(local) * uCell - uCamFrac;
  float k = settle(world);
#if BAKED
  ivec2 texel = step + 2;
  vec4 c = texelFetch(uField, texel, 0);
  vec4 l = texelFetch(uField, texel - ivec2(1, 0), 0);
  vec4 r = texelFetch(uField, texel + ivec2(1, 0), 0);
  vec4 d = texelFetch(uField, texel - ivec2(0, 1), 0);
  vec4 u = texelFetch(uField, texel + ivec2(0, 1), 0);
  float h = (c.b - c.a) * k + c.a;
  float dx = (l.b - l.a - r.b + r.a) * k + l.a - r.a;
  float dz = (d.b - d.a - u.b + u.a) * k + d.a - u.a;
  vNormal = vec3(dx * uHeight / (2.0 * uCell), 1.0, dz * uHeight / (2.0 * uCell));
  vTexel = vec2(texel) + 0.5;
#else
  float h = ground(terrain) * k;
  float hx = ground(terrain + vec2(0.04, 0.0)) * k;
  float hz = ground(terrain + vec2(0.0, 0.04)) * k;
  vNormal = vec3((h - hx) * uHeight / 0.04, 1.0, (h - hz) * uHeight / 0.04);
  vTexel = vec2(0.0);
#endif
  vec4 clip = uViewProj * vec4(world.x, h * uHeight, world.y, 1.0);
  gl_Position = clip;
  vTerrain = terrain;
  vDepth = clip.w;
  vLift = h * uHeight;
}`,x=e=>`#version 300 es
#define BAKED ${+!!e}
${y}
uniform sampler2D uField;
uniform highp sampler2D uHeightField;
uniform float uDetail;
uniform float uLines;
uniform float uLineWidth;
uniform float uMajor;
uniform vec3 uColor;
uniform float uBrightness;
uniform vec2 uFade;
uniform vec3 uFocus;
uniform vec4 uHeat;
uniform vec4 uLamp;
uniform vec4 uTrace;
uniform vec3 uSun;
uniform float uRefDepth;
uniform float uReveal;
uniform float uLightMode;
uniform float uOpacity;
uniform vec4 uGlitch[3];
uniform float uGlitchSeed;
uniform float uPixel;
in vec2 vTexel;
in vec2 vTerrain;
in float vDepth;
in float vLift;
in vec3 vNormal;
out vec4 outColor;

float smoother(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}

float stroke(float dist, float width, float soft, float density, float crowd) {
  float cover = max(0.0, min(min(width, soft), 0.5 * (width + soft) - dist)) / soft;
  return mix(cover, min(width * density, 1.0) * 0.6, crowd);
}

float sampleHeight(vec2 coord, out vec2 slope) {
  vec2 u = coord - 0.5;
  vec2 i = floor(u + 0.5);
  vec2 f = u - i;
  vec3 wx = vec3(0.5 * (0.5 - f.x) * (0.5 - f.x), 0.75 - f.x * f.x, 0.5 * (0.5 + f.x) * (0.5 + f.x));
  vec3 wy = vec3(0.5 * (0.5 - f.y) * (0.5 - f.y), 0.75 - f.y * f.y, 0.5 * (0.5 + f.y) * (0.5 + f.y));
  vec3 dx = vec3(f.x - 0.5, -2.0 * f.x, 0.5 + f.x);
  vec3 dy = vec3(f.y - 0.5, -2.0 * f.y, 0.5 + f.y);
  ivec2 base = ivec2(i) - 1;
  float total = 0.0;
  slope = vec2(0.0);
  for (int y = 0; y < 3; y++) {
    float a = texelFetch(uHeightField, base + ivec2(0, y), 0).r;
    float b = texelFetch(uHeightField, base + ivec2(1, y), 0).r;
    float c = texelFetch(uHeightField, base + ivec2(2, y), 0).r;
    float row = a * wx.x + b * wx.y + c * wx.z;
    total += row * wy[y];
    slope += vec2((a * dx.x + b * dx.y + c * dx.z) * wy[y], row * dy[y]);
  }
  return total;
}

void main() {
  float py = gl_FragCoord.y / uPixel;
  float shift = 0.0;
  float split = 0.0;
  for (int i = 0; i < 3; i++) {
    if (py >= uGlitch[i].x && py < uGlitch[i].y) {
      shift = uGlitch[i].z * uPixel;
      split = uGlitch[i].w * uPixel;
    }
  }
  vec2 spot = vTerrain - dFdx(vTerrain) * shift;
#if BAKED
  vec2 ex = dFdx(vTexel);
  vec2 ey = dFdy(vTexel);
  vec2 coord = vTexel - ex * shift;
  vec2 slope;
  float h = sampleHeight(coord, slope);
  vec4 field = texture(uField, coord / vec2(textureSize(uField, 0)));
  float trail = field.r;
  float ring = field.g;
  float gx = dot(slope, ex) * uLines;
  float gy = dot(slope, ey) * uLines;
#else
  vec2 dp = spot * uFrequency * 5.0 + vec2(13.1, 4.7);
  float ring = swell(spot);
  float h = relief(spot) + ring * 0.14 + uDetail * 0.1 * (noise(dp) * 0.6 + noise(octave(dp, vec2(2.3, 6.1))) * 0.3);
  float trail = 0.0;
  float gx = dFdx(h) * uLines;
  float gy = dFdy(h) * uLines;
#endif

  float lc = h * uLines + 0.5;
  float density = max(sqrt(gx * gx + gy * gy), 1e-5);
  float dist = abs(fract(lc + 0.5) - 0.5) / density;
  float major = uMajor * (1.0 - step(0.5, mod(floor(lc + 0.5), 5.0)));

  vec2 hd = spot - uHeat.xy;
  float heat = exp(-dot(hd, hd) / (uHeat.z * uHeat.z)) * uHeat.w + trail * 0.6;
  float energy = heat + ring;

  float depth = max(vDepth, 0.01);
  float persp = clamp(sqrt(uRefDepth / depth), 0.6, 1.6);
  float width = uLineWidth * persp * (1.0 + 0.6 * major) * (1.0 + 0.45 * min(energy, 1.5));
  float soft = 1.0 + min(uFocus.y * abs(1.0 - uFocus.x / depth), uFocus.z);
  float crowd = smoothstep(0.3, 0.75, density * max(width, soft));
  float cover = stroke(dist, width, soft, density, crowd);
  vec3 cover3 = vec3(cover);
  if (split > 0.0) {
    float offset = split * density;
    cover3.r = stroke(abs(fract(lc + offset + 0.5) - 0.5) / density, width, soft, density, crowd);
    cover3.b = stroke(abs(fract(lc - offset + 0.5) - 0.5) / density, width, soft, density, crowd);
    vec2 block = floor(vec2(gl_FragCoord.x / (uPixel * 26.0), py / 5.0)) + uGlitchSeed * 71.0;
    float drop = fract(sin(dot(block, vec2(12.9898, 78.233))) * 43758.5453);
    cover3 *= drop > 0.82 ? 0.1 : 1.2;
  }

  vec3 normal = normalize(vNormal);
  float sun = clamp(dot(normal, uSun), 0.0, 1.0);
  vec3 toLamp = uLamp.xyz - vec3(vTerrain.x, vLift, vTerrain.y);
  float lampDistance = length(toLamp);
  float lamp = clamp(dot(normal, toLamp / max(lampDistance, 1e-3)), 0.0, 1.0) * uLamp.w / (1.0 + lampDistance * lampDistance * 0.9);
  float level = mix(0.45, 1.05, smoothstep(0.0, 1.1, h)) * mix(0.35, 1.25, sun * sun) * (1.0 + 0.6 * major);
  level += heat * 1.4 + ring * 3.0 + lamp * 1.2;

  float fade = 1.0 - smoother((depth - uFade.x) / max(uFade.y - uFade.x, 1e-3));
  vec3 light = cover3 * level;

  if (uTrace.y > 0.0) {
    float traceWidth = uLineWidth * persp * 1.8;
    float trace = stroke(abs(h - uTrace.x) * uLines / density, traceWidth, soft, density, crowd);
    vec2 td = spot - uTrace.zw;
    light += trace * uTrace.y * mix(0.35, 1.0, exp(-dot(td, td) / 20.0)) * 2.6;
  }
  light *= fade * uBrightness * uReveal;

  if (uLightMode > 0.5) {
    float ink = (1.0 - exp(-max(max(light.r, light.g), light.b) * 1.8)) * 0.92 * uOpacity;
    outColor = vec4(uColor * ink, ink);
    return;
  }

  vec3 color = 1.0 - exp(-uColor * light * 1.8);
  float top = max(max(color.r, color.g), color.b);
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color = max(color + dither / 255.0 * step(0.002, top), 0.0);
  outColor = vec4(color, max(max(color.r, color.g), color.b)) * uOpacity;
}`,ie=`#version 300 es
${y}
uniform ivec2 uOrigin;
uniform ivec2 uCamCell;
uniform vec2 uCamFrac;
uniform float uSpacing;
uniform int uColumns;
uniform float uHeight;
uniform mat4 uViewProj;
uniform vec2 uView;
uniform float uSize;
uniform float uRefDepth;
uniform vec4 uHeat;
uniform float uTime;
uniform vec4 uGlitch[3];
uniform float uPixel;
out vec2 vCorner;
out float vSize;
out float vGlow;
out float vFrame;
out float vDepth;

void main() {
  ivec2 local = uOrigin + ivec2(gl_InstanceID % uColumns, gl_InstanceID / uColumns);
  ivec2 id = local + uCamCell;
  vec2 terrain = vec2(id) * uSpacing;
  vec2 world = vec2(local) * uSpacing - uCamFrac;
  float ring = swell(terrain);
  float h = (relief(terrain) + ring * 0.14) * settle(world) + sculpted(terrain).r;
  vec4 clip = uViewProj * vec4(world.x, h * uHeight + 0.05, world.y, 1.0);
  uint seed = lattice(id + ivec2(911, 377));
  float a = float(seed & 1023u) / 1023.0;
  float b = float((seed >> 10u) & 1023u) / 1023.0;
  vec2 hd = terrain - uHeat.xy;
  float heat = exp(-dot(hd, hd) / (uHeat.z * uHeat.z)) * uHeat.w;
  float blink = step(0.92, a) * (0.5 + 0.5 * sin(uTime * (1.4 + b * 2.2) + b * 40.0));
  float size = uSize * clamp(sqrt(uRefDepth / max(clip.w, 0.01)), 0.6, 1.3) * (1.0 + 0.4 * heat + 0.35 * blink);
  float frame = max(smoothstep(0.55, 0.95, blink), smoothstep(0.3, 0.8, heat));
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 offset = corner * (size * (frame > 0.001 ? 2.6 : 1.0) + 1.5);
  float py = (clip.y / clip.w * 0.5 + 0.5) * uView.y / uPixel;
  float shift = 0.0;
  for (int i = 0; i < 3; i++) {
    if (py >= uGlitch[i].x && py < uGlitch[i].y) shift = uGlitch[i].z;
  }
  clip.xy += (offset + vec2(shift * uPixel, 0.0)) / uView * 2.0 * clip.w;
  gl_Position = clip;
  vCorner = offset;
  vSize = size;
  vFrame = frame;
  vGlow = 0.5 + 0.4 * b + blink * 0.9 + heat * 1.8 + ring * 3.0;
  vDepth = clip.w;
}`,ae=`#version 300 es
precision highp float;
uniform vec3 uColor;
uniform vec2 uFade;
uniform float uReveal;
uniform float uBrightness;
uniform float uLightMode;
uniform float uOpacity;
uniform float uStyle;
uniform float uPixel;
in vec2 vCorner;
in float vSize;
in float vGlow;
in float vFrame;
in float vDepth;
out vec4 outColor;

float smoother(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0);
}

void main() {
  vec2 a = abs(vCorner);
  float cover;
  if (uStyle < 0.5) {
    float thick = max(0.6 * uPixel, 0.5);
    float across = clamp(vSize - a.x + 0.5, 0.0, 1.0) * clamp(thick - a.y + 0.5, 0.0, 1.0);
    float down = clamp(vSize - a.y + 0.5, 0.0, 1.0) * clamp(thick - a.x + 0.5, 0.0, 1.0);
    cover = max(across, down);
  } else {
    cover = clamp(vSize * 0.42 - length(vCorner) + 0.5, 0.0, 1.0);
  }
  if (vFrame > 0.001) {
    float edge = vSize * 2.3;
    float reach = edge * 0.45;
    float line = max(0.5 * uPixel, 0.5);
    float sides = clamp(line - abs(a.x - edge) + 0.5, 0.0, 1.0) * clamp(a.y - edge + reach + 0.5, 0.0, 1.0) * clamp(edge + line - a.y + 0.5, 0.0, 1.0);
    float caps = clamp(line - abs(a.y - edge) + 0.5, 0.0, 1.0) * clamp(a.x - edge + reach + 0.5, 0.0, 1.0) * clamp(edge + line - a.x + 0.5, 0.0, 1.0);
    cover = max(cover, max(sides, caps) * vFrame * 0.8);
  }
  float fade = 1.0 - smoother((vDepth - uFade.x) / max(uFade.y - uFade.x, 1e-3));
  float light = cover * vGlow * fade * fade * uReveal * uBrightness;
  if (uLightMode > 0.5) {
    float ink = (1.0 - exp(-light * 1.8)) * 0.92 * uOpacity;
    outColor = vec4(uColor * ink, ink);
    return;
  }
  vec3 color = 1.0 - exp(-uColor * light * 1.8);
  outColor = vec4(color, max(max(color.r, color.g), color.b)) * uOpacity;
}`,S=`#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`,C=`#version 300 es
precision highp float;
uniform sampler2D uPrevious;
uniform vec4 uSegment;
uniform vec4 uBrush;
uniform vec4 uBurst;
uniform vec2 uDecay;
out vec4 outColor;

vec2 wrapped(vec2 d) {
  return d - ${h}.0 * floor(d / ${h}.0 + 0.5);
}

void main() {
  vec4 previous = texelFetch(uPrevious, ivec2(gl_FragCoord.xy), 0);
  vec2 t = gl_FragCoord.xy / ${m}.0 * ${h}.0;
  vec2 a = wrapped(t - uSegment.xy);
  vec2 ab = uSegment.zw - uSegment.xy;
  float k = clamp(dot(a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec2 d = a - ab * k;
  float g = exp(-dot(d, d) / (uBrush.x * uBrush.x)) * uBrush.w;
  float height = previous.r * uDecay.x;
  height += (uBrush.y - height) * g * uBrush.z;
  float heat = previous.g * uDecay.y;
  heat += (1.0 - heat) * g * uBrush.z;
  vec2 b = wrapped(t - uBurst.xy);
  height += uBurst.w * exp(-dot(b, b) / (uBurst.z * uBurst.z));
  outColor = vec4(height, heat, 0.0, 1.0);
}`,w=`#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTarget;
uniform vec2 uTexel;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec4 color = texture(uSource, uv - uTexel);
  color += texture(uSource, uv + uTexel);
  color += texture(uSource, uv + vec2(uTexel.x, -uTexel.y));
  color += texture(uSource, uv + vec2(-uTexel.x, uTexel.y));
  outColor = min(color * 0.25, vec4(1.0));
}`,oe=`#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTarget;
uniform vec2 uStep;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uTarget;
  vec4 color = texture(uSource, uv) * 0.181862;
  color += (texture(uSource, uv + uStep * 1.423135) + texture(uSource, uv - uStep * 1.423135)) * 0.284316;
  color += (texture(uSource, uv + uStep * 3.326702) + texture(uSource, uv - uStep * 3.326702)) * 0.106598;
  color += (texture(uSource, uv + uStep * 5.242989) + texture(uSource, uv - uStep * 5.242989)) * 0.018156;
  outColor = color;
}`,se=`#version 300 es
precision highp float;
uniform sampler2D uBloom0;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform sampler2D uBloom3;
uniform vec2 uView;
uniform float uGlow;
uniform float uLightMode;
out vec4 outColor;

void main() {
  vec2 uv = gl_FragCoord.xy / uView;
  vec4 halo = texture(uBloom0, uv) * 0.4;
  halo += texture(uBloom1, uv) * 0.3;
  halo += texture(uBloom2, uv) * 0.2;
  halo += texture(uBloom3, uv) * 0.1;
  if (uLightMode > 0.5) {
    outColor = halo * uGlow * 0.35;
    return;
  }
  vec3 color = halo.rgb * uGlow * 1.6;
  color = color / (1.0 + color);
  outColor = vec4(color, max(max(color.r, color.g), color.b));
}`,T=(e,t,n)=>Math.min(n,Math.max(t,e)),E=e=>{let t=T(e,0,1);return t*t*t*(t*(t*6-15)+10)},D=(e,t)=>{let n=Math.imul(e+0x40000000,0x9e3779b1)+Math.imul(t+0x40000000,0x85ebca77)>>>0;return n=Math.imul(n^n>>>15,739982445)>>>0,n=Math.imul(n^n>>>12,695872825)>>>0,(n^n>>>15)>>>0},O=(e,t,n,r)=>{let i=D(e,t);return((i&65535)/32767.5-1)*n+((i>>>16)/32767.5-1)*r},k=(e,t)=>{let n=Math.floor(e),r=Math.floor(t),i=e-n,a=t-r,o=i*i*i*(i*(i*6-15)+10),s=a*a*a*(a*(a*6-15)+10),c=O(n,r,i,a),l=O(n+1,r,i-1,a),u=O(n,r+1,i,a-1),d=O(n+1,r+1,i-1,a-1),f=c+(l-c)*o;return f+(u+(d-u)*o-f)*s},ce=(e,t,n,r,i)=>{let a=e*n,o=t*n,s=k(a*.42+r,o*.42+i),c=k(a*.42-i+5.2,o*.42-r+1.3);a+=s*.8,o+=c*.8;let l=k(a,o)*.55,u=1.6*a-1.2*o+7.1,d=1.2*a+1.6*o+3.7;l+=k(u,d)*.15,l+=k(1.6*u-1.2*d+1.9,1.2*u+1.6*d+8.3)*.04;let f=Math.log(1+Math.exp(7*(3*l+.05)))/7;return f*f*1.4+.1*l},le=(e,t,n)=>{let r=e*n*5+13.1,i=t*n*5+4.7;return k(r,i)*.6+k(1.6*r-1.2*i+2.3,1.2*r+1.6*i+6.1)*.3},A=(e,t,n)=>{let r=e.createShader(t);return r?(e.shaderSource(r,n),e.compileShader(r),r):null},j=(e,t,n)=>{let r=A(e,e.VERTEX_SHADER,t),i=A(e,e.FRAGMENT_SHADER,n),a=e.createProgram();return!r||!i||!a?null:(e.attachShader(a,r),e.attachShader(a,i),e.linkProgram(a),e.deleteShader(r),e.deleteShader(i),{program:a,uniforms:{}})},ue=(e,t)=>{if(!e.getProgramParameter(t.program,e.LINK_STATUS))return!1;let n=e.getProgramParameter(t.program,e.ACTIVE_UNIFORMS);for(let r=0;r<n;r++){let n=e.getActiveUniform(t.program,r);n&&(t.uniforms[n.name.replace(/\[0\]$/,``)]=e.getUniformLocation(t.program,n.name))}return!0},de=e=>{let t=String(e||`#ffffff`).replace(`#`,``).trim();(t.length===3||t.length===4)&&(t=t.slice(0,3).split(``).map(e=>e+e).join(``));let n=parseInt(t.slice(0,6),16);return Number.isNaN(n)?[1,1,1]:[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255]},fe=(e,t)=>{let n=Math.cos(t),r=[Math.sin(e)*n,-Math.sin(t),Math.cos(e)*n],i=[Math.cos(e),0,-Math.sin(e)];return{f:r,r:i,u:[r[1]*i[2]-r[2]*i[1],r[2]*i[0]-r[0]*i[2],r[0]*i[1]-r[1]*i[0]]}},pe=e=>T(.4877/e,a,.6),me=({eye:e,f:t,r:n,u:r},i,a)=>{let o=1/pe(i),c=1/-159.95,l=[n[0],r[0],-t[0],0,n[1],r[1],-t[1],0,n[2],r[2],-t[2],0,-(n[0]*e[0]+n[1]*e[1]+n[2]*e[2]),-(r[0]*e[0]+r[1]*e[1]+r[2]*e[2]),t[0]*e[0]+t[1]*e[1]+t[2]*e[2],1],u=[o/i,0,0,0,0,o,0,0,0,0,160.05*c,-1,0,0,320*s*c,0];for(let e=0;e<4;e++)for(let t=0;t<4;t++){let n=0;for(let r=0;r<4;r++)n+=u[r*4+t]*l[e*4+r];a[e*4+t]=n}return a},he=({color:e=`#4f7cff`,lineCount:t=22,lineWidth:n=1.2,majorLines:a=!0,elevation:h=1,foreground:y=.2,scale:D=1,detail:O=.35,tilt:k=32,speed:A=.25,direction:he=`forward`,morph:ge=.2,glow:_e=.6,depthOfField:ve=.4,fog:ye=.35,brightness:be=1,opacity:M=1,mouseInteraction:xe=!0,hoverEffect:N=`lift`,mouseRadius:P=1,mouseStrength:F=.6,trail:I=.3,parallax:L=.5,clickEffect:R=`pulse`,markers:z=`none`,glitch:Se=0,intro:B=!0,lightMode:V=!1,dpr:Ce,className:H=``,style:U})=>{let we=(0,r.useRef)(null),Te=(0,r.useRef)(null),Ee=(0,r.useRef)(null),De=(0,r.useRef)(0),[W,Oe]=(0,r.useState)(0),G={color:e,lineCount:T(t,2,80),lineWidth:Math.max(.2,n),majorLines:a,elevation:T(h,0,3),foreground:T(y,0,1),scale:T(D,.2,5),detail:T(O,0,1),tilt:T(k,12,90),speed:A,direction:g[he]??g.forward,morph:Math.max(0,ge),glow:Math.max(0,_e),depthOfField:T(ve,0,1),fog:T(ye,0,1),brightness:Math.max(0,be),opacity:T(M,0,1),mouseInteraction:xe,hoverEffect:_.includes(N)?N:`lift`,mouseRadius:Math.max(.1,P),mouseStrength:Math.max(0,F),trail:T(I,0,1),parallax:T(L,0,1),clickEffect:R,markers:v[z]??-1,glitch:T(Se,0,1),intro:B,lightMode:V,dpr:Ce},K=(0,r.useRef)(G);return K.current=G,(0,r.useEffect)(()=>{let e=we.current,t=Te.current,n=Math.min(K.current.dpr||window.devicePixelRatio||1,2),r=t?.getContext(`webgl2`,{alpha:!0,premultipliedAlpha:!0,antialias:n<1.5,depth:!0,stencil:!1,powerPreference:`high-performance`});if(!e||!t||!r)return;cancelAnimationFrame(De.current),De.current=0;let i=r.getExtension(`KHR_parallel_shader_compile`),a=!!r.getExtension(`EXT_color_buffer_float`),h=j(r,re(a),x(a)),g=a?j(r,S,b):null,_=a?j(r,S,C):null,v=j(r,S,w),y=j(r,S,oe),D=j(r,S,se),O=j(r,ie,ae);if(!h||!v||!y||!D||!O)return;let k=()=>[h,g,_,v,y,D,O].filter(Boolean),A=()=>!i||k().every(e=>r.getProgramParameter(e.program,i.COMPLETION_STATUS_KHR)),he=e=>!e||ue(r,e)?e:(r.deleteProgram(e.program),null),ge=()=>(g=he(g),_=he(_),[h,v,y,D,O].every(e=>ue(r,e)));if(!i&&!ge()){k().forEach(e=>r.deleteProgram(e.program));return}let _e=e=>e.preventDefault(),ve=()=>Oe(e=>e+1);t.addEventListener(`webglcontextlost`,_e),t.addEventListener(`webglcontextrestored`,ve);let ye=r.createVertexArray(),be=a?r.RGBA16F:r.RGBA8,M=(e,t,n,i)=>{let a=r.createTexture();return r.bindTexture(r.TEXTURE_2D,a),r.texStorage2D(r.TEXTURE_2D,1,n,e,t),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MIN_FILTER,r.LINEAR),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MAG_FILTER,r.LINEAR),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_S,i),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_WRAP_T,i),a},xe=()=>({texture:null,framebuffer:r.createFramebuffer(),depth:null,width:0,height:0}),N=(e,t,n,i)=>{e.texture&&e.width===t&&e.height===n||(e.texture&&r.deleteTexture(e.texture),e.texture=M(t,n,be,r.CLAMP_TO_EDGE),e.width=t,e.height=n,r.bindFramebuffer(r.FRAMEBUFFER,e.framebuffer),r.framebufferTexture2D(r.FRAMEBUFFER,r.COLOR_ATTACHMENT0,r.TEXTURE_2D,e.texture,0),i&&(e.depth||=r.createRenderbuffer(),r.bindRenderbuffer(r.RENDERBUFFER,e.depth),r.renderbufferStorage(r.RENDERBUFFER,r.DEPTH_COMPONENT24,t,n),r.framebufferRenderbuffer(r.FRAMEBUFFER,r.DEPTH_ATTACHMENT,r.RENDERBUFFER,e.depth)))},P=xe(),F=Array.from({length:p},()=>[xe(),xe()]),I=_?[0,1].map(()=>{let e=M(m,m,r.RG16F,r.REPEAT),t=r.createFramebuffer();return r.bindFramebuffer(r.FRAMEBUFFER,t),r.framebufferTexture2D(r.FRAMEBUFFER,r.COLOR_ATTACHMENT0,r.TEXTURE_2D,e,0),r.clearColor(0,0,0,0),r.clear(r.COLOR_BUFFER_BIT),{texture:e,framebuffer:t}}):null,L=M(1,1,r.RGBA8,r.REPEAT),R={texture:null,heights:null,framebuffer:r.createFramebuffer(),width:0,height:0},z=0,Se=(e,t)=>{R.texture&&e<=R.width&&t<=R.height||(R.texture&&r.deleteTexture(R.texture),R.heights&&r.deleteTexture(R.heights),R.width=Math.max(e,Math.ceil(R.width*1.25),64),R.height=Math.max(t,Math.ceil(R.height*1.25),64),R.texture=M(R.width,R.height,r.RGBA16F,r.CLAMP_TO_EDGE),R.heights=M(R.width,R.height,r.R32F,r.CLAMP_TO_EDGE),r.bindTexture(r.TEXTURE_2D,R.heights),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MIN_FILTER,r.NEAREST),r.texParameteri(r.TEXTURE_2D,r.TEXTURE_MAG_FILTER,r.NEAREST),r.bindFramebuffer(r.FRAMEBUFFER,R.framebuffer),r.framebufferTexture2D(r.FRAMEBUFFER,r.COLOR_ATTACHMENT0,r.TEXTURE_2D,R.texture,0),r.framebufferTexture2D(r.FRAMEBUFFER,r.COLOR_ATTACHMENT1,r.TEXTURE_2D,R.heights,0),r.drawBuffers([r.COLOR_ATTACHMENT0,r.COLOR_ATTACHMENT1]))},B=(e,t)=>{r.activeTexture(r.TEXTURE0+e),r.bindTexture(r.TEXTURE_2D,t)},V=window.matchMedia?.(`(prefers-reduced-motion: reduce)`).matches??!1,Ce=new Float32Array(16),H=new Float32Array(16),U=new Float32Array(12),W={until:0,next:1.5,roll:0,seed:0},G=7919,q=()=>(G=G*16807%0x7fffffff,(G-1)/0x7ffffffe),J=[],Y={x:0,y:0,inside:!1},X={width:1,height:1,ratio:1,cell:.05,cellKey:``},Z={intro:K.current.intro&&!V?0:1,rise:1,travelX:0,travelZ:0,morph:0,yaw:0,pitch:0,yawVelocity:0,pitchVelocity:0,presence:0,focus:o,hit:null,brushFrom:null,sculptLife:0,burst:null,level:0,trace:0,clock:0,tilt:K.current.tilt,elevation:K.current.elevation,scale:K.current.scale};Z.rise=E(Z.intro);let Q=0,ke=0,Ae=!0,je=0,Me=!i,Ne=!1,Pe=()=>{let e=Math.min(Z.tilt*Math.PI/180+Z.pitch,Math.PI/2-1e-4),t=fe(Z.yaw,e),n=Z.elevation*l*Z.rise*.18,r=Z.elevation*l*Z.rise*1.3+.9,i=Math.max(o,(r-n)/Math.sin(e));return{...t,distance:i,eye:[-t.f[0]*i,n-t.f[1]*i,-t.f[2]*i]}},Fe=(e,t,n)=>{let r=X.width/X.height,i=pe(r),a=[0,1,2].map(a=>e.f[a]+e.r[a]*t*i*r+e.u[a]*n*i),o=Math.hypot(a[0],a[1],a[2]);return a.map(e=>e/o)},Ie=(e,t)=>t[0]*e.f[0]+t[1]*e.f[1]+t[2]*e.f[2],Le=(e,t)=>{let n=Fe(e,0,t);return n[1]>-.001?1/0:e.eye[1]/-n[1]*Ie(e,n)},Re=(e,t)=>[Le(e,-1)*.9,e.distance,t.foreground],ze=(e,t,n,r)=>{let i=(n-e.eye[0])*e.f[0]-e.eye[1]*e.f[1]+(r-e.eye[2])*e.f[2];return t[2]+(1-t[2])*E((i-t[0])/Math.max(t[1]-t[0],.001))},Be=(e,t,n,r)=>{let i=Fe(e,n,r),a=Z.elevation*l*Z.rise,o=u/Z.scale,d=Re(e,t),f=t=>{let n=e.eye[0]+i[0]*t,r=e.eye[2]+i[2]*t,s=ce(Z.travelX+n,Z.travelZ+r,o,Z.morph*.37,Z.morph*.23);return e.eye[1]+i[1]*t-s*a*ze(e,d,n,r)},p=s,m=f(p);for(let t=0;t<200&&p<c*.5;t++){let t=p+Math.max(.02,m*.4),n=f(t);if(n<0){let n=p,r=t;for(let e=0;e<10;e++){let e=(n+r)*.5;f(e)<0?r=e:n=e}return{x:Z.travelX+e.eye[0]+i[0]*r,y:e.eye[1]+i[1]*r,z:Z.travelZ+e.eye[2]+i[2]*r,depth:r*Ie(e,i)}}p=t,m=n}return null},Ve=(e,t,n)=>{let r=Z.elevation*l*Z.rise*1.7+.2+t.mouseStrength,i={minX:1/0,maxX:-1/0,minZ:1/0,maxZ:-1/0,near:1/0},a=(t,n)=>{let r=e.eye[0]+t[0]*n,a=e.eye[2]+t[2]*n;i.minX=Math.min(i.minX,r),i.maxX=Math.max(i.maxX,r),i.minZ=Math.min(i.minZ,a),i.maxZ=Math.max(i.maxZ,a)};for(let t of[-1.08,0,1.08])for(let o of[-1.08,1.08]){let c=Fe(e,t,o),l=Math.max(Ie(e,c),.001),u=s,d=n*1.05/l;c[1]<-1e-4&&(u=Math.max(s,(e.eye[1]-r)/-c[1]),d=Math.min(d,e.eye[1]/-c[1])),u=Math.min(u,d),a(c,u),a(c,d),i.near=Math.min(i.near,u*l)}return i},He=(e,t)=>{let n=Math.floor(Z.travelX/t),r=Math.floor(Z.travelZ/t),i=Z.travelX-n*t,a=Z.travelZ-r*t,o=Math.floor((e.minX+i)/t)-2,s=Math.floor((e.minZ+a)/t)-2,c=T(Math.ceil((e.maxX+i)/t)+2-o,1,4e3);return{cell:t,camX:n,camZ:r,fracX:i,fracZ:a,k0:o,m0:s,columns:c,rows:T(Math.ceil((e.maxZ+a)/t)+2-s,1,Math.floor(ee*1.5/c))}},Ue=()=>{if(!Me)return;let e=K.current,n=Pe();me(n,X.width/X.height,Ce);let i=Le(n,-1),a=Math.min(Le(n,1),n.distance*3.2),o=Math.max(a,i*1.6,n.distance*1.4),s=o+(i*1.8-o)*e.fog,c=s*.7+(i*.7-s*.7)*e.fog,d=Ve(n,e,s),f=`${X.width}x${X.height}@${X.ratio}|${Math.round(Z.tilt/4)}|${Math.round(Z.elevation*5)}|${e.fog}`;if(f!==X.cellKey){X.cellKey=f;let e=X.height*X.ratio*.5/pe(X.width/X.height),t=T(14*Math.max(d.near,.5)/e,.02,.4),n=(d.maxX-d.minX)*(d.maxZ-d.minZ)/(t*t);n>ee&&(t*=Math.sqrt(n/ee)),X.cell=t}let m=de(e.color),_=Z.elevation*l*Z.rise,b=He(d,X.cell),re=Re(n,e),x=e.markers>=0?He(d,ne):null,ie=(Z.hit&&e.mouseInteraction?Z.presence:0)*(.35+.5*e.mouseStrength),ae=e.depthOfField*X.height*.016,S=E(Z.intro/.35),C=Z.hit?Z.hit.x:0,w=Z.hit?Z.hit.z:0;if(H.fill(0),J.forEach((e,t)=>{H.set([e.x,e.z,e.age*4.2,Math.exp(-e.age*1.1)*E(e.age/.08)],t*4)}),r.bindVertexArray(ye),g){let t=b.columns+7,n=b.rows+7;Se(t,n),r.bindFramebuffer(r.FRAMEBUFFER,R.framebuffer),r.viewport(0,0,t,n),r.useProgram(g.program);let i=g.uniforms;B(0,I?I[z].texture:L),r.uniform1i(i.uSculpt,0),r.uniform1f(i.uSculptOn,+!!I),r.uniform1f(i.uFrequency,u/Z.scale),r.uniform2f(i.uMorph,Z.morph*.37,Z.morph*.23),r.uniform4fv(i.uPulses,H),r.uniform2i(i.uBase,b.k0-2+b.camX,b.m0-2+b.camZ),r.uniform1f(i.uCell,b.cell),r.uniform1f(i.uDetail,e.detail),r.disable(r.DEPTH_TEST),r.disable(r.BLEND),r.drawArrays(r.TRIANGLES,0,3)}let oe=(t,i,a,o)=>{r.viewport(0,0,i,a),r.useProgram(h.program);let l=h.uniforms;if(B(0,g?R.texture:L),r.uniform1i(l.uField,0),B(1,g?R.heights:L),r.uniform1i(l.uHeightField,1),r.uniform1f(l.uFrequency,u/Z.scale),r.uniform2f(l.uMorph,Z.morph*.37,Z.morph*.23),r.uniform4fv(l.uPulses,H),r.uniform2i(l.uOrigin,b.k0,b.m0),r.uniform2i(l.uCamCell,b.camX,b.camZ),r.uniform2f(l.uCamFrac,b.fracX,b.fracZ),r.uniform1f(l.uCell,b.cell),r.uniform1i(l.uStride,o),r.uniform1f(l.uHeight,_),r.uniform3fv(l.uEye,n.eye),r.uniform3fv(l.uForward,n.f),r.uniform3fv(l.uNear,re),r.uniform1f(l.uRefDepth,n.distance),r.uniformMatrix4fv(l.uViewProj,!1,Ce),r.uniform1f(l.uDetail,e.detail),r.uniform1f(l.uLines,e.lineCount),r.uniform1f(l.uLineWidth,e.lineWidth*t),r.uniform1f(l.uMajor,+!!e.majorLines),r.uniform3fv(l.uColor,m),r.uniform1f(l.uBrightness,e.brightness),r.uniform2f(l.uFade,c,s),r.uniform3f(l.uFocus,Z.focus,ae*t,X.height*.03*t),r.uniform4f(l.uHeat,C,w,.9*e.mouseRadius,ie),r.uniform4f(l.uLamp,C,Z.hit?Z.hit.y+1.4:0,w,ie),r.uniform4f(l.uTrace,Z.level,Z.trace,C,w),r.uniform3fv(l.uSun,te),r.uniform1f(l.uReveal,S),r.uniform1f(l.uLightMode,+!!e.lightMode),r.uniform1f(l.uOpacity,e.opacity),r.uniform4fv(l.uGlitch,U),r.uniform1f(l.uGlitchSeed,W.seed),r.uniform1f(l.uPixel,t),r.enable(r.DEPTH_TEST),r.depthFunc(r.LESS),r.disable(r.BLEND),r.clearColor(0,0,0,0),r.clearDepth(1),r.clear(r.COLOR_BUFFER_BIT|r.DEPTH_BUFFER_BIT),r.drawArraysInstanced(r.TRIANGLE_STRIP,0,2*(Math.ceil(b.columns/o)+1),Math.ceil(b.rows/o)),x){r.useProgram(O.program);let o=O.uniforms;B(2,I?I[z].texture:L),r.uniform1i(o.uSculpt,2),r.uniform1f(o.uSculptOn,+!!I),r.uniform1f(o.uFrequency,u/Z.scale),r.uniform2f(o.uMorph,Z.morph*.37,Z.morph*.23),r.uniform4fv(o.uPulses,H),r.uniform3fv(o.uEye,n.eye),r.uniform3fv(o.uForward,n.f),r.uniform3fv(o.uNear,re),r.uniform2i(o.uOrigin,x.k0,x.m0),r.uniform2i(o.uCamCell,x.camX,x.camZ),r.uniform2f(o.uCamFrac,x.fracX,x.fracZ),r.uniform1f(o.uSpacing,x.cell),r.uniform1i(o.uColumns,x.columns+1),r.uniform1f(o.uHeight,_),r.uniformMatrix4fv(o.uViewProj,!1,Ce),r.uniform2f(o.uView,i,a),r.uniform1f(o.uSize,4*t),r.uniform1f(o.uRefDepth,n.distance),r.uniform4f(o.uHeat,C,w,1.2*e.mouseRadius,ie),r.uniform1f(o.uTime,Z.clock),r.uniform4fv(o.uGlitch,U),r.uniform1f(o.uPixel,t),r.uniform3fv(o.uColor,m),r.uniform2f(o.uFade,c,s),r.uniform1f(o.uReveal,S),r.uniform1f(o.uBrightness,e.brightness),r.uniform1f(o.uLightMode,+!!e.lightMode),r.uniform1f(o.uOpacity,e.opacity),r.uniform1f(o.uStyle,e.markers),r.depthFunc(r.LEQUAL),r.depthMask(!1),r.enable(r.BLEND),r.blendFunc(r.ONE,r.ONE_MINUS_SRC_ALPHA),r.drawArraysInstanced(r.TRIANGLE_STRIP,0,4,(x.columns+1)*(x.rows+1)),r.disable(r.BLEND),r.depthMask(!0)}r.disable(r.DEPTH_TEST)},se=e.glow>.001;if(se){let e=Math.max(1,Math.round(X.width/2)),t=Math.max(1,Math.round(X.height/2));N(P,e,t,!0),F.forEach((e,t)=>{let n=Math.max(1,Math.round(X.width/2**(t+2))),r=Math.max(1,Math.round(X.height/2**(t+2)));N(e[0],n,r,!1),N(e[1],n,r,!1)}),r.bindFramebuffer(r.FRAMEBUFFER,P.framebuffer),oe(.5,e,t,2);let n=P;F.forEach(([e,t])=>{r.bindFramebuffer(r.FRAMEBUFFER,e.framebuffer),r.viewport(0,0,e.width,e.height),r.useProgram(v.program),B(0,n.texture),r.uniform1i(v.uniforms.uSource,0),r.uniform2f(v.uniforms.uTarget,e.width,e.height),r.uniform2f(v.uniforms.uTexel,1/n.width,1/n.height),r.drawArrays(r.TRIANGLES,0,3),r.useProgram(y.program),r.uniform1i(y.uniforms.uSource,0),r.uniform2f(y.uniforms.uTarget,t.width,t.height),r.bindFramebuffer(r.FRAMEBUFFER,t.framebuffer),B(0,e.texture),r.uniform2f(y.uniforms.uStep,1/e.width,0),r.drawArrays(r.TRIANGLES,0,3),r.bindFramebuffer(r.FRAMEBUFFER,e.framebuffer),B(0,t.texture),r.uniform2f(y.uniforms.uStep,0,1/t.height),r.drawArrays(r.TRIANGLES,0,3),n=e})}if(r.bindFramebuffer(r.FRAMEBUFFER,null),oe(X.ratio,t.width,t.height,1),se){r.viewport(0,0,t.width,t.height),r.useProgram(D.program);let n=D.uniforms;F.forEach(([e],t)=>{B(t,e.texture),r.uniform1i(n[`uBloom${t}`],t)}),r.uniform2f(n.uView,t.width,t.height),r.uniform1f(n.uGlow,e.glow*S),r.uniform1f(n.uLightMode,+!!e.lightMode),r.enable(r.BLEND),e.lightMode?r.blendFunc(r.ONE,r.ONE_MINUS_SRC_ALPHA):r.blendFunc(r.ONE,r.ONE),r.drawArrays(r.TRIANGLES,0,3),r.disable(r.BLEND)}for(let e=p;e>=0;e--)B(e,null)},We=(e,t)=>{if(!I||!_)return!1;let n=e.mouseInteraction&&e.hoverEffect===`lift`&&Z.presence>.001?Z.hit:null,i=Z.burst;if(!n&&!i&&Z.sculptLife<=0)return!1;let a=Z.brushFrom||n,o=I[z],s=I[1-z];r.bindFramebuffer(r.FRAMEBUFFER,s.framebuffer),r.viewport(0,0,m,m),r.useProgram(_.program);let c=_.uniforms;if(B(0,o.texture),r.uniform1i(c.uPrevious,0),n&&a?r.uniform4f(c.uSegment,a.x,a.z,n.x,n.z):r.uniform4f(c.uSegment,0,0,0,0),r.uniform4f(c.uBrush,1.1*e.mouseRadius,.9*e.mouseStrength,1-Math.exp(-t*7),n?Z.presence:0),i){let n=E(i.age/.7);i.age+=t;let a=(E(i.age/.7)-n)*.9*Math.max(e.mouseStrength,.3);r.uniform4f(c.uBurst,i.x,i.z,1.6*e.mouseRadius,a),i.age>=.7&&(Z.burst=null)}else r.uniform4f(c.uBurst,0,0,1,0);let l=.25+3*e.trail*e.trail;return r.uniform2f(c.uDecay,Math.exp(-t/l),Math.exp(-t/.7)),r.disable(r.BLEND),r.drawArrays(r.TRIANGLES,0,3),z=1-z,Z.brushFrom=n?{x:n.x,z:n.z}:null,n||i?Z.sculptLife=l*6:Z.sculptLife-=t,!0},Ge=K.current.dpr,Ke=()=>{let n=K.current;Ge=n.dpr,X.width=Math.max(1,e.clientWidth),X.height=Math.max(1,e.clientHeight),X.ratio=Math.min(n.dpr||window.devicePixelRatio||1,2),t.width=Math.max(1,Math.round(X.width*X.ratio)),t.height=Math.max(1,Math.round(X.height*X.ratio)),Ue(),$()},qe=e=>{if(Q=0,!Ae||document.hidden)return;if(!Me){if(r.isContextLost())return;if(!A()){Q=requestAnimationFrame(qe);return}if(!ge()){rt();return}!_&&I&&(I.forEach(e=>{r.deleteTexture(e.texture),r.deleteFramebuffer(e.framebuffer)}),I=null),Me=!0,Ue()}let t=K.current;t.dpr!==Ge&&Ke();let n=ke?T((e-ke)/1e3,0,.05):1/60;ke=e,!t.intro||V?Z.intro=1:Z.intro<1&&(Z.intro=Math.min(1,Z.intro+n/d)),Z.rise=E(Z.intro);let i=V?1:1-Math.exp(-n/.4);Z.tilt+=(t.tilt-Z.tilt)*i,Z.elevation+=(t.elevation-Z.elevation)*i,Z.scale=t.scale,Z.clock+=n;let a=V?0:t.glitch;if(a>0){if(Z.clock>=W.next&&Z.clock>=W.until&&(W.until=Z.clock+.1+q()*.22*(.5+a),W.next=W.until+(9-7.4*a)*(.45+q()*1.1),W.roll=0),Z.clock<W.until){if(Z.clock>=W.roll){U.fill(0);let e=1+Math.floor(q()*3);for(let t=0;t<e;t++){let e=3+q()*q()*X.height*.14,n=q()*X.height,r=(q()-.5)*2*(10+46*a);U.set([n,n+e,r,1+q()*3*a],t*4)}W.seed=q(),W.roll=Z.clock+.04+q()*.05}}else U.fill(0)}else U.fill(0);V||(Z.travelX+=t.direction[0]*t.speed*.8*n,Z.travelZ+=t.direction[1]*t.speed*.8*n,Z.morph+=t.morph*.12*n);let o=Y.inside&&t.mouseInteraction;Z.presence+=(+!!o-Z.presence)*(1-Math.exp(-n/(o?.18:.45)));let s=Y.x/X.width*2-1,c=1-Y.y/X.height*2,l=V||!o?0:t.parallax,f=s*l*.09,p=-c*l*.045;Z.yawVelocity+=(38*(f-Z.yaw)-11*Z.yawVelocity)*n,Z.pitchVelocity+=(38*(p-Z.pitch)-11*Z.pitchVelocity)*n,Z.yaw+=Z.yawVelocity*n,Z.pitch+=Z.pitchVelocity*n;let m=Pe();o?(Z.hit=Be(m,t,s,c),Z.hit&&Z.brushFrom&&Math.hypot(Z.hit.x-Z.brushFrom.x,Z.hit.z-Z.brushFrom.z)>3*t.mouseRadius&&(Z.brushFrom=null)):Z.presence<.002&&(Z.hit=null,Z.brushFrom=null);let h=Z.hit&&t.mouseInteraction&&t.hoverEffect===`trace`?Z.presence:0;if(Z.hit){let e=u/Z.scale,r=ce(Z.hit.x,Z.hit.z,e,Z.morph*.37,Z.morph*.23)+t.detail*.1*le(Z.hit.x,Z.hit.z,e);Z.level=Z.trace<.01?r:Z.level+(r-Z.level)*(1-Math.exp(-n/.09))}Z.trace+=(h-Z.trace)*(1-Math.exp(-n/.2));let ee=Z.hit&&t.depthOfField>0?Z.hit.depth:m.distance;Z.focus+=(ee-Z.focus)*(1-Math.exp(-n/.35));for(let e=J.length-1;e>=0;e--)J[e].age+=n,J[e].age>4&&J.splice(e,1);let te=We(t,n);Ue();let g=Math.abs(t.tilt-Z.tilt)>.01||Math.abs(t.elevation-Z.elevation)>1e-4||Math.abs(Z.yaw-f)>1e-4||Math.abs(Z.pitch-p)>1e-4||Math.abs(Z.yawVelocity)>1e-4||Math.abs(Z.pitchVelocity)>1e-4||Math.abs(ee-Z.focus)>.001||Math.abs(h-Z.trace)>.001;je=!V&&(t.speed!==0||t.morph!==0||t.glitch>0||t.markers>=0)||Z.intro<1||J.length>0||te||g||Z.presence>.001&&Z.presence<.999?0:je+n,je<.5&&(Q=requestAnimationFrame(qe))};function $(){je=0,!Q&&Ae&&!document.hidden&&(ke=0,Q=requestAnimationFrame(qe))}let Je=t=>{let n=e.getBoundingClientRect(),r=t.clientX-n.left,i=t.clientY-n.top;return{x:r,y:i,inside:r>=0&&i>=0&&r<=n.width&&i<=n.height}},Ye=e=>{let{x:t,y:n,inside:r}=Je(e),i=Y.inside;Y.inside=r,r&&(Y.x=t,Y.y=n),(r||i)&&$()},Xe=e=>{let t=K.current,{x:n,y:r,inside:i}=Je(e);if(!i||(Y.x=n,Y.y=r,Y.inside=!0,$(),t.glitch>0&&!V&&(W.until=Z.clock+.16,W.roll=0),!t.mouseInteraction||t.clickEffect!==`pulse`&&t.clickEffect!==`peak`))return;let a=Be(Pe(),t,n/X.width*2-1,1-r/X.height*2);a&&(t.clickEffect===`peak`&&I?Z.burst={x:a.x,z:a.z,age:0}:t.clickEffect===`pulse`&&(J.length>=f&&J.shift(),J.push({x:a.x,z:a.z,age:0})))},Ze=e=>{e.pointerType===`touch`&&(Y.inside=!1,$())},Qe=()=>{Y.inside=!1,$()},$e=()=>$(),et=new ResizeObserver(Ke);et.observe(e);let tt=new IntersectionObserver(e=>{Ae=e.some(e=>e.isIntersecting),Ae&&$()});tt.observe(e),window.addEventListener(`pointermove`,Ye,{passive:!0}),window.addEventListener(`pointerdown`,Xe,{passive:!0}),window.addEventListener(`pointerup`,Ze,{passive:!0}),window.addEventListener(`pointercancel`,Ze,{passive:!0}),document.documentElement.addEventListener(`pointerleave`,Qe),document.addEventListener(`visibilitychange`,$e);let nt=()=>{r.isContextLost()||(!Me&&!A()?requestAnimationFrame(nt):k().forEach(e=>r.deleteProgram(e.program)))},rt=()=>{Ne||(Ne=!0,cancelAnimationFrame(Q),Ee.current=null,et.disconnect(),tt.disconnect(),window.removeEventListener(`pointermove`,Ye),window.removeEventListener(`pointerdown`,Xe),window.removeEventListener(`pointerup`,Ze),window.removeEventListener(`pointercancel`,Ze),document.documentElement.removeEventListener(`pointerleave`,Qe),document.removeEventListener(`visibilitychange`,$e),t.removeEventListener(`webglcontextlost`,_e),t.removeEventListener(`webglcontextrestored`,ve),[P,...F.flat()].forEach(e=>{e.texture&&r.deleteTexture(e.texture),e.depth&&r.deleteRenderbuffer(e.depth),r.deleteFramebuffer(e.framebuffer)}),I?.forEach(e=>{r.deleteTexture(e.texture),r.deleteFramebuffer(e.framebuffer)}),r.deleteTexture(L),r.deleteVertexArray(ye),R.texture&&r.deleteTexture(R.texture),R.heights&&r.deleteTexture(R.heights),r.deleteFramebuffer(R.framebuffer),nt())};return Ke(),Ee.current=$,()=>{rt();let e=()=>{De.current=0,!t.isConnected&&!r.isContextLost()&&r.getExtension(`WEBGL_lose_context`)?.loseContext()};t.isConnected?De.current=requestAnimationFrame(e):e()}},[W]),(0,r.useEffect)(()=>{Ee.current?.()}),(0,i.jsx)(`div`,{ref:we,className:`topography-container ${H}`.trim(),style:U,children:(0,i.jsx)(`canvas`,{ref:Te,className:`topography-canvas`,"aria-hidden":`true`})})};export{he as default};