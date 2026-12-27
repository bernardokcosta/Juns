import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * O desfoque do three.js corta a curva cedo demais: em volta de uma luz pequena aparece um quadrado. Aqui ela chega a
 * zero na beirada. O programa divide pela soma dos pesos, então o brilho total é o mesmo.
 */
export function roundBlur(bloom: UnrealBloomPass): void {
  for (const material of bloom.separableBlurMaterials) {
    const weights = material.uniforms.gaussianCoefficients!.value as number[];
    const bell = (i: number) => Math.exp(-2 * (i / weights.length) ** 2);
    weights.forEach((_, i) => (weights[i] = bell(i) - bell(weights.length)));
  }
}

/** Acabamento de filme: cor fria e gasta, granulado, borda escura e vermelha no perigo. */
export function gradePass(): ShaderPass {
  return new ShaderPass({
    name: 'JunsGrade',
    uniforms: {
      tDiffuse: { value: null },
      time: { value: 0 },
      danger: { value: 0 },
      flash: { value: 0 },
      aspect: { value: 1 },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float time, danger, flash, aspect; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 c = vUv - 0.5;
        float r = length(c * vec2(mix(1.0, aspect, 0.35), 1.0));
        vec2 shift = c * r * 0.006 * (1.0 + danger * 1.6 + flash * 2.2);
        vec3 col = vec3(texture2D(tDiffuse, vUv + shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - shift).b);
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(l), col, 0.86);
        col = mix(col, col * vec3(0.93, 1.02, 0.97) + vec3(0.0, 0.006, 0.008), 1.0 - l);
        col = clamp((col - 0.5) * 1.07 + 0.5, 0.0, 1.0);
        float edge = smoothstep(0.34, 0.86, r);
        col *= 1.0 - edge * 0.62;
        col += vec3(0.3, 0.01, 0.0) * smoothstep(0.3, 0.8, r) * danger;
        col += vec3(0.7, 0.85, 1.0) * flash * 0.35;
        col += (hash(vUv * vec2(1013.0, 761.0) + fract(time)) - 0.5) * 0.045;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
