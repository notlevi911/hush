"use client";

import { useEffect, useRef } from "react";
import {
  AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, MathUtils, PerspectiveCamera,
  Points, Scene, ShaderMaterial, Vector2, WebGLRenderer,
} from "three";

const vertexShader = `
  uniform float uTime;
  uniform float uScroll;
  uniform float uGust;
  uniform float uAspect;
  uniform float uPixels;
  uniform float uTouch;
  uniform vec2 uPointer;
  attribute vec3 aColor;
  attribute float aSeed;
  attribute float aSize;
  attribute float aKind;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  varying float vSpin;

  void main() {
    float gust = smoothstep(0.0, 1.0, uGust);
    vec3 point = position;
    float sway = sin(uTime * 0.53 + aSeed * 7.0 + position.y * 2.2);
    if (aKind > 1.5) {
      point.y = 1.27 - mod(1.27 - position.y + uTime * (0.035 + aSeed * 0.07) * (1.0 + gust * 0.8), 2.65);
      point.x += sway * 0.09 + gust * sign(position.x) * 0.20;
    } else {
      point.x += sway * (0.006 + aSeed * 0.013);
      point.y += cos(uTime * 0.38 + aSeed * 19.0) * 0.014;
      vec2 burst = vec2(sin(aSeed * 561.5), cos(aSeed * 341.7));
      point.xy += burst * gust * (0.20 + aSeed * 0.55);
      point.z += gust * (aSeed - 0.5);
    }

    // Project the planted strands into a common screen-space canopy at each depth.
    float plane = (8.7 - point.z) * 0.30;
    vec3 world = vec3(point.x * plane * uAspect, point.y * plane, point.z);
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
    vec2 screenPoint = clip.xy / clip.w;
    vec2 cursorDelta = screenPoint - uPointer;
    float dist = length(cursorDelta * vec2(uAspect, 1.0));
    float influence = (1.0 - smoothstep(0.02, 0.33, dist)) * uTouch;
    clip.xy += cursorDelta / max(dist, 0.035) * influence * 0.11 * clip.w;

    gl_Position = clip;
    gl_PointSize = clamp(aSize * uPixels * (9.0 / clip.w) *
      (1.0 + influence * 0.18) * (1.0 - 0.26 * gust), 1.0, 42.0);
    float breath = 0.82 + sin(uTime * (0.48 + aSeed) + aSeed * 21.0) * 0.16;
    vAlpha = (0.42 + aSeed * 0.54) * breath * (1.0 + influence * 0.78);
    vAlpha *= (1.0 - uScroll * 0.20);
    vColor = aColor;
    vKind = aKind;
    vSpin = aSeed * 6.283 + sin(uTime * (aKind > 1.5 ? 0.95 : 0.46) + aSeed) * (aKind > 1.5 ? 0.8 : 0.25);
  }
`;

const fragmentShader = `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  varying float vSpin;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    uv = mat2(cos(vSpin), -sin(vSpin), sin(vSpin), cos(vSpin)) * uv;
    float halo = exp(-dot(uv, uv) * 5.8);
    float narrow = vKind > 1.5 ? 1.85 : 1.22;
    float petal = length(vec2(uv.x * narrow, uv.y * 0.78));
    float core = 1.0 - smoothstep(0.18, 0.61, petal);
    float glint = exp(-dot(uv + vec2(0.12, 0.18), uv + vec2(0.12, 0.18)) * 14.0);
    float opacity = (core * 0.50 + halo * 0.22 + glint * 0.13) * vAlpha;
    if (opacity < 0.006) discard;
    gl_FragColor = vec4(vColor * (0.72 + core * 0.36 + glint * 0.31), opacity);
    #include <colorspace_fragment>
  }
`;

