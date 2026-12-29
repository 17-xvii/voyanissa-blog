// 原神实机风格 NPR 二次元卡通着色器 + 焊接平滑法线色相外描边系统
// 基于 Blender 离线精修导出的语义材质槽与 COLOR_0（焊接平滑法线 + 描边权重）

const PROFILE_BY_MAT = {
  '颜':       { kind: 'face',      outline: 0.0075, outlineTint: [0.64, 0.42, 0.40], shadowCol: [0.95, 0.81, 0.80], sssCol: [1.00, 0.80, 0.76], rim: 0.16 },
  '颜2':      { kind: 'hidden' },
  '颜_眉睫':  { kind: 'lash',      outline: 0.0 },
  '颜_眼白':  { kind: 'eyewhite',  outline: 0.0 },
  '颜_口腔':  { kind: 'mouthin',   outline: 0.0 },
  '目':       { kind: 'eyewhite',  outline: 0.0 },
  '瞳':       { kind: 'iris',      outline: 0.0 },
  '目光':     { kind: 'eyeglow',   outline: 0.0, glowBoost: 1.25 },
  '目光2':    { kind: 'eyeglow2',  outline: 0.0, glowBoost: 1.42 },
  '照れ':     { kind: 'blush',     outline: 0.0 },
  '前髮':     { kind: 'hair',      outline: 0.0115, outlineTint: [0.18, 0.30, 0.40], shadowCol: [0.46, 0.62, 0.74], sssCol: [0.56, 0.78, 0.88], rim: 0.28 },
  '髮+':      { kind: 'hairfx',    outline: 0.0 },
  '体_皮肤':  { kind: 'skin',      outline: 0.0090, outlineTint: [0.62, 0.42, 0.40], shadowCol: [0.93, 0.79, 0.78], sssCol: [1.00, 0.78, 0.74], rim: 0.20 },
  '体_暗裙':  { kind: 'darkcloth', outline: 0.0,    outlineTint: [0.16, 0.24, 0.36], shadowCol: [0.44, 0.56, 0.72], sssCol: [0.52, 0.70, 0.86], rim: 0.28 },
  '体_金属':  { kind: 'metal',     outline: 0.0095, outlineTint: [0.24, 0.35, 0.48], shadowCol: [0.62, 0.73, 0.85], sssCol: [0.74, 0.90, 0.99], rim: 0.40 },
  '饰':       { kind: 'cloth',     outline: 0.0095, outlineTint: [0.44, 0.50, 0.66], shadowCol: [0.74, 0.80, 0.91], sssCol: [0.84, 0.90, 0.98], rim: 0.22 },
  '饰_白花':  { kind: 'flower',    outline: 0.0090, outlineTint: [0.48, 0.56, 0.68], shadowCol: [0.82, 0.87, 0.95], sssCol: [0.96, 0.94, 0.88], rim: 0.24 },
  '饰_神之眼':{ kind: 'vision',    outline: 0.0070, outlineTint: [0.16, 0.36, 0.58], shadowCol: [0.55, 0.78, 1.00], sssCol: [0.45, 0.88, 1.00], rim: 0.55 },
  '饰_水晶':  { kind: 'gem',       outline: 0.0075, outlineTint: [0.20, 0.44, 0.62], shadowCol: [0.58, 0.82, 0.96], sssCol: [0.55, 0.95, 1.00], rim: 0.48 },
  '结晶':     { kind: 'crystal',   outline: 0.0 },
  '裙内':     { kind: 'cloth',     outline: 0.0,    outlineTint: [0.38, 0.45, 0.60], shadowCol: [0.68, 0.75, 0.88], sssCol: [0.80, 0.88, 0.98], rim: 0.20 },
  '裙2内':    { kind: 'darkcloth', outline: 0.0,    outlineTint: [0.18, 0.26, 0.38], shadowCol: [0.46, 0.56, 0.72], sssCol: [0.54, 0.70, 0.86], rim: 0.22 },
  '裙2+':     { kind: 'starfx',    outline: 0.0 },
  '裙2内+':   { kind: 'starfx',    outline: 0.0 },
  '裙饰2':    { kind: 'emissivefx',outline: 0.0 },
  '麦克风1':  { kind: 'collar',    outline: 0.0085, outlineTint: [0.24, 0.36, 0.46], shadowCol: [0.62, 0.73, 0.85], sssCol: [0.64, 0.94, 1.00], rim: 0.38 },
  '体':       { kind: 'cloth',     outline: 0.0095, outlineTint: [0.38, 0.45, 0.58], shadowCol: [0.72, 0.78, 0.88], sssCol: [0.82, 0.90, 0.98], rim: 0.22 },
};

