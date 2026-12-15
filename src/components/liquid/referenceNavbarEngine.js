export function mountReferenceNavbar(root, canvas, onNavigate, initialIndex = 0) {

  const FLIGHT_ICON_PATH = "M400 552 L147 653 q-24 10 -45.5 -4.5 T80 608 v-22 q0 -12 5.5 -23 t15.5 -18 l299 -209 v-176 q0 -33 23.5 -56.5 T480 80 q33 0 56.5 23.5 T560 160 v176 l299 209 q10 7 15.5 18 t5.5 23 v22 q0 26 -21.5 40.5 T813 653 L560 552 v144 l103 72 q8 6 12.5 14.5 T680 801 v24 q0 20 -16.5 32.5 T627 864 l-147 -44 l-147 44 q-20 6 -36.5 -6.5 T280 825 v-24 q0 -10 4.5 -18.5 T297 768 l103 -72 v-144 Z";
  const flightPath2D = new Path2D(FLIGHT_ICON_PATH);

  // Match the app's theme, not the device preference: this app defaults light.
  const isLightTheme = () => !document.documentElement.matches('[data-theme="dark"], .dark') && !document.body.classList.contains('dark');
  const clamp = (v, min, max) => v < min ? min : (v > max ? max : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

  class SpringAnim {
    constructor(initial, dampingRatio = 1.0, stiffness = 300.0, threshold = 0.001) {
      this.value = initial;
      this.target = initial;
      this.velocity = 0;
      this.dampingRatio = dampingRatio;
      this.stiffness = stiffness;
      this.threshold = threshold;
      this.settled = true;
    }
    snapTo(v) {
      this.value = v;
      this.target = v;
      this.velocity = 0;
      this.settled = true;
    }
    animateTo(target) {
      this.target = target;
      this.settled = false;
    }
    step(dt) {
      if (this.settled) return this.value;
      const subSteps = 4;
      const h = Math.min(dt, 0.05) / subSteps;
      const k = this.stiffness;
      const c = 2 * this.dampingRatio * Math.sqrt(k);
      for (let i = 0; i < subSteps; i++) {
        const disp = this.value - this.target;
        const accel = -k * disp - c * this.velocity;
        this.velocity += accel * h;
        this.value += this.velocity * h;
      }
      if (Math.abs(this.value - this.target) < this.threshold && Math.abs(this.velocity) < this.threshold * 10) {
        this.value = this.target;
        this.velocity = 0;
        this.settled = true;
      }
      return this.value;
    }
  }

  // WebGL2 Engine
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) {
    return null;
  }

  const QUAD_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 aPos;
  out vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }`;

  const RECT_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec2 aPos;
  uniform vec2 uResolution;
  uniform vec2 uCenter;
  uniform vec2 uSize;
  uniform vec2 uScale;
  uniform float uPad;
  out vec2 vLocalCoord;
  void main() {
    vec2 halfSize = uSize * 0.5;
    vec2 localCentered = aPos * (halfSize + vec2(uPad));
    vLocalCoord = localCentered + halfSize;
    vec2 screen = uCenter + localCentered * uScale;
    vec2 ndc = vec2(screen.x / uResolution.x * 2.0 - 1.0, 1.0 - screen.y / uResolution.y * 2.0);
    gl_Position = vec4(ndc, 0.0, 1.0);
  }`;

  const BLUR_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform vec2 uTexelSize;
  uniform vec2 uDirection;
  uniform float uRadius;
  out vec4 outColor;
  void main() {
    if (uRadius <= 0.05) {
      outColor = texture(uTex, vUv);
      return;
    }
    float sigma = max(uRadius * 0.55, 0.5);
    float twoSigmaSq = 2.0 * sigma * sigma;
    vec4 acc = vec4(0.0);
    float wSum = 0.0;
    float stepSize = max(uRadius * 1.5 / 8.0, 1.0);
    for (int i = -8; i <= 8; i++) {
      float d = float(i) * stepSize;
      float w = exp(-(d * d) / twoSigmaSq);
      vec2 sampleUv = clamp(vUv + uDirection * uTexelSize * d, vec2(0.0005), vec2(0.9995));
      acc += texture(uTex, sampleUv) * w;
      wSum += w;
    }
    outColor = acc / wSum;
  }`;

  const BLIT_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform float uFlipY;
  out vec4 outColor;
  void main() {
    vec2 uv = vec2(vUv.x, uFlipY > 0.5 ? 1.0 - vUv.y : vUv.y);
    outColor = texture(uTex, uv);
  }`;

  const SHADOW_FS = `#version 300 es
  precision highp float;
  in vec2 vLocalCoord;
  uniform vec2 uSize;
  uniform vec4 uCornerRadii;
  uniform float uShadowRadius;
  uniform vec2 uShadowOffset;
  uniform vec4 uShadowColor;
  uniform float uAlpha;
  out vec4 outColor;

  float radiusAt(vec2 centeredCoord, vec4 radii) {
    if (centeredCoord.x >= 0.0) {
      if (centeredCoord.y <= 0.0) return radii.y;
      else return radii.z;
    } else {
      if (centeredCoord.y <= 0.0) return radii.x;
      else return radii.w;
    }
  }
  float sdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
    vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
    float outside = length(max(cornerCoord, 0.0)) - radius;
    float inside = min(max(cornerCoord.x, cornerCoord.y), 0.0);
    return outside + inside;
  }
  void main() {
    vec2 halfSize = uSize * 0.5;
    vec2 centeredCoord = vLocalCoord - halfSize;
    float sdShape = sdRoundedRect(centeredCoord, halfSize, radiusAt(centeredCoord, uCornerRadii));
    vec2 sc = centeredCoord - uShadowOffset;
    float sdShadow = sdRoundedRect(sc, halfSize, radiusAt(sc, uCornerRadii));
    float sigma = max(uShadowRadius * 0.5, 0.5);
    float blur = 1.0 - smoothstep(-sigma * 1.4, sigma * 1.8, sdShadow);
    float outsideMask = smoothstep(-1.0, 0.5, sdShape);
    float a = blur * outsideMask * uShadowColor.a * uAlpha;
    outColor = vec4(uShadowColor.rgb * a, a);
  }`;

  const GLASS_FS = `#version 300 es
  precision highp float;
  in vec2 vLocalCoord;

  uniform sampler2D uBackdrop;
  uniform vec2 uResolution;
  uniform vec2 uCenter;
  uniform vec2 uSize;
  uniform vec2 uScale;
  uniform vec4 uCornerRadii;

  uniform float uRefractionHeight;
  uniform float uRefractionAmount;
  uniform float uChromaticAberration;
  uniform float uSaturation;

  uniform vec4 uSurfaceColor;
  uniform vec4 uSurfaceColor2;

  uniform float uInnerShadowRadius;
  uniform vec2 uInnerShadowOffset;
  uniform vec4 uInnerShadowColor;
  uniform float uInnerShadowAlpha;

  uniform float uHighlightAlpha;
  uniform float uInteractiveProgress;
  uniform vec2 uInteractivePos;

  out vec4 outColor;

  float radiusAt(vec2 centeredCoord, vec4 radii) {
    if (centeredCoord.x >= 0.0) {
      if (centeredCoord.y <= 0.0) return radii.y;
      else return radii.z;
    } else {
      if (centeredCoord.y <= 0.0) return radii.x;
      else return radii.w;
    }
  }

  float sdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
    vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
    float outside = length(max(cornerCoord, 0.0)) - radius;
    float inside = min(max(cornerCoord.x, cornerCoord.y), 0.0);
    return outside + inside;
  }

  vec2 gradSdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
    vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
    if (cornerCoord.x >= 0.0 || cornerCoord.y >= 0.0) {
      vec2 m = max(cornerCoord, 0.0);
      float len = length(m);
      return sign(coord) * (len > 1e-6 ? m / len : vec2(0.0));
    } else {
      float gradX = step(cornerCoord.y, cornerCoord.x);
      return sign(coord) * vec2(gradX, 1.0 - gradX);
    }
  }

  float circleMap(float x) {
    return 1.0 - sqrt(max(0.0, 1.0 - x * x));
  }

  vec4 sampleBackdropLocal(vec2 localCoord) {
    vec2 halfSize = uSize * 0.5;
    vec2 screen = uCenter + (localCoord - halfSize) * uScale;
    vec2 uv = vec2(screen.x / uResolution.x, 1.0 - screen.y / uResolution.y);
    return texture(uBackdrop, clamp(uv, vec2(0.0005), vec2(0.9995)));
  }

  vec3 applyVibrancy(vec3 rgb, float saturation) {
    float invSat = 1.0 - saturation;
    float r = 0.213 * invSat;
    float g = 0.715 * invSat;
    float b = 0.072 * invSat;
    return clamp(vec3(
      (r + saturation) * rgb.r + g * rgb.g + b * rgb.b,
      r * rgb.r + (g + saturation) * rgb.g + b * rgb.b,
      r * rgb.r + g * rgb.g + (b + saturation) * rgb.b
    ), 0.0, 1.0);
  }

  void main() {
    vec2 halfSize = uSize * 0.5;
    vec2 centeredCoord = vLocalCoord - halfSize;
    float radius = radiusAt(centeredCoord, uCornerRadii);
    float sd = sdRoundedRect(centeredCoord, halfSize, radius);

    float shapeAlpha = smoothstep(0.5, -0.5, sd);
    if (shapeAlpha <= 0.001) discard;

    vec4 color;
    if (uRefractionHeight > 0.001 && uRefractionAmount > 0.001 && -sd < uRefractionHeight) {
      float sdClamped = min(sd, 0.0);
      float d = circleMap(clamp(1.0 - (-sdClamped) / uRefractionHeight, 0.0, 1.0)) * (-uRefractionAmount);
      float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
      vec2 baseGrad = gradSdRoundedRect(centeredCoord, halfSize, gradRadius);
      vec2 grad = length(baseGrad) > 1e-5 ? normalize(baseGrad) : vec2(0.0);
      vec2 refractedCoord = vLocalCoord + d * grad;

      if (uChromaticAberration > 0.001) {
        float dispersionIntensity = uChromaticAberration * ((centeredCoord.x * centeredCoord.y) / max(halfSize.x * halfSize.y, 1.0));
        vec2 dispersedCoord = d * grad * dispersionIntensity;

        color = vec4(0.0);
        vec4 red    = sampleBackdropLocal(refractedCoord + dispersedCoord);
        color.r += red.r / 3.5; color.a += red.a / 7.0;

        vec4 orange = sampleBackdropLocal(refractedCoord + dispersedCoord * (2.0 / 3.0));
        color.r += orange.r / 3.5; color.g += orange.g / 7.0; color.a += orange.a / 7.0;

        vec4 yellow = sampleBackdropLocal(refractedCoord + dispersedCoord * (1.0 / 3.0));
        color.r += yellow.r / 3.5; color.g += yellow.g / 3.5; color.a += yellow.a / 7.0;

        vec4 green  = sampleBackdropLocal(refractedCoord);
        color.g += green.g / 3.5; color.a += green.a / 7.0;

        vec4 cyan   = sampleBackdropLocal(refractedCoord - dispersedCoord * (1.0 / 3.0));
        color.g += cyan.g / 3.5; color.b += cyan.b / 3.0; color.a += cyan.a / 7.0;

        vec4 blue   = sampleBackdropLocal(refractedCoord - dispersedCoord * (2.0 / 3.0));
        color.b += blue.b / 3.0; color.a += blue.a / 7.0;

        vec4 purple = sampleBackdropLocal(refractedCoord - dispersedCoord);
        color.r += purple.r / 7.0; color.b += purple.b / 3.0; color.a += purple.a / 7.0;
      } else {
        color = sampleBackdropLocal(refractedCoord);
      }
    } else {
      color = sampleBackdropLocal(vLocalCoord);
    }

    color.rgb = applyVibrancy(color.rgb, uSaturation);

    // The sampled texture is premultiplied. Composite each glass tint over
    // it, including alpha, instead of painting an opaque rectangle.
    if (uSurfaceColor.a > 0.001) {
      color.rgb = mix(color.rgb, uSurfaceColor.rgb, uSurfaceColor.a);
      color.a = mix(color.a, 1.0, uSurfaceColor.a);
    }
    if (uSurfaceColor2.a > 0.001) {
      color.rgb = mix(color.rgb, uSurfaceColor2.rgb, uSurfaceColor2.a);
      color.a = mix(color.a, 1.0, uSurfaceColor2.a);
    }

    if (uInnerShadowAlpha > 0.001 && uInnerShadowRadius > 0.01) {
      vec2 sc = centeredCoord - uInnerShadowOffset;
      float sdS = sdRoundedRect(sc, halfSize, radiusAt(sc, uCornerRadii));
      float innerShade = smoothstep(-uInnerShadowRadius * 1.1, uInnerShadowRadius * 0.25, sdS);
      float shade = innerShade * uInnerShadowColor.a * uInnerShadowAlpha;
      color.rgb = mix(color.rgb, uInnerShadowColor.rgb, shade);
      color.a = mix(color.a, 1.0, shade);
    }

    if (uHighlightAlpha > 0.001) {
      float rim = smoothstep(-1.65, -0.13, sd) * shapeAlpha;
      float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
      vec2 grad = gradSdRoundedRect(centeredCoord, halfSize, gradRadius);
      vec2 normal = vec2(0.70710678, 0.70710678);
      float intensity = abs(dot(grad, normal));
      float shine = 0.5 * intensity * uHighlightAlpha * rim;
      color.rgb = mix(color.rgb, vec3(1.0), shine);
      color.a = mix(color.a, 1.0, shine);
    }

    if (uInteractiveProgress > 0.001) {
      float rad = min(uSize.x, uSize.y) * 1.5;
      float dist = distance(vLocalCoord, clamp(uInteractivePos, vec2(0.0), uSize));
      float intensity = smoothstep(rad, rad * 0.5, dist);
      float shine = (0.08 + 0.15 * intensity) * uInteractiveProgress;
      color.rgb = mix(color.rgb, vec3(1.0), shine);
      color.a = mix(color.a, 1.0, shine);
    }

    outColor = color * shapeAlpha;
  }`;

  function createProgram(vsSrc, fsSrc) {
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(prog, i);
      u[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return { prog, u };
  }

  const P = {
    blur: createProgram(QUAD_VS, BLUR_FS),
    blit: createProgram(QUAD_VS, BLIT_FS),
    shadow: createProgram(RECT_VS, SHADOW_FS),
    glass: createProgram(RECT_VS, GLASS_FS),
  };

  const quadVao = gl.createVertexArray();
  gl.bindVertexArray(quadVao);
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  function createFBO(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  function resizeFBO(t, w, h) {
    if (t.w === w && t.h === h) return;
    t.w = w; t.h = h;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  let viewW = 1, viewH = 1, dpr = 1, fbW = 1, fbH = 1;
  const FBO = {
    backdrop: createFBO(1, 1),
    exported: createFBO(1, 1),
    blurA: createFBO(1, 1),
    blurB: createFBO(1, 1),
  };

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = Math.max(1, canvas.clientWidth);
    viewH = Math.max(1, canvas.clientHeight);
    fbW = Math.round(viewW * dpr);
    fbH = Math.round(viewH * dpr);
    if (canvas.width !== fbW || canvas.height !== fbH || FBO.backdrop.w !== fbW || FBO.backdrop.h !== fbH) {
      canvas.width = fbW;
      canvas.height = fbH;
      resizeFBO(FBO.backdrop, fbW, fbH);
      resizeFBO(FBO.exported, fbW, fbH);
      resizeFBO(FBO.blurA, Math.max(1, Math.round(fbW * 0.5)), Math.max(1, Math.round(fbH * 0.5)));
      resizeFBO(FBO.blurB, Math.max(1, Math.round(fbW * 0.5)), Math.max(1, Math.round(fbH * 0.5)));
    }
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  const dynCanvas = document.createElement('canvas');
  const dynCtx = dynCanvas.getContext('2d');
  const dynTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, dynTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  function bindFBO(target) {
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.w, target.h);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, fbW, fbH);
    }
  }

  function blitTex(srcTex, targetFBO, flipY = false, blend = false) {
    bindFBO(targetFBO);
    if (blend) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.disable(gl.BLEND);
    }
    gl.useProgram(P.blit.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(P.blit.u.uTex, 0);
    gl.uniform1f(P.blit.u.uFlipY, flipY ? 1.0 : 0.0);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  let lastBlurSource = null, lastBlurRadius = -1;
  function getBlurredTex(sourceTex, blurRadiusCss) {
    if (blurRadiusCss <= 0.05) return sourceTex;
    if (lastBlurSource === sourceTex && Math.abs(lastBlurRadius - blurRadiusCss) < 0.05) return FBO.blurB.tex;
    lastBlurSource = sourceTex;
    lastBlurRadius = blurRadiusCss;
    const rPx = blurRadiusCss * dpr * 0.5;
    gl.disable(gl.BLEND);
    gl.useProgram(P.blur.prog);
    gl.bindVertexArray(quadVao);

    bindFBO(FBO.blurA);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.uniform1i(P.blur.u.uTex, 0);
    gl.uniform2f(P.blur.u.uTexelSize, 1.0 / FBO.blurA.w, 1.0 / FBO.blurA.h);
    gl.uniform2f(P.blur.u.uDirection, 1.0, 0.0);
    gl.uniform1f(P.blur.u.uRadius, rPx);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    bindFBO(FBO.blurB);
    gl.bindTexture(gl.TEXTURE_2D, FBO.blurA.tex);
    gl.uniform2f(P.blur.u.uDirection, 0.0, 1.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return FBO.blurB.tex;
  }

  function drawGlassRect(opts) {
    const {
      targetFBO = null,
      sourceTex = FBO.backdrop.tex,
      cx, cy, w, h,
      scaleX = 1, scaleY = 1,
      cornerRadius = Math.min(w, h) * 0.5,
      blur = 0,
      refractionHeight = 0,
      refractionAmount = 0,
      chromaticAberration = 0,
      saturation = 1,
      surface = [0, 0, 0, 0],
      surface2 = [0, 0, 0, 0],
      shadowAlpha = 1,
      innerShadowRadius = 0,
      innerShadowAlpha = 0,
      highlightAlpha = 1,
      interactiveProgress = 0,
      interactivePos = [0, 0],
    } = opts;

    const r = Math.min(cornerRadius, Math.min(w, h) * 0.5);
    const tex = getBlurredTex(sourceTex, blur);

    bindFBO(targetFBO);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(quadVao);

    if (shadowAlpha > 0.001) {
      gl.useProgram(P.shadow.prog);
      gl.uniform2f(P.shadow.u.uResolution, viewW, viewH);
      gl.uniform2f(P.shadow.u.uCenter, cx, cy);
      gl.uniform2f(P.shadow.u.uSize, w, h);
      gl.uniform2f(P.shadow.u.uScale, scaleX, scaleY);
      gl.uniform1f(P.shadow.u.uPad, 52);
      gl.uniform4f(P.shadow.u.uCornerRadii, r, r, r, r);
      gl.uniform1f(P.shadow.u.uShadowRadius, 24);
      gl.uniform2f(P.shadow.u.uShadowOffset, 0, 4);
      gl.uniform4f(P.shadow.u.uShadowColor, 0, 0, 0, 0.1);
      gl.uniform1f(P.shadow.u.uAlpha, shadowAlpha);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.useProgram(P.glass.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(P.glass.u.uBackdrop, 0);
    gl.uniform2f(P.glass.u.uResolution, viewW, viewH);
    gl.uniform2f(P.glass.u.uCenter, cx, cy);
    gl.uniform2f(P.glass.u.uSize, w, h);
    gl.uniform2f(P.glass.u.uScale, scaleX, scaleY);
    gl.uniform1f(P.glass.u.uPad, 1.5);
    gl.uniform4f(P.glass.u.uCornerRadii, r, r, r, r);
    gl.uniform1f(P.glass.u.uRefractionHeight, refractionHeight);
    gl.uniform1f(P.glass.u.uRefractionAmount, refractionAmount);
    gl.uniform1f(P.glass.u.uChromaticAberration, chromaticAberration);
    gl.uniform1f(P.glass.u.uSaturation, saturation);
    gl.uniform4f(P.glass.u.uSurfaceColor, surface[0], surface[1], surface[2], surface[3]);
    gl.uniform4f(P.glass.u.uSurfaceColor2, surface2[0], surface2[1], surface2[2], surface2[3]);
    gl.uniform1f(P.glass.u.uInnerShadowRadius, innerShadowRadius);
    gl.uniform2f(P.glass.u.uInnerShadowOffset, 0, innerShadowRadius);
    gl.uniform4f(P.glass.u.uInnerShadowColor, 0, 0, 0, 0.15);
    gl.uniform1f(P.glass.u.uInnerShadowAlpha, innerShadowAlpha);
    gl.uniform1f(P.glass.u.uHighlightAlpha, highlightAlpha);
    gl.uniform1f(P.glass.u.uInteractiveProgress, interactiveProgress);
    gl.uniform2f(P.glass.u.uInteractivePos, interactivePos[0], interactivePos[1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // =========================================================================
  // LiquidBottomTabs (4 Tabs)
  // =========================================================================
  const ITEMS=[{id:'home',label:'Beranda'},{id:'search',label:'Cari'},{id:'library',label:'Koleksi'},{id:'profile',label:'Profil'}];
  const TABS_COUNT = ITEMS.length;
  const drawTabIcon = (ctx, id) => {
      ctx.save();
      if (id === 'home') {
        ctx.beginPath();
        const p = new Path2D('M11.05 2.6a1.6 1.6 0 0 1 1.9 0l8.4 6.9c.35.29.55.72.55 1.17v8.83A2.5 2.5 0 0 1 19.4 22h-3.53a1 1 0 0 1-1-1v-5.15a2.87 2.87 0 0 0-5.74 0V21a1 1 0 0 1-1 1H4.6a2.5 2.5 0 0 1-2.5-2.5V10.67c0-.45.2-.88.55-1.17z');
        ctx.translate(-14, -22);
        ctx.scale(28 / 24, 28 / 24);
        ctx.translate(0, 2);
        ctx.fill(p);
      } else if (id === 'search') {
        ctx.translate(-14, -22);
        ctx.scale(28 / 24, 28 / 24);
        ctx.translate(0, 2);
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.strokeStyle = ctx.fillStyle;
        ctx.beginPath();
        ctx.arc(11, 11, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(16, 16);
        ctx.lineTo(20, 20);
        ctx.stroke();
      } else if (id === 'profile') {
        ctx.translate(-14, -22);
        ctx.scale(28 / 960, 28 / 960);
        ctx.translate(0, 960);
        ctx.fill(new Path2D('M480-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47ZM160-160v-112q0-34 17.5-62.5T224-378q62-31 126-46.5T480-440q66 0 130 15.5T736-378q29 15 46.5 43.5T800-272v112H160Z'));
      } else {
        ctx.translate(-14, -22);
        ctx.scale(28 / 24, 28 / 24);
        ctx.translate(0, 2);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = ctx.fillStyle;
        ctx.beginPath();
        ctx.roundRect(6, 3, 12, 18, 3);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(11, 14, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      ctx.restore();
    };
  const row = document.createElement('div');
  row.className = 'liquid-tabs-row';

  const valueAnim = new SpringAnim(initialIndex, 1.0, 1000, 0.001);
  const velAnim = new SpringAnim(0, 0.5, 300, 0.01);
  const pressAnim = new SpringAnim(0, 1.0, 1000, 0.001);
  const scaleXAnim = new SpringAnim(1.0, 0.6, 250, 0.001);
  const scaleYAnim = new SpringAnim(1.0, 0.7, 250, 0.001);
  const offsetAnim = new SpringAnim(0, 1.0, 300, 0.5);
  const iPressAnim = new SpringAnim(0, 0.5, 300, 0.001);

  let isPressed = false, pendingRelease = false;
  const press = () => {
    isPressed = true; pendingRelease = false;
    pressAnim.animateTo(1);
    scaleXAnim.animateTo(78 / 56);
    scaleYAnim.animateTo(78 / 56);
  };
  const release = () => { isPressed = false; pendingRelease = true; };
  const animateToTab = idx => {
    press();
    valueAnim.animateTo(clamp(idx, 0, TABS_COUNT - 1));
    velAnim.animateTo(0);
    release();
  };

  for (let i = 0; i < TABS_COUNT; i++) {
    const tab = document.createElement('div');
    tab.className = 'liquid-tab-item';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-label', ITEMS[i].label);
    tab.tabIndex = i === initialIndex ? 0 : -1;
    tab.addEventListener('click', () => { animateToTab(i); onNavigate(ITEMS[i].id); });
    tab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tab.click(); } });
    row.appendChild(tab);
  }

  const pillHit = document.createElement('div');
  pillHit.className = 'liquid-tabs-pill-hit';
  root.appendChild(row);
  root.appendChild(pillHit);

  let dragging = false, lastX = 0;
  pillHit.addEventListener('pointerdown', e => {
    dragging = true; lastX = e.clientX;
    pillHit.setPointerCapture(e.pointerId);
    press();
    iPressAnim.animateTo(1);
  });
  pillHit.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    const tabW = (root.offsetWidth - 8) / TABS_COUNT;
    valueAnim.animateTo(clamp(valueAnim.target + dx / tabW, 0, TABS_COUNT - 1));
    offsetAnim.snapTo(offsetAnim.value + dx);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    const target = clamp(Math.round(valueAnim.target), 0, TABS_COUNT - 1);
    animateToTab(target);
    onNavigate(ITEMS[target].id);
    offsetAnim.animateTo(0);
    iPressAnim.animateTo(0);
  };
  pillHit.addEventListener('pointerup', endDrag);
  pillHit.addEventListener('pointercancel', endDrag);

  let panelOffset = 0, panelScale = 1, tabW = 80;

  let raf = 0, stopped = false;
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    resizeCanvas();
    lastBlurSource = null;
    lastBlurRadius = -1;

    // Update physics
    const oldV = valueAnim.value;
    const newV = valueAnim.step(dt);
    if (dt > 0.0001) {
      const instVel = ((newV - oldV) / dt) / (TABS_COUNT - 1);
      if (Math.abs(newV - oldV) > 1e-6) velAnim.animateTo(instVel);
      else if (!isPressed) velAnim.animateTo(0);
    }
    velAnim.step(dt);
    if (pendingRelease && Math.abs(valueAnim.value - valueAnim.target) <= (TABS_COUNT - 1) * 0.025) {
      pendingRelease = false;
      pressAnim.animateTo(0);
      scaleXAnim.animateTo(1.0);
      scaleYAnim.animateTo(1.0);
    }
    pressAnim.step(dt);
    scaleXAnim.step(dt);
    scaleYAnim.step(dt);
    offsetAnim.step(dt);
    iPressAnim.step(dt);

    const w = root.offsetWidth || 300;
    tabW = (w - 8) / TABS_COUNT;
    const frac = clamp(offsetAnim.value / Math.max(1, w), -1, 1);
    panelOffset = 4 * Math.sign(frac) * easeOutCubic(Math.abs(frac));
    panelScale = lerp(1, 1 + 16 / Math.max(1, w), pressAnim.value);
    row.style.transform = `translate3d(${panelOffset.toFixed(2)}px, 0, 0) scale(${panelScale.toFixed(4)})`;
    root.parentElement.style.setProperty('--reference-glass-transform', row.style.transform);
    pillHit.style.width = tabW + 'px';
    pillHit.style.transform = `translate3d(${(valueAnim.value * tabW + panelOffset).toFixed(2)}px, 0, 0)`;

    // The live page is blurred by the CSS glass layer; WebGL remains transparent.
    bindFBO(null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const rect = root.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const r = { left: rect.left - canvasRect.left, top: rect.top - canvasRect.top };
    const h = root.offsetHeight || 72;
    const cy = r.top + h * 0.5;
    const light = isLightTheme();
    const progress = pressAnim.value;

    // The export buffer contains only the active blue labels. It must stay
    // transparent so the real blurred page can show through the glass.
    bindFBO(FBO.exported);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const drawTabsLayer = (fillCss, tabScale, maskPill = false) => {
      if (dynCanvas.width !== fbW || dynCanvas.height !== fbH) {
        dynCanvas.width = fbW;
        dynCanvas.height = fbH;
      }
      dynCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dynCtx.clearRect(0, 0, viewW, viewH);
      dynCtx.font = '400 13px -apple-system, BlinkMacSystemFont, "Roboto", sans-serif';
      dynCtx.textAlign = 'center';
      dynCtx.textBaseline = 'middle';
      for (let i = 0; i < TABS_COUNT; i++) {
        const tcx = r.left + 4 + (i + 0.5) * tabW + panelOffset;
        dynCtx.save();
        dynCtx.fillStyle = fillCss;
        dynCtx.translate(tcx, cy);
        dynCtx.scale(tabScale, tabScale);
        drawTabIcon(dynCtx, ITEMS[i].id);
        dynCtx.fillText(ITEMS[i].label, 0, 14);
        dynCtx.restore();
      }
      if (maskPill) {
        // The original lens refracts a blue copy of the labels. Remove the
        // black copy underneath the lens so it cannot appear as double text.
        dynCtx.save();
        dynCtx.globalCompositeOperation = 'destination-out';
        dynCtx.translate(pillCx, cy);
        dynCtx.scale(sx, sy);
        dynCtx.beginPath();
        dynCtx.roundRect(-tabW / 2 - 1, -(h - 8) / 2 - 1, tabW + 2, h - 6, (h - 8) / 2 + 1);
        dynCtx.fill();
        dynCtx.restore();
      }
      gl.bindTexture(gl.TEXTURE_2D, dynTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, dynCanvas);
    };

    const pillCx = r.left + 4 + (valueAnim.value + 0.5) * tabW + panelOffset;
    const vel = velAnim.value / 10;
    const sx = scaleXAnim.value / (1 - clamp(vel * 0.75, -0.2, 0.2));
    const sy = scaleYAnim.value * (1 - clamp(vel * 0.25, -0.2, 0.2));
    const restSurf = light ? [0, 0, 0, 0.1 * (1 - progress)] : [1, 1, 1, 0.1 * (1 - progress)];

    // Preserve the original refraction at the lens edge while masking the
    // normal-colour labels beneath it. Both layers are drawn only once.
    drawTabsLayer(light ? '#000000' : '#FFFFFF', panelScale * 1.06, true);
    blitTex(dynTex, null, true, true);
    drawTabsLayer(light ? '#0088FF' : '#0091FF', 1.06 * lerp(1, 1.2, progress));
    blitTex(dynTex, FBO.exported, true, true);

    drawGlassRect({
      targetFBO: null,
      sourceTex: FBO.exported.tex,
      cx: pillCx, cy, w: tabW, h: h - 8,
      scaleX: sx, scaleY: sy,
      cornerRadius: (h - 8) / 2,
      refractionHeight: 10 * progress,
      refractionAmount: 14 * progress,
      chromaticAberration: progress > 0.01 ? 1.0 : 0.0,
      highlightAlpha: progress,
      shadowAlpha: progress,
      innerShadowRadius: 8 * progress,
      innerShadowAlpha: progress,
      surface: restSurf,
      surface2: [0, 0, 0, 0.03 * progress],
    });

    if (!stopped) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return {
    select(index) {
      if (index !== valueAnim.target) animateToTab(index);
      row.querySelectorAll('[role="tab"]').forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
      });
    },
    destroy() {
      stopped = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resizeCanvas);
      root.replaceChildren();
      Object.values(FBO).forEach(({ fbo, tex }) => { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); });
      Object.values(P).forEach(({ prog }) => gl.deleteProgram(prog));
      gl.deleteTexture(dynTex);
      gl.deleteBuffer(quadBuf); gl.deleteVertexArray(quadVao);
    },
  };
}