function canopyGeometry(strands: number, motes: number) {
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const seeds: number[] = [];
  const kinds: number[] = [];
  let seed = 567274;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const palette = ["#8461d0", "#ad83ec", "#d7b7ff", "#f593bd", "#d95888", "#efab73", "#ffcca5", "#8d547d"].map(value => new Color(value));
  const place = (x: number, y: number, z: number, color: Color, size: number, kind: number) => {
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    sizes.push(size);
    seeds.push(random());
    kinds.push(kind);
  };
  for (let strand = 0; strand < strands; strand++) {
    const x = MathUtils.lerp(-1.18, 1.18, random());
    const edge = Math.pow(Math.min(1.06, Math.abs(x)), 2.65);
    const head = 0.82 + random() * 0.33 + (1 - edge) * 0.08;
    const length = (0.14 + edge * 1.19) * (0.55 + random() * 0.92);
    const depth = -3.0 + random() * 5.1;
    const shade = random();
    const color = palette[shade < 0.55 ? strand % 3 : shade < 0.83 ? 3 + strand % 2 : shade < 0.94 ? 5 + strand % 2 : 7];
    const blossoms = Math.round(22 + random() * 26 + edge * 21);
    for (let layer = 0; layer < blossoms; layer++) {
      const portion = Math.pow(random(), 0.78);
      const radius = (0.018 + random() * 0.036) * (1 - 0.76 * portion);
      const twist = random() * Math.PI * 2;
      const cluster = Math.sin(portion * 18 + strand) * 0.018 + Math.cos(portion * 5) * 0.009;
      const warm = random() < 0.08 ? palette[6] : color;
      place(x + Math.cos(twist) * radius + cluster, head - length * portion + Math.sin(twist) * radius * 0.45,
        depth + (random() - 0.5) * 0.52, warm, (2.8 + random() * 10.0) * (1 - portion * 0.33), 0);
    }
  }
  for (let mote = 0; mote < motes; mote++) {
    const x = MathUtils.lerp(-1.2, 1.2, random());
    const y = MathUtils.lerp(-1.3, 1.22, random());
    if (Math.abs(x) < 0.49 && y > -0.63 && y < 0.53 && random() > 0.12) continue;
    place(x, y, -3.4 + random() * 4.7, palette[Math.floor(random() * 7)], 2.3 + 12.0 * Math.pow(random(), 2.9), 2);
  }
  const result = new BufferGeometry();
  result.setAttribute("position", new Float32BufferAttribute(positions, 3));
  result.setAttribute("aColor", new Float32BufferAttribute(colors, 3));
  result.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));
  result.setAttribute("aSeed", new Float32BufferAttribute(seeds, 1));
  result.setAttribute("aKind", new Float32BufferAttribute(kinds, 1));
  return result;
}

