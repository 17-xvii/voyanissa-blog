// 不改肤色的真实体积光 + 丝绸/金属/宝石高光 + 实时光源驱动管线（MeshBasicMaterial + onBeforeCompile）
// 优化保留：forceSinglePass 单遍透明渲染、各向异性上限 8、精简 Shader Program、2048² 微笑同步 颜 + 口舌、5 张原版 SPA

const SPA_FILES = ['hair_s.webp', 's1.webp', 'jewel2.webp', 'jewel3.webp', 'spa2.webp'];

// 基于原 PMX 材质表的精确 SPA 加法球面高光强度
const SPA_STRENGTH = {
  '珠':     0.26, // s1.bmp 柔和珍珠光泽
  '宝石':   0.60, // jewel3.png 璀璨宝石切面（含合并后的麦克风1宝石）
  '结晶':   0.54, // jewel3.png 半透明水晶
  '髮+':    0.34, // sp.png × hair_s.bmp 随光天使环
  '裙2+':   0.68, // 裙s.png × spa2.png 深海星空
  '裙2内+': 0.64, // 裙s.png × jewel2.png 深海内层星芒
};

// 材质着色模式：
// 0 = 纯净（齿）
// 1 = 脸部（颜/口舌）C∞ 解析头球光感，严格保真肤色，仅 8-10% 柔和亮度过渡
// 2 = 躯干皮肤（肌/足）柔和锁骨/肩颈体积感，保真肤色
// 3 = 头发（髮/前髮）清晰体积明暗 + 丝质高光 + 双侧轮廓光
// 4 = 服饰布料/白花/飘带/银饰（体/裙/裙内/裙2内/裙饰2）褶皱体积 + 缎面银饰高光
// 5 = 睫眉（轻量同步脸部明暗）
// 6 = 珍珠/宝石/水晶（珠/宝石/结晶）立体明暗 + 锐利 Blinn-Phong 晶芒 + 动态 SPA
const MODE_BY_MAT = {
  '齿': 0,
  '颜': 1, '口舌': 1,
  '肌': 2, '足': 2,
  '髮': 3, '前髮': 3,
  '体': 4, '裙': 4, '裙内': 4, '裙2内': 4, '裙饰2': 4,
  '睫眉': 5,
  '珠': 6, '宝石': 6, '结晶': 6,
};

// 不受浅海焦散影响的材质（保证面部、皮肤、五官、眼睛与内衬绝对清澈干净）
const NO_CAUSTIC_MATS = new Set([
  '颜', '睫眉', '目', '瞳', '目光', '目光2', '白目', '星目', '口舌', '齿', '照れ',
  '肌', '足', '裙内', '裙2内',
]);

// 材质兜底元数据（优先读 glTF material.extras -> userData）
const FALLBACK_EXTRAS = {
  '珠':     { pmxToon: 'toon_defo.bmp', pmxSpa: 's1.webp', pmxSpaMode: 2 },
  '宝石':   { pmxToon: 'toon_defo.bmp', pmxSpa: 'jewel3.webp', pmxSpaMode: 2 },
  '结晶':   { pmxToon: 'toon_defo.bmp', pmxSpa: 'jewel3.webp', pmxSpaMode: 2 },
  '裙2+':   { pmxToon: 'toon_defo.bmp', pmxSpa: 'spa2.webp', pmxSpaMode: 2 },
  '裙2内+': { pmxToon: 'toon_defo.bmp', pmxSpa: 'jewel2.webp', pmxSpaMode: 2 },
  '髮+':    { pmxToon: 'hair.bmp', pmxSpa: 'hair_s.webp', pmxSpaMode: 2 },
};

// 默认前左上主光源方向（az = -38°, el = +24°）
const DEFAULT_AZ = -38 * Math.PI / 180;
const DEFAULT_EL = 24 * Math.PI / 180;
const DEFAULT_KEY = [
  Math.cos(DEFAULT_EL) * Math.sin(DEFAULT_AZ),
  Math.sin(DEFAULT_EL),
  Math.cos(DEFAULT_EL) * Math.cos(DEFAULT_AZ),
];

// 精简版双三角函数浅海焦散
const CAUSTIC_GLSL = /* glsl */ `
float pmxCaustic(vec2 p, float t) {
  float a = sin(p.x * 2.6 + t * 0.85) * cos(p.y * 2.3 - t * 0.62);
  float b = sin((p.x - p.y) * 1.9 + t * 0.54);
  return smoothstep(0.28, 0.90, (a + b) * 0.5);
}
`;