const KIND_ID = {
  face: 0,
  skin: 1,
  hair: 2,
  cloth: 3,
  darkcloth: 4,
  metal: 5,
  collar: 6,
  flower: 7,
  vision: 8,
  gem: 9,
  lash: 10,
  eyewhite: 11,
  iris: 12,
  mouthin: 13,
  crystal: 14,
};

const NPR_PARS_FRAG = /* glsl */ `
uniform float uTime;
uniform float uDark;
uniform vec3 uLightDir;
uniform vec3 uKeyColor;
uniform vec3 uAmbColor;
uniform vec3 uRimColor;
uniform vec3 uCausticColor;
uniform float uCausticAmp;
uniform float uKind;
uniform vec3 uShadowCol;
uniform vec3 uSssCol;
uniform float uRimStrength;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;
varying vec3 vViewNorm;
varying vec3 vViewPos;

// 柔和浅海焦散纹（与水面背景同频呼吸）
float waterCaustic(vec2 p, float t) {
  float a = sin(p.x * 3.1 + t * 0.95) + cos(p.y * 2.8 - t * 0.72);
  float b = sin((p.x * 1.6 - p.y * 1.9) * 2.1 + t * 0.64);
  float c = cos((p.x * 1.3 + p.y * 2.2) * 1.8 - t * 0.52);
  float v = (a + b + c) * 0.25;
  return smoothstep(0.28, 0.92, v);
}

// 原神风格程序化冷银金属 MatCap
vec3 metalMatcap(vec3 vn) {
  vec2 muv = vn.xy * 0.5 + 0.5;
  float band1 = exp(-pow((muv.y - 0.74) * 5.2, 2.0));
  float band2 = exp(-pow((muv.y - 0.26) * 4.5, 2.0)) * 0.45;
  float spot = exp(-dot(muv - vec2(0.42, 0.76), muv - vec2(0.42, 0.76)) * 22.0);
  vec3 base = mix(vec3(0.42, 0.52, 0.66), vec3(0.92, 0.97, 1.04), clamp(muv.y * 0.85 + 0.15, 0.0, 1.0));
  return base + vec3(0.42, 0.54, 0.68) * band1 + vec3(0.22, 0.34, 0.46) * band2 + vec3(0.65, 0.78, 0.92) * spot;
}
`;