export default function MarketCanopy() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const element = canvas.current;
    const hero = element.parentElement;
    if (!hero) return;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas: element, alpha: true, antialias: false, powerPreference: "low-power" });
    } catch {
      return;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const scene = new Scene();
    const camera = new PerspectiveCamera(33.4, 1, 0.2, 45);
    camera.position.z = 8.7;
    const narrow = hero.clientWidth < 700;
    const geometry = canopyGeometry(narrow ? 180 : 285, narrow ? 125 : 220);
    const uniforms = {
      uTime: { value: 0 }, uScroll: { value: 0 }, uGust: { value: 0 }, uAspect: { value: 1 },
      uPixels: { value: 1 }, uTouch: { value: 0 }, uPointer: { value: new Vector2(2, 2) },
    };
    const material = new ShaderMaterial({
      uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    const cloud = new Points(geometry, material);
    cloud.frustumCulled = false;
    scene.add(cloud);
    const pointer = new Vector2(2, 2);
    let inView = true;
    let strength = 0;
    let gust = 0;
    let animation = 0;
    let last = 0;
    let sceneTime = 0;
    let scrollTarget = 0;
    let touchY: number | null = null;

    const resize = () => {
      const width = Math.max(1, hero.clientWidth);
      const height = Math.max(1, hero.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      uniforms.uAspect.value = camera.aspect;
      const dpr = Math.min(window.devicePixelRatio || 1, width < 700 ? 1.15 : 1.6);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      uniforms.uPixels.value = dpr * MathUtils.clamp(width / 1150, 0.60, 1.20);
      renderer.render(scene, camera);
    };

    const draw = (timestamp: number) => {
      animation = 0;
      if (!inView || document.hidden || media.matches) { last = 0; return; }
      const dt = last ? Math.min((timestamp - last) / 1000, 0.05) : 0;
      last = timestamp;
      sceneTime += dt * (1 - uniforms.uGust.value * 0.85);
      const t = sceneTime;
      uniforms.uTime.value = t;
      uniforms.uGust.value = MathUtils.damp(uniforms.uGust.value, gust, 5.1, dt);
      uniforms.uTouch.value = MathUtils.damp(uniforms.uTouch.value, strength, 7.2, dt);
      uniforms.uPointer.value.lerp(pointer, 1 - Math.exp(-dt * 11));
      const scroll = MathUtils.clamp(scrollTarget - hero.getBoundingClientRect().top / hero.clientHeight, 0, 1);
      uniforms.uScroll.value = MathUtils.damp(uniforms.uScroll.value, scroll, 6, dt);
      camera.position.x = Math.sin(t * 0.15) * 0.08;
      camera.position.y = Math.sin(t * 0.22) * 0.055;
      camera.position.z = 8.7 - uniforms.uScroll.value * 1.9 + uniforms.uGust.value * 0.34 - Math.sin(t * 0.20) * 0.15;
      renderer.render(scene, camera);
      animation = requestAnimationFrame(draw);
    };
    const sync = () => {
      if (media.matches || !inView || document.hidden) {
        if (animation) cancelAnimationFrame(animation);
        animation = 0;
        last = 0;
        if (media.matches) {
          uniforms.uTouch.value = 0;
          uniforms.uGust.value = 0;
          renderer.render(scene, camera);
        }
      } else if (!animation) animation = requestAnimationFrame(draw);
    };

    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const rect = hero.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2);
      strength = 1;
    };
    const leave = () => { strength = 0; };
    const action = hero.querySelector(".hero-action");
    const disperse = () => { gust = 1; };
    const gather = () => { gust = 0; };

    const travel = (delta: number) => { scrollTarget = MathUtils.clamp(scrollTarget + delta / 1900, 0, 1); };
    const wheel = (event: WheelEvent) => { if (!media.matches) travel(event.deltaY * (event.deltaMode === 1 ? 20 : 1)); };
    const touchStart = (event: TouchEvent) => { touchY = event.touches[0]?.clientY ?? null; };
    const touchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      if (touchY === null || y === undefined || media.matches) return;
      travel((touchY - y) * 2);
      touchY = y;
    };

    hero.addEventListener("wheel", wheel, { passive: true });
    hero.addEventListener("touchstart", touchStart, { passive: true });
    hero.addEventListener("touchmove", touchMove, { passive: true });
    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerleave", leave);
    action?.addEventListener("pointerenter", disperse);
    action?.addEventListener("pointerleave", gather);
    action?.addEventListener("focus", disperse);
    action?.addEventListener("blur", gather);
    document.addEventListener("visibilitychange", sync);
    media.addEventListener("change", sync);
    const size = new ResizeObserver(resize);
    const visibility = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); });
    size.observe(hero);
    visibility.observe(hero);
    resize();
    sync();

    return () => {
      if (animation) cancelAnimationFrame(animation);
      size.disconnect();
      visibility.disconnect();
      hero.removeEventListener("wheel", wheel);
      hero.removeEventListener("touchstart", touchStart);
      hero.removeEventListener("touchmove", touchMove);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", leave);
      action?.removeEventListener("pointerenter", disperse);
      action?.removeEventListener("pointerleave", gather);
      action?.removeEventListener("focus", disperse);
      action?.removeEventListener("blur", gather);
      document.removeEventListener("visibilitychange", sync);
      media.removeEventListener("change", sync);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, []);
  return <canvas className="market-canopy" ref={canvas} aria-hidden="true" />;
}