// 旧版 3469607 原样回归：2048² 脸贴图微笑微调（嘴笑眼不笑，保留原生脸颊暖色渐变）
const SMILE = {
  cx: 1024, half: 74,          // 嘴的中线 / 半宽（贴图像素）
  baseY: 1347, rise: 30,       // 弧线最低点 / 嘴角相对中间抬高的量
  thMid: 2.6, thEnd: 3.4,      // 中间 / 两端 的线粗
  cMid: [188, 132, 132],       // 中间的颜色（从原嘴线取的色）
  cEnd: [118, 76, 76],         // 两端的颜色（原嘴线两端更深一点）
  x0: 946, x1: 1102,           // 原嘴线要抹掉的范围
  y0: 1326, y1: 1364,
  amount: 1,
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const sstep = (e0, e1, v) => {
  const t = clamp01((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

function makeVec3(THREE, x, y, z) {
  if (THREE.Vector3) return new THREE.Vector3(x, y, z);
  return {
    x, y, z,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; },
    normalize() {
      const len = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= len; this.y /= len; this.z /= len;
      return this;
    },
  };
}

function paintSmile(cv, img) {
  const W = cv.width, H = cv.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, W, H);
  const id = ctx.getImageData(0, 0, W, H);
  const d = id.data;
  const at = (x, y) => (y * W + x) * 4;

  // 1) 抹掉原来的直线嘴：用上下两行干净皮肤竖向插值补平
  for (let x = SMILE.x0; x <= SMILE.x1; x++) {
    const it = at(x, SMILE.y0 - 1), ib = at(x, SMILE.y1 + 1);
    const span = SMILE.y1 - SMILE.y0 + 2;
    for (let y = SMILE.y0; y <= SMILE.y1; y++) {
      const t = (y - SMILE.y0 + 1) / span, i = at(x, y);
      for (let c = 0; c < 3; c++) d[i + c] = d[it + c] + (d[ib + c] - d[it + c]) * t;
    }
  }

  // 2) 重画一条两头翘、中间略低的上扬微笑弧
  for (let x = SMILE.cx - SMILE.half - 4; x <= SMILE.cx + SMILE.half + 4; x++) {
    if (x < 0 || x >= W) continue;
    const u = Math.min(1, Math.max(-1, (x - SMILE.cx) / SMILE.half)), w = u * u;
    const yc = SMILE.baseY - SMILE.rise * SMILE.amount * w;
    const th = SMILE.thMid + (SMILE.thEnd - SMILE.thMid) * w;
    const fade = 1 - sstep(0.93, 1, Math.abs(u));
    for (let y = Math.floor(yc - th - 3); y <= Math.ceil(yc + th + 3); y++) {
      if (y < 0 || y >= H) continue;
      const a = (1 - sstep(0.45, 1, Math.abs(y - yc) / th)) * fade;
      if (a < 0.004) continue;
      const i = at(x, y);
      for (let c = 0; c < 3; c++) {
        d[i + c] += (SMILE.cEnd[c] + (SMILE.cMid[c] - SMILE.cEnd[c]) * (1 - w) - d[i + c]) * a;
      }
    }
  }
  ctx.putImageData(id, 0, 0);
}

export function createPmxMaterials(THREE, renderer) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 8;
  const spaMaps = new Map();
  const smileCache = new Map();
  const smileItems = [];
  const texLoader = THREE.TextureLoader ? new THREE.TextureLoader() : null;

  const shared = {
    uTime: { value: 0 },
    uDark: { value: 0 },
    uKeyDir: { value: makeVec3(THREE, DEFAULT_KEY[0], DEFAULT_KEY[1], DEFAULT_KEY[2]).normalize() },
    uKeyViewDir: { value: makeVec3(THREE, DEFAULT_KEY[0], DEFAULT_KEY[1], DEFAULT_KEY[2]).normalize() },
    uFaceCenter: { value: makeVec3(THREE, 0, 2.0463, 0.1179) },
    uFaceRight: { value: makeVec3(THREE, 1, 0, 0) },
    uFaceUp: { value: makeVec3(THREE, 0, 1, 0) },
    uFaceForward: { value: makeVec3(THREE, 0, 0, 1) },
    uRimColor: { value: THREE.Color ? new THREE.Color(0x9be6ff) : null },
    uCausticColor: { value: THREE.Color ? new THREE.Color(0x8ee4ff) : null },
    uCausticAmp: { value: 0.032 },
    uBlushOpacity: { value: 0.22 },
  };

  let blushMat = null;
  const fxItems = [];

  function setLightDir(dir, viewDir) {
    if (dir) shared.uKeyDir.value.copy(dir).normalize();
    if (viewDir) shared.uKeyViewDir.value.copy(viewDir).normalize();
  }

  function sharpenTexture(tex) {
    if (!tex) return;
    tex.anisotropy = Math.min(8, maxAniso);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
  }

  function smileTexture(src) {
    const img = src && src.image;
    if (!img || !img.width || typeof document === 'undefined') return src;
    if (smileCache.has(img)) return smileCache.get(img);
    let tex = src;
    try {
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      paintSmile(cv, img);
      tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = src.colorSpace;
      tex.flipY = src.flipY;
      tex.wrapS = src.wrapS;
      tex.wrapT = src.wrapT;
      tex.offset.copy(src.offset);
      tex.repeat.copy(src.repeat);
      tex.minFilter = src.minFilter;
      tex.magFilter = src.magFilter;
      tex.anisotropy = Math.min(8, maxAniso);
      sharpenTexture(tex);
      smileItems.push({ img, cv, tex });
    } catch (e) {
      tex = src;
    }
    smileCache.set(img, tex);
    return tex;
  }

  function setSmile(amount, rise) {
    if (rise != null) SMILE.rise = rise;
    SMILE.amount = clamp01(amount);
    smileItems.forEach((it) => {
      paintSmile(it.cv, it.img);
      it.tex.needsUpdate = true;
    });
    return SMILE.amount;
  }

  function preloadSpa() {
    if (!texLoader) return Promise.resolve();
    const jobs = SPA_FILES.map((file) => new Promise((resolve) => {
      texLoader.load(
        `/assets/spa/${file}?v=hq1`,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
          tex.needsUpdate = true;
          spaMaps.set(file, tex);
          resolve();
        },
        undefined,
        () => resolve()
      );
    }));
    return Promise.all(jobs);
  }

  // 1) 原版 2048² 腮红层（照れ）：保持清淡自然暖粉
  function makeBlushMaterial(src) {
    sharpenTexture(src.map);
    const mat = new THREE.MeshBasicMaterial({
      name: src.name,
      map: src.map || null,
      color: new THREE.Color(1, 1, 1),
      transparent: true,
      opacity: shared.uBlushOpacity.value,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    blushMat = mat;
    return mat;
  }

  // 2) 原版 SPA 加法特效叠加层（髮+ 随光天使环 / 裙2+ 与 裙2内+ 深海星空）
  function makeAdditiveSpaMaterial(src, spaTex, spaAmount, kind) {
    sharpenTexture(src.map);
    const mat = new THREE.MeshBasicMaterial({
      name: src.name,
      map: src.map || null,
      color: new THREE.Color(1, 1, 1),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: src.name === '裙2内+' ? THREE.FrontSide : THREE.DoubleSide,
      forceSinglePass: src.name !== '裙2内+',
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const uAmount = { value: spaAmount };
    fxItems.push({ uAmount, kind, base: spaAmount });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSpaMap = { value: spaTex || null };
      shader.uniforms.uHasSpa = { value: spaTex ? 1.0 : 0.0 };
      shader.uniforms.uSpaAmount = uAmount;
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uKeyViewDir = shared.uKeyViewDir;
      shader.uniforms.uKind = { value: kind === 'hairfx' ? 0.0 : 1.0 };

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFxViewN;\nvarying vec3 vFxWorldP;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vFxWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;
          #if defined(USE_SKINNING) || defined(USE_ENVMAP)
            vFxViewN = normalize(transformedNormal);
          #else
            vFxViewN = normalize(normalMatrix * normal);
          #endif`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uSpaMap;
          uniform float uHasSpa;
          uniform float uSpaAmount;
          uniform float uTime;
          uniform vec3 uKeyViewDir;
          uniform float uKind;
          varying vec3 vFxViewN;
          varying vec3 vFxWorldP;`
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.15 );
            diffuseColor *= sampledDiffuseColor;
          #endif`
        )
        .replace(
          '#include <opaque_fragment>',
          `vec3 vn = normalize(vFxViewN);
          if (!gl_FrontFacing) vn = -vn;
          vec2 suv = clamp(vn.xy * 0.5 + 0.5, 0.002, 0.998);
          vec3 sph = uHasSpa > 0.5 ? texture2D(uSpaMap, suv).rgb : vec3(1.0);
          float alphaMask = diffuseColor.a;
          if (alphaMask < 0.006) discard;
          if (uKind < 0.5) {
            float hairMask = clamp(alphaMask * 2.2, 0.0, 1.0);
            float haloBias = mix(0.72, 1.32, smoothstep(-0.5, 0.6, dot(vn, normalize(uKeyViewDir))));
            outgoingLight = diffuseColor.rgb * mix(vec3(0.32), sph, 0.85) * hairMask * uSpaAmount * haloBias;
          } else {
            float twinkle = 0.82 + 0.18 * sin(uTime * 2.2 + vFxWorldP.x * 11.0 + vFxWorldP.y * 9.0);
            outgoingLight = mix(diffuseColor.rgb, sph, 0.65) * alphaMask * uSpaAmount * twinkle;
          }
          diffuseColor.a = 1.0;
          #include <opaque_fragment>`
        );
    };
    mat.customProgramCacheKey = () => 'pmx-add-spa-vol-v1-' + kind;
    return mat;
  }

  // 3) 眼眸材质：纯净直出，不受暗影与焦散污染
  function makeEyeMaterial(src) {
    const name = src.name || '';
    sharpenTexture(src.map);
    const isGlow = name === '目光' || name === '目光2';
    const isCut = name === '瞳';
    const mat = new THREE.MeshBasicMaterial({
      name,
      map: src.map || null,
      color: isGlow ? new THREE.Color(1.08, 1.08, 1.10) : new THREE.Color(1, 1, 1),
      transparent: isGlow || isCut,
      alphaTest: isGlow ? 0.01 : (isCut ? 0.02 : 0),
      depthWrite: !isGlow,
      side: THREE.DoubleSide,
      forceSinglePass: isGlow || isCut,
      polygonOffset: isGlow,
      polygonOffsetFactor: isGlow ? -1 : 0,
      polygonOffsetUnits: isGlow ? -1 : 0,
    });
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.15 );
          diffuseColor *= sampledDiffuseColor;
        #endif`
      );
    };
    mat.customProgramCacheKey = () => 'pmx-eye-sharp-vol-v1';
    return mat;
  }

  // 4) 统一真实体积光主材质（MeshBasicMaterial 起步 = 精确线性贴图原色，无 1/π 衰减与冷灰偏色）
  function makeVolumetricMaterial(src, extras) {
    const name = src.name || '';
    // 颜 与 口舌 共用 颜.png，同步画微笑弧避免双线嘴
    const mapTex = (src.map && (name === '颜' || name === '口舌')) ? smileTexture(src.map) : src.map;
    sharpenTexture(mapTex);

    const spaName = extras.pmxSpa || null;
    const spaTex = spaName ? spaMaps.get(spaName) || null : null;
    const spaAmount = spaTex && SPA_STRENGTH[name] ? SPA_STRENGTH[name] : 0.0;
    const mode = MODE_BY_MAT[name] ?? 4;
    const allowCaustic = !NO_CAUSTIC_MATS.has(name);
    const isCrystal = name === '結晶' || name === '结晶';
    const isSkirtDeco = name === '裙饰2';
    const isTransparent = isCrystal || isSkirtDeco;

    const mat = new THREE.MeshBasicMaterial({
      name,
      map: mapTex || null,
      color: src.color ? src.color.clone() : new THREE.Color(1, 1, 1),
      transparent: isTransparent,
      alphaTest: isSkirtDeco ? 0.02 : (isCrystal ? 0.02 : 0),
      depthWrite: !isSkirtDeco,
      side: (name === '裙内' || name === '裙2内') ? THREE.FrontSide : THREE.DoubleSide,
      forceSinglePass: isTransparent,
      polygonOffset: isSkirtDeco,
      polygonOffsetFactor: isSkirtDeco ? -1 : 0,
      polygonOffsetUnits: isSkirtDeco ? -1 : 0,
    });

    const uSpaAmt = { value: spaAmount };
    if (spaTex && spaAmount > 0) {
      fxItems.push({ uAmount: uSpaAmt, kind: isCrystal ? 'crystal' : 'gem', base: spaAmount });
    }

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMode = { value: mode };
      shader.uniforms.uSpaMap = { value: spaTex };
      shader.uniforms.uSpaAmount = uSpaAmt;
      shader.uniforms.uKeyDir = shared.uKeyDir;
      shader.uniforms.uFaceCenter = shared.uFaceCenter;
      shader.uniforms.uFaceRight = shared.uFaceRight;
      shader.uniforms.uFaceUp = shared.uFaceUp;
      shader.uniforms.uFaceForward = shared.uFaceForward;
      shader.uniforms.uRimColor = shared.uRimColor;
      shader.uniforms.uCausticColor = shared.uCausticColor;
      shader.uniforms.uAllowCaustic = { value: allowCaustic ? 1.0 : 0.0 };
      shader.uniforms.uSharedCausticAmp = shared.uCausticAmp;
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uDark = shared.uDark;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vNprViewN;\nvarying vec3 vNprWorldP;\nvarying vec3 vNprWorldN;'
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          #if defined(USE_SKINNING)
            vec3 nprObjN = normalize(objectNormal);
            vec3 nprViewN = normalize(transformedNormal);
          #else
            vec3 nprObjN = normalize(normal);
            vec3 nprViewN = normalize(normalMatrix * normal);
          #endif
          vNprWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vNprWorldN = normalize(mat3(modelMatrix) * nprObjN);
          vNprViewN = nprViewN;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uMode;
          uniform sampler2D uSpaMap;
          uniform float uSpaAmount;
          uniform vec3 uKeyDir;
          uniform vec3 uFaceCenter;
          uniform vec3 uFaceRight;
          uniform vec3 uFaceUp;
          uniform vec3 uFaceForward;
          uniform vec3 uRimColor;
          uniform vec3 uCausticColor;
          uniform float uAllowCaustic;
          uniform float uSharedCausticAmp;
          uniform float uTime;
          uniform float uDark;
          varying vec3 vNprViewN;
          varying vec3 vNprWorldP;
          varying vec3 vNprWorldN;
          ${CAUSTIC_GLSL}`
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.15 );
            diffuseColor *= sampledDiffuseColor;
          #endif`
        )
        .replace(
          '#include <opaque_fragment>',
          `vec3 pVN = normalize(vNprViewN);
          vec3 pWN = normalize(vNprWorldN);
          if (!gl_FrontFacing) { pVN = -pVN; pWN = -pWN; }
          vec3 pV = normalize(cameraPosition - vNprWorldP);
          vec3 keyDir = normalize(uKeyDir);
          vec3 nprH = normalize(keyDir + pV);
          float pNdv = clamp(dot(pWN, pV), 0.0, 1.0);
          float ndL = dot(pWN, keyDir);
          float rimMask = smoothstep(0.50, 0.94, 1.0 - pNdv);
          vec3 warmRim = mix(vec3(1.0, 0.985, 0.95), vec3(0.92, 0.97, 1.0), uDark);

          // 头部局部空间解析球面光照（旋转视角时光影稳定钉在真实光源侧）
          vec3 fRel = vNprWorldP - uFaceCenter;
          vec3 fLoc = vec3(dot(fRel, uFaceRight), dot(fRel, uFaceUp), dot(fRel, uFaceForward)) / 0.112;
          vec3 fN = normalize(vec3(fLoc.x * 0.85, fLoc.y * 0.50, max(0.35, 0.88 - 0.18 * dot(fLoc.xy, fLoc.xy))));
          vec3 kLoc = normalize(vec3(dot(keyDir, uFaceRight), dot(keyDir, uFaceUp), dot(keyDir, uFaceForward)));
          vec3 kFace = normalize(vec3(kLoc.x, kLoc.y * 0.45, max(0.35, kLoc.z)));
          float fDot = dot(fN, kFace);
          float fLit = smoothstep(-0.48, 0.55, fDot);

          if (uMode < 0.5) {
            // 模式 0：齿（干净通透）
            outgoingLight *= 0.96;
          } else if (uMode < 1.5) {
            // 模式 1：脸部（颜/口舌）严格保真肤色，仅 8-10% 柔和体积亮度落差
            vec3 fKey = mix(vec3(1.02, 1.005, 0.995), vec3(0.99, 0.975, 0.97), uDark);
            vec3 fSh = mix(vec3(0.89, 0.84, 0.83), vec3(0.83, 0.78, 0.785), uDark);
            vec3 vLoc = normalize(vec3(dot(pV, uFaceRight), dot(pV, uFaceUp), dot(pV, uFaceForward)));
            float fGlow = pow(max(dot(fN, normalize(kFace + vLoc)), 0.0), 10.0) * 0.032;
            outgoingLight = outgoingLight * mix(fSh, fKey, fLit) + outgoingLight * fGlow;
            outgoingLight += warmRim * rimMask * smoothstep(0.05, 0.75, fDot) * 0.055;
          } else if (uMode < 2.5) {
            // 模式 2：躯干皮肤（肌/足）锁骨/肩颈圆润体积感，保持原生肤色
            float lit = smoothstep(-0.42, 0.62, ndL);
            vec3 sKey = mix(vec3(1.04, 1.015, 1.00), vec3(0.99, 0.97, 0.965), uDark);
            vec3 sSh = mix(vec3(0.80, 0.74, 0.74), vec3(0.73, 0.67, 0.69), uDark);
            float sSpec = pow(max(dot(pWN, nprH), 0.0), 18.0) * smoothstep(-0.1, 0.4, ndL) * 0.045;
            outgoingLight = outgoingLight * mix(sSh, sKey, lit) + vec3(1.0, 0.96, 0.93) * sSpec;
            outgoingLight += warmRim * rimMask * smoothstep(-0.08, 0.65, ndL) * 0.15;
            outgoingLight += uRimColor * rimMask * smoothstep(-0.08, 0.65, -ndL) * 0.08;
          } else if (uMode < 3.5) {
            // 模式 3：头发（髮/前髮）强体积层次 + 丝质高光 + 双侧轮廓光
            float lit = smoothstep(-0.32, 0.55, ndL);
            vec3 hKey = mix(vec3(1.10, 1.08, 1.05), vec3(1.04, 1.03, 1.02), uDark);
            vec3 hSh = mix(vec3(0.48, 0.58, 0.72), vec3(0.36, 0.47, 0.63), uDark);
            float hSpec = pow(max(dot(pWN, nprH), 0.0), 26.0) * smoothstep(-0.1, 0.35, ndL) * 0.14;
            outgoingLight = outgoingLight * mix(hSh, hKey, lit) + vec3(0.92, 0.98, 1.0) * hSpec;
            outgoingLight += warmRim * rimMask * smoothstep(-0.08, 0.65, ndL) * 0.30;
            outgoingLight += uRimColor * rimMask * smoothstep(-0.08, 0.65, -ndL) * 0.22;
          } else if (uMode < 4.5) {
            // 模式 4：服饰布料/白花/飘带/银环 真实褶皱体积 + 缎面/银饰高光
            float lit = smoothstep(-0.36, 0.56, ndL);
            vec3 cKey = mix(vec3(1.10, 1.08, 1.05), vec3(1.04, 1.03, 1.02), uDark);
            vec3 cSh = mix(vec3(0.50, 0.60, 0.74), vec3(0.38, 0.48, 0.64), uDark);
            float cSpec = pow(max(dot(pWN, nprH), 0.0), 34.0) * smoothstep(-0.05, 0.35, ndL) * 0.24;
            outgoingLight = outgoingLight * mix(cSh, cKey, lit) + vec3(0.96, 0.99, 1.0) * cSpec;
            outgoingLight += warmRim * rimMask * smoothstep(-0.08, 0.65, ndL) * 0.26;
            outgoingLight += uRimColor * rimMask * smoothstep(-0.08, 0.65, -ndL) * 0.20;
          } else if (uMode < 5.5) {
            // 模式 5：睫眉 轻量随脸部明暗同步
            outgoingLight *= mix(0.92, 1.03, fLit);
          } else {
            // 模式 6：珍珠/宝石/水晶 锐利晶芒 + 动态 SPA 响应
            float lit = smoothstep(-0.36, 0.56, ndL);
            vec3 gKey = mix(vec3(1.10, 1.08, 1.05), vec3(1.04, 1.03, 1.02), uDark);
            vec3 gSh = mix(vec3(0.56, 0.65, 0.78), vec3(0.44, 0.53, 0.68), uDark);
            float gSpec = pow(max(dot(pWN, nprH), 0.0), 68.0) * smoothstep(-0.1, 0.35, ndL) * 0.62;
            outgoingLight = outgoingLight * mix(gSh, gKey, lit) + vec3(1.0, 0.99, 0.97) * gSpec;
            if (uSpaAmount > 0.001) {
              vec2 suv = clamp(pVN.xy * 0.5 + 0.5, 0.002, 0.998);
              outgoingLight += texture2D(uSpaMap, suv).rgb * uSpaAmount * mix(0.75, 1.35, lit);
            }
            outgoingLight += warmRim * rimMask * smoothstep(-0.08, 0.65, ndL) * 0.28;
            outgoingLight += uRimColor * rimMask * smoothstep(-0.08, 0.65, -ndL) * 0.18;
          }

          // 极淡浅海动态焦散（面部、皮肤、眼睛与裙内关闭）
          if (uAllowCaustic > 0.5) {
            float upMask = smoothstep(0.22, 0.80, pWN.y);
            float ca = pmxCaustic(vNprWorldP.xz * 2.2 + vec2(vNprWorldP.y * 0.3, -vNprWorldP.y * 0.2), uTime);
            outgoingLight += uCausticColor * ca * upMask * uSharedCausticAmp;
          }
          #include <opaque_fragment>`
        );
    };
    mat.customProgramCacheKey = () =>
      `pmx-vol-v2-${spaAmount > 0 ? 'spa' : 'nospa'}-${allowCaustic ? 'c' : 'nc'}`;
    return mat;
  }

  function applyToModel(root, actor) {
    root.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      o.frustumCulled = false;

      const srcList = Array.isArray(o.material) ? o.material : [o.material];
      const made = srcList.map((m) => {
        const name = m.name || '';
        const extras = Object.assign({}, FALLBACK_EXTRAS[name] || {}, m.userData || {});

        if (name === '照れ') return makeBlushMaterial(m);
        if (name === '目' || name === '瞳' || name === '白目' || name === '星目' || name === '目光' || name === '目光2') {
          return makeEyeMaterial(m);
        }
        if (name === '髮+') {
          return makeAdditiveSpaMaterial(m, spaMaps.get(extras.pmxSpa || 'hair_s.webp'), SPA_STRENGTH['髮+'], 'hairfx');
        }
        if (name === '裙2+' || name === '裙2内+') {
          const defaultSpa = name === '裙2+' ? 'spa2.webp' : 'jewel2.webp';
          return makeAdditiveSpaMaterial(m, spaMaps.get(extras.pmxSpa || defaultSpa), SPA_STRENGTH[name], 'starfx');
        }
        return makeVolumetricMaterial(m, extras);
      });

      o.material = Array.isArray(o.material) ? made : made[0];

      const matName = srcList[0]?.name || '';
      if (matName === '瞳') o.renderOrder = 2;
      else if (matName === '目光' || matName === '目光2' || matName === '照れ') o.renderOrder = 4;
      else if (matName === '結晶' || matName === '裙饰2') o.renderOrder = 3;
      else if (matName === '髮+' || matName === '裙2+' || matName === '裙2内+') o.renderOrder = 5;

      if (o.morphTargetDictionary) actor.morphMeshes.push(o);
    });
  }

  function update({ time, dark, closeup = 0, keyDir, keyViewDir, faceBasis }) {
    shared.uTime.value = time;
    shared.uDark.value = dark ? 1.0 : 0.0;

    if (keyDir || keyViewDir) setLightDir(keyDir, keyViewDir);
    if (faceBasis) {
      if (faceBasis.center) shared.uFaceCenter.value.copy(faceBasis.center);
      if (faceBasis.right) shared.uFaceRight.value.copy(faceBasis.right).normalize();
      if (faceBasis.up) shared.uFaceUp.value.copy(faceBasis.up).normalize();
      if (faceBasis.forward) shared.uFaceForward.value.copy(faceBasis.forward).normalize();
    }

    if (dark) {
      shared.uRimColor.value.setHex(0x66cfff);
      shared.uCausticColor.value.setHex(0x4fb8f0);
      shared.uCausticAmp.value = 0.026;
    } else {
      shared.uRimColor.value.setHex(0x9be6ff);
      shared.uCausticColor.value.setHex(0x8ee4ff);
      shared.uCausticAmp.value = 0.032;
    }

    if (blushMat) {
      blushMat.opacity = 0.22 + closeup * 0.06;
    }

    for (const item of fxItems) {
      const mul = dark ? (item.kind === 'starfx' ? 1.25 : 1.12) : 1.0;
      item.uAmount.value = item.base * mul;
    }
  }

  return { preloadSpa, applyToModel, update, setLightDir, setSmile, shared };
}
