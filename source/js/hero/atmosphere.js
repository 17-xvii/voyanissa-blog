// 水下 3D 氛围粒子（微光气泡、飘落小白花瓣、水光尘埃、丁达尔体积光束）
// + 原生 WebGL2 MSAA 半分辨率可控 Bloom & Anime Soft-Filmic 后期合成管线（零外部库依赖）

// 创建水下 3D 氛围层：绕开人物正脸中心区，形成清透立体的前后景深
export function createWaterAtmosphere(THREE, scene, center, size) {
  const group = new THREE.Group();
  group.name = 'water-atmosphere';

  // --- A) 微光水泡 + 水光尘埃 + 飘落小白花瓣 ---
  const BUBBLE_COUNT = 54;
  const PETAL_COUNT = 34;
  const total = BUBBLE_COUNT + PETAL_COUNT;

  const positions = new Float32Array(total * 3);
  const seeds = new Float32Array(total * 4); // x:phase, y:speed, z:size, w:kind(0=bubble, 1=petal)

  for (let i = 0; i < total; i++) {
    const isPetal = i >= BUBBLE_COUNT;
    // 环形分布在角色四周与前后景，避开正脸核心视锥，避免挡眼睛
    const angle = Math.random() * Math.PI * 2;
    const radius = (isPetal ? 0.52 : 0.46) + Math.random() * 1.45;
    const x = center.x + Math.cos(angle) * radius * 1.35;
    const z = center.z + Math.sin(angle) * radius * 0.95 - 0.15;
    const y = center.y - size.y * 0.65 + Math.random() * size.y * 1.35;

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    seeds[i * 4] = Math.random() * Math.PI * 2;
    seeds[i * 4 + 1] = isPetal ? (0.045 + Math.random() * 0.055) : (0.065 + Math.random() * 0.11);
    seeds[i * 4 + 2] = isPetal ? (11.0 + Math.random() * 13.0) : (5.5 + Math.random() * 11.5);
    seeds[i * 4 + 3] = isPetal ? 1.0 : 0.0;
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

  const pUniforms = {
    uTime: { value: 0 },
    uDark: { value: 0 },
    uPixelRatio: { value: 1 },
    uSpanY: { value: size.y * 1.35 },
    uBaseY: { value: center.y - size.y * 0.65 },
    uLinearOut: { value: 1.0 },
  };

  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: pUniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSpanY;
      uniform float uBaseY;
      varying vec4 vSeed;
      varying float vFade;
      void main() {
        vSeed = aSeed;
        vec3 p = position;
        float t = uTime * aSeed.y;
        float isPetal = aSeed.w;
        // 气泡轻盈上升，花瓣缓慢飘舞回环
        float dir = mix(1.0, -0.65, isPetal);
        float relY = mod((p.y - uBaseY) + t * dir + uSpanY * 10.0, uSpanY);
        p.y = uBaseY + relY;
        p.x += sin(uTime * (0.45 + aSeed.y * 2.0) + aSeed.x) * mix(0.06, 0.14, isPetal);
        p.z += cos(uTime * (0.38 + aSeed.y * 1.6) + aSeed.x * 1.3) * 0.06;

        float edgeFade = smoothstep(0.0, 0.14, relY / uSpanY) * smoothstep(1.0, 0.84, relY / uSpanY);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(0.5, -mv.z);
        // 离镜头太近时淡出，绝不糊满整屏
        float nearFade = smoothstep(0.55, 1.35, dist);
        vFade = edgeFade * nearFade;
        gl_PointSize = clamp((aSeed.z * uPixelRatio) * (2.2 / dist), 2.0, 36.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDark;
      uniform float uLinearOut;
      varying vec4 vSeed;
      varying float vFade;
      vec3 toOut(vec3 c) {
        return mix(c, pow(max(c, vec3(0.0)), vec3(2.2)), uLinearOut);
      }
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float isPetal = vSeed.w;
        if (isPetal < 0.5) {
          // 晶莹水泡：透明薄壳 + 边缘折射亮环 + 右上小高光
          float r = length(uv);
          if (r > 1.0) discard;
          float rim = smoothstep(0.58, 0.94, r) * (1.0 - smoothstep(0.92, 1.0, r));
          float core = (1.0 - smoothstep(0.0, 0.95, r)) * 0.12;
          float spec = exp(-dot(uv - vec2(-0.32, -0.34), uv - vec2(-0.32, -0.34)) * 18.0);
          vec3 col = mix(vec3(0.84, 0.97, 1.05), vec3(0.56, 0.88, 1.15), uDark);
          col += vec3(0.45, 0.55, 0.65) * spec;
          float alpha = (rim * 0.55 + core + spec * 0.72) * vFade * mix(0.62, 0.74, uDark);
          gl_FragColor = vec4(toOut(col), alpha);
        } else {
          // 呼应 4K 壁纸的轻盈飘落小白花瓣（带微旋转和柔和轮廓）
          float ang = uTime * (0.45 + vSeed.y * 3.0) + vSeed.x;
          float ca = cos(ang), sa = sin(ang);
          vec2 p = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
          // 椭圆尖瓣造型
          p.x *= 1.55;
          p.y += 0.12 * (p.x * p.x);
          float r = length(p);
          if (r > 0.88) discard;
          float shape = 1.0 - smoothstep(0.52, 0.88, r);
          // 中心一抹淡淡暖白金晕，边缘透蓝
          vec3 col = mix(vec3(0.98, 0.99, 1.02), vec3(0.82, 0.92, 1.06), smoothstep(0.15, 0.82, r));
          col *= mix(1.02, 0.88, uDark);
          float alpha = shape * vFade * mix(0.52, 0.46, uDark);
          gl_FragColor = vec4(toOut(col), alpha);
        }
      }
    `,
  });

  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 6;
  group.add(points);

  // --- B) 立体深处丁达尔斜向体积水光束（位于角色身后，增加水下纵深） ---
  const rayUniforms = {
    uTime: { value: 0 },
    uDark: { value: 0 },
  };
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: rayUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDark;
      varying vec2 vUv;
      void main() {
        float x = vUv.x;
        float y = vUv.y;
        // 顶部柔和汇聚、向下渐散的体积水光带
        float beam1 = exp(-pow((x - (0.28 + 0.04 * sin(uTime * 0.22))) * 6.5, 2.0));
        float beam2 = exp(-pow((x - (0.56 + 0.05 * cos(uTime * 0.18 + 1.1))) * 5.2, 2.0));
        float beam3 = exp(-pow((x - (0.79 + 0.04 * sin(uTime * 0.25 + 2.4))) * 7.0, 2.0));
        float beams = (beam1 * 0.72 + beam2 * 0.85 + beam3 * 0.65);
        float vFade = smoothstep(0.0, 0.42, y) * smoothstep(1.0, 0.78, y);
        float shimmer = 0.82 + 0.18 * sin(uTime * 0.75 + x * 10.0);
        vec3 col = mix(vec3(0.62, 0.92, 1.04), vec3(0.28, 0.62, 0.96), uDark);
        float alpha = beams * vFade * shimmer * mix(0.11, 0.13, uDark);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });

  const rayPlane = new THREE.Mesh(new THREE.PlaneGeometry(size.y * 3.8, size.y * 2.6), rayMat);
  rayPlane.position.set(center.x, center.y + size.y * 0.15, center.z - 2.2);
  rayPlane.rotation.z = -0.18;
  rayPlane.renderOrder = -1;
  rayPlane.frustumCulled = false;
  group.add(rayPlane);

  scene.add(group);

  function update({ time, dark, pixelRatio, visible = true, linearOut = true }) {
    group.visible = visible;
    if (!visible) return;
    pUniforms.uTime.value = time;
    pUniforms.uDark.value = dark ? 1.0 : 0.0;
    pUniforms.uPixelRatio.value = pixelRatio || 1;
    pUniforms.uLinearOut.value = linearOut ? 1.0 : 0.0;
    rayUniforms.uTime.value = time;
    rayUniforms.uDark.value = dark ? 1.0 : 0.0;
  }

  return { group, update };
}

// ------------------------------------------------------------------
// 轻量原生 WebGL2 MSAA 后处理合成器（高阈值克制原神实机 Bloom + Anime Soft-Filmic ToneMap）
// 零外部依赖，支持低画质/不支持环境自动零开销直通
// ------------------------------------------------------------------
export function createAnimePostFX(THREE, renderer) {
  const isWebGL2 = renderer.capabilities && renderer.capabilities.isWebGL2;
  if (!isWebGL2) {
    return {
      enabled: false,
      resize() {},
      render(scene, camera) { renderer.render(scene, camera); },
      setParams() {},
      dispose() {},
    };
  }

  const maxSamples = Math.min(4, renderer.capabilities.maxSamples || 0);
  const rtOpts = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  };

  let sceneRT = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, samples: maxSamples, depthBuffer: true });
  let bloomA = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false });
  let bloomB = new THREE.WebGLRenderTarget(1, 1, { ...rtOpts, depthBuffer: false });

  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.BufferGeometry();
  quadGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  quadGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));

  const PASS_VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  // Pass 1: 高阈值自发光/高光提取（线性空间阈值 1.02，精准抓取水环/神之眼/星眸/水晶，绝不糊脸或白裙泛白！）
  const extractMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      tScene: { value: null },
      uThreshold: { value: 1.02 },
      uKnee: { value: 0.28 },
    },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform float uThreshold;
      uniform float uKnee;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tScene, vUv).rgb;
        float br = max(c.r, max(c.g, c.b));
        float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
        soft = (soft * soft) / (4.0 * uKnee + 1e-5);
        float contrib = max(soft, br - uThreshold) / max(br, 1e-5);
        gl_FragColor = vec4(c * max(0.0, contrib), 1.0);
      }
    `,
  });

  // Pass 2 & 3: 9-tap 可分离高斯柔和模糊
  const blurMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      tInput: { value: null },
      uStep: { value: new THREE.Vector2(1 / 256, 0) },
    },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 uStep;
      varying vec2 vUv;
      void main() {
        vec3 sum = texture2D(tInput, vUv).rgb * 0.227027;
        sum += texture2D(tInput, vUv + uStep * 1.384615).rgb * 0.316216;
        sum += texture2D(tInput, vUv - uStep * 1.384615).rgb * 0.316216;
        sum += texture2D(tInput, vUv + uStep * 3.230769).rgb * 0.070270;
        sum += texture2D(tInput, vUv - uStep * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(sum, 1.0);
      }
    `,
  });

  // Pass 4: 最终合成（叠加克制原神辉光 + Anime Soft-Filmic 高光保护 + 轻度清晰对比）
  const compositeMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {
      tScene: { value: null },
      tBloom: { value: null },
      uBloomStrength: { value: 0.28 },
      uDark: { value: 0 },
    },
    vertexShader: PASS_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene;
      uniform sampler2D tBloom;
      uniform float uBloomStrength;
      uniform float uDark;
      varying vec2 vUv;

      // 精确线性 -> sRGB 输出转换（与 Three.js 内置 sRGBTransferOETF 一致）
      vec3 lin2srgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(hi, lo, step(c, vec3(0.0031308)));
      }

      // 原神实机风格柔和亮部压缩（在线性 HDR 空间运行）：中低亮度原汁原味，超高自发光柔顺收口不过曝
      vec3 animeSoftClip(vec3 x) {
        vec3 shoulder = 0.86 + (0.22 * (x - 0.86)) / (0.22 + max(vec3(0.0), x - 0.86) * 0.75);
        return mix(x, shoulder, step(vec3(0.86), x));
      }

      void main() {
        vec3 base = texture2D(tScene, vUv).rgb;
        vec3 bloom = texture2D(tBloom, vUv).rgb;
        vec3 col = base + bloom * uBloomStrength;
        col = animeSoftClip(max(col, vec3(0.0)));
        col = lin2srgb(clamp(col, 0.0, 1.0));
        // 极克制的清透鲜明度微提，消除发灰感
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(lum), col, 1.05);
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });

  const quadMesh = new THREE.Mesh(quadGeo, compositeMat);
  quadMesh.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quadMesh);

  let enabled = true;
  let bw = 1, bh = 1;

  function resize(cssW, cssH, dpr) {
    const rw = Math.max(1, Math.round(cssW * dpr));
    const rh = Math.max(1, Math.round(cssH * dpr));
    sceneRT.setSize(rw, rh);
    bw = Math.max(2, Math.round(rw * 0.25));
    bh = Math.max(2, Math.round(rh * 0.25));
    bloomA.setSize(bw, bh);
    bloomB.setSize(bw, bh);
  }

  function setParams({ bloomStrength, threshold, dark, enable }) {
    if (enable !== undefined) enabled = enable;
    if (bloomStrength !== undefined) compositeMat.uniforms.uBloomStrength.value = bloomStrength;
    if (threshold !== undefined) extractMat.uniforms.uThreshold.value = threshold;
    if (dark !== undefined) compositeMat.uniforms.uDark.value = dark ? 1.0 : 0.0;
  }

  function render(scene, camera) {
    if (!enabled) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    // 1) 主场景渲染到 MSAA HDR RT
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);

    // 2) 高阈值提取到 1/4 分辨率 bloomA
    extractMat.uniforms.tScene.value = sceneRT.texture;
    quadMesh.material = extractMat;
    renderer.setRenderTarget(bloomA);
    renderer.render(quadScene, quadCam);

    // 3) 水平模糊 bloomA -> bloomB
    blurMat.uniforms.tInput.value = bloomA.texture;
    blurMat.uniforms.uStep.value.set(1.25 / bw, 0);
    quadMesh.material = blurMat;
    renderer.setRenderTarget(bloomB);
    renderer.render(quadScene, quadCam);

    // 4) 垂直模糊 bloomB -> bloomA
    blurMat.uniforms.tInput.value = bloomB.texture;
    blurMat.uniforms.uStep.value.set(0, 1.25 / bh);
    renderer.setRenderTarget(bloomA);
    renderer.render(quadScene, quadCam);

    // 5) 合成到屏幕帧缓冲
    compositeMat.uniforms.tScene.value = sceneRT.texture;
    compositeMat.uniforms.tBloom.value = bloomA.texture;
    quadMesh.material = compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
  }

  function dispose() {
    sceneRT.dispose();
    bloomA.dispose();
    bloomB.dispose();
    quadGeo.dispose();
    extractMat.dispose();
    blurMat.dispose();
    compositeMat.dispose();
  }

  return {
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; },
    resize,
    setParams,
    render,
    dispose,
  };
}