const NPR_OUTPUT_FRAG = /* glsl */ `
vec3 albedo = diffuseColor.rgb;
vec3 N = normalize(vWorldNorm);
if (!gl_FrontFacing) N = -N;
vec3 V = normalize(cameraPosition - vWorldPos);
vec3 L = normalize(uLightDir);
vec3 VN = normalize(vViewNorm);
if (!gl_FrontFacing) VN = -VN;

float ndl = dot(N, L);
float ndv = clamp(dot(N, V), 0.0, 1.0);
float fresnel = pow(1.0 - ndv, 3.2);

// 半兰伯特柔化 + 原神实机二次元色阶切分
float halfL = ndl * 0.5 + 0.5;
float rampEdge = (uKind < 1.5) ? 0.44 : (uKind < 2.5 ? 0.48 : 0.50);
float rampSoft = (uKind < 1.5) ? 0.12 : (uKind < 2.5 ? 0.085 : 0.075);
float lit = smoothstep(rampEdge - rampSoft, rampEdge + rampSoft, halfL);

// 明暗交界带次表面散射暖/冷过渡带（Genshin Ramp Band）
float sssBand = exp(-pow((halfL - rampEdge) / max(0.06, rampSoft * 1.15), 2.0));
vec3 shadowTint = mix(uShadowCol, uShadowCol * vec3(0.76, 0.84, 0.96), uDark * 0.72);
vec3 shadeFactor = mix(shadowTint, uKeyColor, lit);
shadeFactor += (uSssCol - shadowTint) * sssBand * (uKind < 1.5 ? 0.28 : 0.16);

// 环境底光与黑夜压暗平衡（黑夜下保持清晰对比度，绝不灰蒙发软）
float darkDim = mix(1.0, 0.84, uDark);
vec3 colorOut = albedo * shadeFactor * darkDim + albedo * uAmbColor * mix(0.025, 0.055, uDark);

// 1) 脸部(0)与身体皮肤(1)：清透嫩白且保留原神柔和五官立体感 + 肩腿水纹微光
if (uKind < 1.5) {
  if (uKind < 0.5) {
    colorOut = mix(albedo * mix(vec3(0.96, 0.91, 0.92), vec3(0.76, 0.81, 0.92), uDark), colorOut, 0.66);
  } else {
    float tattoo = smoothstep(0.08, 0.22, (albedo.g + albedo.b) * 0.5 - albedo.r) * smoothstep(0.32, 0.72, albedo.g);
    colorOut += vec3(0.10, 0.56, 0.74) * tattoo * (0.26 + 0.08 * sin(uTime * 1.8));
  }
}

// 2) 头发(2)：还原沃雅妮莎浓郁深海青蓝 + 丝滑清晰的原神单环天使光
else if (uKind > 1.5 && uKind < 2.5) {
  float hlum = dot(colorOut, vec3(0.299, 0.587, 0.114));
  colorOut = mix(vec3(hlum), colorOut, 1.24) * vec3(0.76, 0.84, 0.91);

  vec3 H = normalize(L + V);
  vec3 hairT = normalize(vec3(N.x * 0.16, -0.985, N.z * 0.16));
  float tdh = dot(hairT, H);
  float sinTH = sqrt(max(0.0, 1.0 - tdh * tdh));
  // 柔和丝滑的天使环高光带（绝不起锯齿硬块）
  float ring1 = pow(sinTH, 36.0) * smoothstep(0.28, 0.72, halfL) * smoothstep(0.0, 0.55, VN.y);
  float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
  float strandMask = smoothstep(0.04, 0.18, luma);
  vec3 angelCol = vec3(0.32, 0.62, 0.78);
  colorOut += angelCol * (ring1 * 0.24) * strandMask * mix(1.0, 0.75, uDark);
  float purpleTip = smoothstep(0.025, 0.12, albedo.b - albedo.g) * smoothstep(0.08, 0.28, albedo.r);
  colorOut += vec3(0.14, 0.22, 0.44) * purpleTip * (0.14 + fresnel * 0.16);
}

// 3) 金属(5)与颈饰胸环(6)：冷银 MatCap + 青色水环脉动自发光
else if (uKind > 4.5 && uKind < 6.5) {
  float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
  float sat = max(albedo.r, max(albedo.g, albedo.b)) - min(albedo.r, min(albedo.g, albedo.b));
  // 青色发光水环/核心识别（胸前青环 & 菱形蓝宝石）
  float cyanGlow = smoothstep(0.16, 0.36, albedo.g - albedo.r) * smoothstep(0.32, 0.68, albedo.b) * smoothstep(0.30, 0.65, albedo.g);
  float blueGem = smoothstep(0.18, 0.42, albedo.b - albedo.r) * smoothstep(0.20, 0.52, albedo.b) * (1.0 - cyanGlow);
  // 银色金属区（低饱和中高亮）
  float isSilver = (1.0 - smoothstep(0.12, 0.28, sat)) * smoothstep(0.16, 0.62, luma);
  vec3 mc = metalMatcap(VN);
  colorOut = mix(colorOut, albedo * mc * mix(1.12, 0.92, uDark), isSilver * 0.62);
  // 锐利金属点高光
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 42.0) * isSilver;
  colorOut += vec3(0.75, 0.92, 1.05) * spec * 0.55;
  // 胸口青环与蓝钻自发光（超 1.0 触发后处理克制 Bloom）
  float pulse = 0.88 + 0.12 * sin(uTime * 2.1);
  colorOut += vec3(0.26, 0.96, 1.08) * cyanGlow * 0.82 * pulse;
  colorOut += vec3(0.22, 0.62, 1.25) * blueGem * 0.52 * pulse;
}

// 4) 背面水元素神之眼(8)：晶莹琉璃质感 + 湛蓝水元素呼吸自发光
else if (uKind > 7.5 && uKind < 8.5) {
  float blueMask = smoothstep(0.08, 0.32, albedo.b - albedo.r);
  float pulse = 0.86 + 0.14 * sin(uTime * 2.3);
  vec3 H = normalize(L + V);
  float glassSpec = pow(max(dot(N, H), 0.0), 56.0);
  colorOut = mix(colorOut * 1.1, albedo * vec3(1.25, 1.48, 1.85), blueMask * 0.72);
  colorOut += vec3(0.18, 0.68, 1.38) * blueMask * 0.78 * pulse;
  colorOut += vec3(0.95, 0.99, 1.15) * glassSpec * 0.85;
}

// 5) 冰蓝棱镜水晶(9) & 结晶贴片(14)：水润菲涅尔高光 + 清澈蓝光
else if (uKind > 8.5 && uKind < 9.5 || uKind > 13.5) {
  float pulse = 0.90 + 0.10 * sin(uTime * 1.9 + vWorldPos.y * 3.0);
  float cyanBit = smoothstep(0.05, 0.24, max(albedo.g, albedo.b) - albedo.r);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 36.0);
  colorOut = colorOut * 1.08 + vec3(0.28, 0.85, 1.12) * cyanBit * 0.56 * pulse;
  colorOut += vec3(0.68, 0.94, 1.10) * (fresnel * 0.42 + spec * 0.48);
}

// 6) 头饰白花(7)：洁白通透花瓣 + 金黄花蕊柔和提亮
else if (uKind > 6.5 && uKind < 7.5) {
  float goldCore = smoothstep(0.10, 0.28, albedo.r - albedo.b) * smoothstep(0.35, 0.72, albedo.g);
  colorOut = mix(colorOut, albedo * vec3(1.06, 1.07, 1.08), 0.28);
  colorOut += vec3(1.05, 0.88, 0.34) * goldCore * 0.45;
}

// 7) 眉睫(10)、眼白(11)、瞳孔(12)、口腔(13)：保持清澈锐利，零脏阴影
else if (uKind > 9.5 && uKind < 13.5) {
  if (uKind < 10.5) {
    // 眉睫：沉稳深青，稍微压实以保证特写锐利度
    colorOut = albedo * mix(vec3(0.96, 0.98, 1.0), vec3(0.84, 0.90, 0.98), uDark);
  } else if (uKind < 11.5) {
    // 眼白：纯澈清亮，顶部带一丝柔和上眼睑淡蓝紫微投影
    float lidShade = smoothstep(0.55, 0.92, VN.y);
    colorOut = albedo * mix(vec3(1.0, 1.0, 1.0), vec3(0.84, 0.87, 0.96), lidShade * 0.48) * mix(1.0, 0.90, uDark);
  } else if (uKind < 12.5) {
    // 瞳孔：宝石般通透微提饱和度 + 下半环水光透亮感（原神经典眼睛下半亮弧）
    float lowerGlow = smoothstep(0.15, -0.55, VN.y) * 0.24;
    float lum = dot(albedo, vec3(0.299, 0.587, 0.114));
    vec3 vivid = mix(vec3(lum), albedo, 1.18);
    colorOut = vivid * (1.06 + lowerGlow) * mix(1.0, 0.92, uDark);
  } else {
    // 口腔内侧
    colorOut = albedo * 0.82 * darkDim;
  }
}

// 8) 全局水下轮廓光（Rim Light）+ 柔和水底焦散投射 + 原生锐利亮部柔顺保护
if (uKind < 9.5) {
  float rimMask = smoothstep(0.55, 0.92, 1.0 - ndv) * smoothstep(-0.20, 0.65, dot(N, normalize(vec3(-0.3, 0.8, -0.5))) * 0.5 + 0.5);
  colorOut += uRimColor * rimMask * uRimStrength * mix(0.28, 0.38, uDark);

  float upMask = smoothstep(0.18, 0.78, N.y) * smoothstep(0.32, 0.78, halfL);
  float ca = waterCaustic(vWorldPos.xz * 2.4 + vec2(vWorldPos.y * 0.35, -vWorldPos.y * 0.25), uTime);
  float faceDamp = (uKind < 0.5) ? 0.10 : 0.60;
  colorOut += uCausticColor * ca * upMask * uCausticAmp * faceDamp;
}

// 原神实机风格高光柔顺收口（保留白色花边、耳翼根部与衣领的细腻立体层次，绝不死白）
vec3 shoulder = 0.80 + (0.20 * max(vec3(0.0), colorOut - 0.80)) / (0.20 + max(vec3(0.0), colorOut - 0.80) * 1.15);
colorOut = mix(colorOut, shoulder, step(vec3(0.80), colorOut));
float finalLum = dot(colorOut, vec3(0.299, 0.587, 0.114));
colorOut = mix(vec3(finalLum), colorOut, 1.05);

gl_FragColor = vec4(clamp(colorOut, 0.0, 1.0), diffuseColor.a);
`;

export function createNprSystem(THREE, maxAnisotropy = 16) {
  const shared = {
    uTime: { value: 0 },
    uDark: { value: 0 },
    uLightDir: { value: new THREE.Vector3(0.42, 0.62, 0.66).normalize() },
    uKeyColor: { value: new THREE.Color(1.03, 1.01, 0.99) },
    uAmbColor: { value: new THREE.Color(0.58, 0.78, 0.92) },
    uRimColor: { value: new THREE.Color(0.76, 0.95, 1.05) },
    uCausticColor: { value: new THREE.Color(0.68, 0.94, 1.05) },
    uCausticAmp: { value: 0.095 },
    uOutlineScale: { value: 1.0 },
    uBlushOpacity: { value: 0.24 },
  };

  const fxMaterials = [];
  const outlineMeshes = [];
  let blushMat = null;

  function makeNprMaterial(srcMat, profile) {
    const kind = profile.kind;
    const mat = new THREE.MeshBasicMaterial({
      name: srcMat.name,
      map: srcMat.map || null,
      color: new THREE.Color(1, 1, 1),
      transparent: kind === 'crystal',
      alphaTest: kind === 'iris' ? 0.35 : (kind === 'crystal' ? 0.08 : (srcMat.alphaTest || 0)),
      depthWrite: kind !== 'crystal',
      side: (srcMat.name === '裙内' || srcMat.name === '裙2内') ? THREE.FrontSide : THREE.DoubleSide,
      toneMapped: false,
      vertexColors: false,
    });

    if (srcMat.map) {
      srcMat.map.anisotropy = Math.max(8, maxAnisotropy);
      srcMat.map.minFilter = THREE.LinearMipmapLinearFilter;
      srcMat.map.magFilter = THREE.LinearFilter;
      srcMat.map.needsUpdate = true;
    }

    const kindId = KIND_ID[kind] ?? 3;
    const sc = profile.shadowCol || [0.74, 0.79, 0.90];
    const ssc = profile.sssCol || [0.85, 0.92, 0.99];
    const shadowCol = new THREE.Color().setRGB(sc[0], sc[1], sc[2], THREE.SRGBColorSpace);
    const sssCol = new THREE.Color().setRGB(ssc[0], ssc[1], ssc[2], THREE.SRGBColorSpace);
    const rimStrength = profile.rim ?? 0.35;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uDark = shared.uDark;
      shader.uniforms.uLightDir = shared.uLightDir;
      shader.uniforms.uKeyColor = shared.uKeyColor;
      shader.uniforms.uAmbColor = shared.uAmbColor;
      shader.uniforms.uRimColor = shared.uRimColor;
      shader.uniforms.uCausticColor = shared.uCausticColor;
      shader.uniforms.uCausticAmp = shared.uCausticAmp;
      shader.uniforms.uKind = { value: kindId };
      shader.uniforms.uShadowCol = { value: shadowCol };
      shader.uniforms.uSssCol = { value: sssCol };
      shader.uniforms.uRimStrength = { value: rimStrength };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNorm;\nvarying vec3 vViewNorm;\nvarying vec3 vViewPos;'
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 nprWp = modelMatrix * vec4(transformed, 1.0);
          vWorldPos = nprWp.xyz;
          #if defined(USE_SKINNING) || defined(USE_ENVMAP)
            vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
            vViewNorm = normalize(transformedNormal);
          #else
            vWorldNorm = normalize(mat3(modelMatrix) * normal);
            vViewNorm = normalize(normalMatrix * normal);
          #endif
          vViewPos = -mvPosition.xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + NPR_PARS_FRAG)
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            // 负 Mipmap LOD 偏移(-0.55)：游戏级防糊秘技，确保特写与斜视角睫毛/瞳孔/发丝刀锋锐利
            vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.55 );
            diffuseColor *= sampledDiffuseColor;
          #endif`
        )
        .replace('#include <opaque_fragment>', NPR_OUTPUT_FRAG);
    };
    mat.customProgramCacheKey = () => 'genshin-npr-v1-' + kindId;
    return mat;
  }

  // 特效叠加层（髮+ 头发星光天使环 / 裙2+ 深海星空 / 裙饰2 水神之眼发光 / 目光 / 照れ腮红）
  function makeFxMaterial(srcMat, profile) {
    const kind = profile.kind;
    if (kind === 'blush') {
      const mat = new THREE.MeshBasicMaterial({
        name: srcMat.name,
        map: srcMat.map || null,
        color: new THREE.Color(1.0, 0.72, 0.75),
        transparent: true,
        opacity: shared.uBlushOpacity.value,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexColors: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      blushMat = mat;
      return mat;
    }

    if (kind === 'eyeglow' || kind === 'eyeglow2') {
      const boost = profile.glowBoost || 1.3;
      const mat = new THREE.MeshBasicMaterial({
        name: srcMat.name,
        map: srcMat.map || null,
        color: new THREE.Color(boost, boost * 1.02, boost * 1.06),
        transparent: true,
        opacity: kind === 'eyeglow2' ? 0.92 : 0.96,
        alphaTest: 0.04,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexColors: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      fxMaterials.push({ mat, kind, baseBoost: boost });
      return mat;
    }

    // Additive 发光特效层：髮+(黑底天使环与星点)、裙2+/裙2内+(黑底深海繁星)、裙饰2(黑底水神之眼与扇纹发光)
    const mat = new THREE.MeshBasicMaterial({
      name: srcMat.name,
      map: srcMat.map || null,
      color: new THREE.Color(1, 1, 1),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: (srcMat.name === '裙2内+') ? THREE.FrontSide : THREE.DoubleSide,
      toneMapped: false,
      vertexColors: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const fxMode = kind === 'hairfx' ? 0 : (kind === 'starfx' ? 1 : 2);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uDark = shared.uDark;
      shader.uniforms.uFxMode = { value: fxMode };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFxWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvFxWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uDark;\nuniform float uFxMode;\nvarying vec3 vFxWorld;')
        .replace(
          '#include <opaque_fragment>',
          `vec3 c = diffuseColor.rgb;
          float lum = max(c.r, max(c.g, c.b));
          if (lum < 0.03) discard;
          if (uFxMode < 0.5) {
            // 髮+：原生直出 sRGB 下必须用极克制线性系数，只轻点发梢星光、绝不出块状涂改液亮斑
            float starBit = smoothstep(0.16, 0.34, lum);
            float twinkle = 0.78 + 0.22 * sin(uTime * 2.2 + vFxWorld.y * 8.0 + vFxWorld.x * 6.0);
            c = c * vec3(0.50, 0.82, 0.98) * (0.022 + starBit * 0.09) * mix(0.9, 1.05, uDark) * twinkle;
          } else if (uFxMode < 1.5) {
            // 裙2+ / 裙2内+：深海裙摆内侧星空微闪（匹配直出 sRGB 亮度）
            float twinkle = 0.65 + 0.45 * sin(uTime * 2.8 + vFxWorld.x * 14.0 + vFxWorld.y * 11.0);
            c = c * vec3(0.45, 0.82, 1.20) * mix(0.24, 0.42, uDark) * twinkle;
          } else {
            // 裙饰2：水神之眼蓝光清澈柔和，白色贝壳区极克制微光
            float isBlueVision = smoothstep(0.08, 0.25, c.b - c.r);
            float pulse = 0.88 + 0.12 * sin(uTime * 2.0);
            vec3 visionGlow = c * vec3(0.32, 0.78, 1.35) * mix(0.42, 0.68, uDark) * pulse;
            vec3 shellPearl = c * vec3(0.65, 0.76, 0.92) * mix(0.02, 0.035, uDark);
            c = mix(shellPearl, visionGlow, isBlueVision);
          }
          gl_FragColor = vec4(c, 1.0);`
        );
    };
    mat.customProgramCacheKey = () => 'genshin-fx-v1-' + fxMode;
    return mat;
  }

  // 原神实机色相自适应卡通外描边材质（读取 Blender 烘焙的 COLOR_0 焊接平滑法线）
  function makeOutlineMaterial(srcMat, profile) {
    const ot = profile.outlineTint || [0.30, 0.36, 0.48];
    const tint = new THREE.Color().setRGB(ot[0], ot[1], ot[2], THREE.SRGBColorSpace);
    const mat = new THREE.MeshBasicMaterial({
      name: (srcMat.name || '') + '_outline',
      map: srcMat.map || null,
      color: new THREE.Color(1, 1, 1),
      side: THREE.BackSide,
      transparent: false,
      depthWrite: true,
      toneMapped: false,
      vertexColors: false,
      polygonOffset: true,
      polygonOffsetFactor: 3.0,
      polygonOffsetUnits: 3.0,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uOutlineWidth = { value: profile.outline };
      shader.uniforms.uOutlineScale = shared.uOutlineScale;
      shader.uniforms.uOutlineTint = { value: tint };
      shader.uniforms.uDark = shared.uDark;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          #ifndef USE_COLOR_ALPHA
            attribute vec4 color;
          #endif
          uniform float uOutlineWidth;
          uniform float uOutlineScale;
          varying float vOutWeight;`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 objectNormal = normalize(color.rgb * 2.0 - 1.0);
          vOutWeight = color.a;`
        )
        .replace(
          '#include <project_vertex>',
          `vec4 mvPre = modelViewMatrix * vec4(transformed, 1.0);
          float camDist = max(0.32, -mvPre.z);
          // 距离自适应：特写纤细精致，远景清晰稳定不糊黑
          float distFactor = clamp(pow(camDist, 0.68), 0.34, 1.55);
          float extrude = uOutlineWidth * distFactor * vOutWeight * uOutlineScale;
          #if defined(USE_SKINNING) || defined(USE_ENVMAP)
            vec3 outDir = normalize(objectNormal);
          #else
            vec3 outDir = normalize(color.rgb * 2.0 - 1.0);
          #endif
          transformed += outDir * extrude;
          vec4 mvPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
          #endif
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uOutlineTint;\nuniform float uDark;\nvarying float vOutWeight;')
        .replace(
          '#include <opaque_fragment>',
          `if (vOutWeight < 0.04) discard;
          // 原神实机色相外描边：在 Linear 空间由贴图基色压暗并向目标色相偏移，拒绝生硬纯黑线
          vec3 col = mix(diffuseColor.rgb * uOutlineTint * 0.65, uOutlineTint * 0.28, 0.35);
          col *= mix(1.0, 0.56, uDark);
          gl_FragColor = vec4(col, 1.0);`
        );
    };
    mat.customProgramCacheKey = () => 'genshin-outline-v1';
    return mat;
  }

  function applyToModel(root, actor) {
    const outlineCandidates = [];

    root.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      o.frustumCulled = false;

      const src = Array.isArray(o.material) ? o.material : [o.material];
      let hideNode = false;
      let chosenProfile = null;
      let chosenSrc = null;

      const made = src.map((m) => {
        const profile = PROFILE_BY_MAT[m.name] || PROFILE_BY_MAT['体'];
        chosenProfile = profile;
        chosenSrc = m;
        if (profile.kind === 'hidden') {
          hideNode = true;
          return new THREE.MeshBasicMaterial({ visible: false });
        }
        if (
          profile.kind === 'blush' ||
          profile.kind === 'eyeglow' ||
          profile.kind === 'eyeglow2' ||
          profile.kind === 'hairfx' ||
          profile.kind === 'starfx' ||
          profile.kind === 'emissivefx'
        ) {
          return makeFxMaterial(m, profile);
        }
        return makeNprMaterial(m, profile);
      });

      if (hideNode) {
        o.visible = false;
        return;
      }

      o.material = Array.isArray(o.material) ? made : made[0];

      // 渲染顺序微调：透明叠加层与眼高光永远排在主体之后
      if (chosenProfile) {
        if (chosenProfile.kind === 'blush' || chosenProfile.kind === 'eyeglow' || chosenProfile.kind === 'eyeglow2') {
          o.renderOrder = 4;
        } else if (chosenProfile.kind === 'hairfx' || chosenProfile.kind === 'starfx' || chosenProfile.kind === 'emissivefx') {
          o.renderOrder = 5;
        } else if (chosenProfile.kind === 'crystal') {
          o.renderOrder = 3;
        }
      }

      if (o.morphTargetDictionary) actor.morphMeshes.push(o);

      // 收集需要生成外描边的网格（仅在存在烘焙平滑法线 COLOR_0 时生成）
      if (chosenProfile && chosenProfile.outline > 0 && o.geometry?.attributes?.color && chosenSrc) {
        outlineCandidates.push({ mesh: o, srcMat: chosenSrc, profile: chosenProfile });
      }
    });

    // 为主体各部位生成共享骨骼与几何体的无缝外描边网格
    for (const item of outlineCandidates) {
      const { mesh, srcMat, profile } = item;
      const outMat = makeOutlineMaterial(srcMat, profile);
      let outObj;
      if (mesh.isSkinnedMesh) {
        outObj = new THREE.SkinnedMesh(mesh.geometry, outMat);
        outObj.bind(mesh.skeleton, mesh.bindMatrix);
        if (mesh.morphTargetInfluences) {
          outObj.morphTargetDictionary = mesh.morphTargetDictionary;
          outObj.morphTargetInfluences = mesh.morphTargetInfluences;
        }
      } else {
        outObj = new THREE.Mesh(mesh.geometry, outMat);
      }
      outObj.name = (mesh.name || 'part') + '_outline';
      outObj.frustumCulled = false;
      outObj.position.copy(mesh.position);
      outObj.quaternion.copy(mesh.quaternion);
      outObj.scale.copy(mesh.scale);
      outObj.renderOrder = 0;
      if (mesh.parent) mesh.parent.add(outObj);
      outlineMeshes.push(outObj);
    }
  }

  function update({ time, dark, outlineEnabled, outlineScale = 1.0, closeup = 0 }) {
    shared.uTime.value = time;
    shared.uDark.value = dark ? 1.0 : 0.0;
    shared.uOutlineScale.value = outlineScale;

    // 随白天/黑夜切换原神实机级双套水光配色
    if (dark) {
      shared.uKeyColor.value.setRGB(0.92, 0.97, 1.06);
      shared.uAmbColor.value.setRGB(0.32, 0.56, 0.82);
      shared.uRimColor.value.setRGB(0.46, 0.84, 1.15);
      shared.uCausticColor.value.setRGB(0.36, 0.78, 1.08);
      shared.uCausticAmp.value = 0.085;
    } else {
      shared.uKeyColor.value.setRGB(1.03, 1.01, 0.99);
      shared.uAmbColor.value.setRGB(0.56, 0.80, 0.94);
      shared.uRimColor.value.setRGB(0.76, 0.96, 1.08);
      shared.uCausticColor.value.setRGB(0.68, 0.95, 1.08);
      shared.uCausticAmp.value = 0.095;
    }

    // 脸颊微红晕：平时极淡（0.20），特写时微升（0.34）增添生动气色
    if (blushMat) {
      blushMat.opacity = 0.20 + closeup * 0.14;
    }

    // 眼中星光极轻微呼吸闪动
    for (const item of fxMaterials) {
      const pulse = 1.0 + 0.08 * Math.sin(time * 2.6 + (item.kind === 'eyeglow2' ? 1.4 : 0));
      const b = item.baseBoost * pulse;
      item.mat.color.setRGB(b, b * 1.02, b * 1.06);
    }

    for (const m of outlineMeshes) {
      if (m.visible !== outlineEnabled) m.visible = outlineEnabled;
    }
  }

  return { applyToModel, update, shared, outlineMeshes };
}
