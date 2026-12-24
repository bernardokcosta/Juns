import * as THREE from 'three';
import { COLORS, TONES, type Look } from '../game/look';
import { bootsGeometry, clothes, clothesGeometry, handsGeometry, headGeometry, HEAD_BONE_Y, HEAD_Y, patchGeometry, shellGeometry, type Build, type Glove, type Rig } from './body';
import { gearParts, HATS, MASKS, type GearInk } from './gear';
import { box, merge, type Kit } from './kit';
import type { Field } from './sdf';
import { EXTRAS, FACE, facePattern, grime, OUTFITS, PATTERN, patternOf, type Pattern } from './outfits';
import { backPrint } from './textures';

const GLOVES: readonly Glove[] = ['bare', 'work', 'long', 'cut'];
/** Tanque nas costas: o único acessório rígido. */
export const TANK = 6;

const HEAD = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestN;
`;
const TOOLS = /* glsl */ `
uniform sampler2D uPaint;
uniform sampler2D uTone;
uniform sampler2D uWeave;
uniform vec3 uMain;
uniform vec3 uTrim;
uniform vec3 uSkin;
uniform float uChar;
uniform vec4 uWindow;
vec4 cutFrom(sampler2D map, vec3 rest, float ahead) {
  vec2 uv = vec2(rest.x / uWindow.x + 0.5, (rest.y - uWindow.z) / uWindow.y);
  return mix(texture2D(map, vec2(1.0 - uv.x * 0.5, uv.y)), texture2D(map, vec2(uv.x * 0.5, uv.y)), ahead);
}
float reliefAt(vec3 rest, float ahead) {
  return cutFrom(uPaint, rest, ahead).b * uWindow.w + texture2D(uWeave, vec2(rest.x + rest.z * 0.8, rest.y) * 9.0).r * 0.0011;
}
`;

/** Roupa e pele: o molde plano é projetado de frente e de costas na pose em que o corpo foi feito. */
export function patternMaterial(kit: Kit, pattern: Pattern, window: { width: number; height: number; bottom: number }, relief: number, coarse: boolean, roughness: number) {
  const uniforms = {
    uPaint: { value: pattern.paint },
    uTone: { value: pattern.map },
    uWeave: { value: kit.weave },
    uMain: { value: new THREE.Color() },
    uTrim: { value: new THREE.Color() },
    uSkin: { value: new THREE.Color() },
    uChar: { value: 0 },
    uWindow: { value: new THREE.Vector4(window.width, window.height, window.bottom, relief) },
  };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness });
  material.customProgramCacheKey = () => `pattern${coarse}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${HEAD}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvRestN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${HEAD}${TOOLS}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        float ahead = smoothstep(-0.16, 0.16, vRestN.z);
        vec3 ink = cutFrom(uPaint, vRest, ahead).rgb;
        vec3 tint = mix(mix(vec3(1.0), uMain, ink.r * (1.0 - ink.g)), uTrim, ink.g * (1.0 - ink.r));
        tint = mix(tint, uSkin, ink.r * ink.g);
        diffuseColor.rgb *= cutFrom(uTone, vRest, ahead).rgb * tint * (1.0 - uChar * 0.93);`,
      );
    if (coarse) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `#include <normal_fragment_maps>
      {
        float h0 = reliefAt(vRest, ahead);
        vec2 dh = vec2(reliefAt(vRest + dFdx(vRest), ahead) - h0, reliefAt(vRest + dFdy(vRest), ahead) - h0);
        vec3 sx = dFdx(-vViewPosition);
        vec3 sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal);
        vec3 r2 = cross(normal, sx);
        float det = dot(sx, r1) * faceDirection;
        normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
      }`,
    );
  };
  return { material, uniforms };
}

export interface Dressed {
  /** Escurece tudo, de 0 a 1. */
  char(k: number): void;
  dispose(): void;
}

const EYEBALLS = merge([-1, 1].map((s) => new THREE.SphereGeometry(0.0135, 14, 10).translate(s * 0.031, 0.0005, 0.0775)));
const PUPILS = merge([-1, 1].map((s) => new THREE.SphereGeometry(0.0062, 10, 8).scale(1, 1, 0.4).translate(s * 0.031, 0.0005, 0.0897)));
const prints = new Map<string, THREE.CanvasTexture | null>();

/** Veste o esqueleto com a aparência escolhida. */
export function dress(root: THREE.Object3D, rig: Rig, kit: Kit, look: Look, badge: { color: THREE.ColorRepresentation; number: number }, coarse: boolean): Dressed {
  const mine: THREE.MeshStandardMaterial[] = [];
  const own = (color: number | THREE.Color, options: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial({ color, vertexColors: true, ...options });
    mine.push(m);
    return m;
  };
  const wear = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow = true) => {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(rig.skeleton, new THREE.Matrix4());
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    // A caixa da malha parada não acompanha os braços abertos nem a queda.
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  };
  const color = (part: 'main' | 'trim' | 'gloveColor' | 'bootColor' | 'hatColor' | 'maskColor') => COLORS[look[part]]!;
  const outfit = OUTFITS[look.outfit]!;
  const build = look.build as Build;

  // ── Roupa ───────────────────────────────────────────────────────────────
  const cloth = patternMaterial(kit, patternOf(look.outfit, coarse), PATTERN, 0.0042, coarse, outfit.roughness);
  // O molde é um pouco cinza: compensa para a cor sair como foi escolhida.
  cloth.uniforms.uMain.value.set(color('main')).multiplyScalar(1.35);
  cloth.uniforms.uTrim.value.set(color('trim')).multiplyScalar(1.35);
  cloth.uniforms.uSkin.value.set(TONES[look.tone]!).multiplyScalar(1.5);
  mine.push(cloth.material);
  wear(clothesGeometry(outfit.cut, build, coarse), cloth.material);

  const inks = {
    leather: () => own(0x54402f, { roughness: 0.62, bumpMap: kit.paint.bumpMap, bumpScale: 0.5 }),
    steel: () => own(0x9b9c98, { roughness: 0.42, metalness: 0.85 }),
    black: () => own(0x23221f, { roughness: 0.6 }),
    main: () => own(color('main'), { roughness: 0.9, bumpMap: kit.weave, bumpScale: 0.9 }),
    trim: () => own(new THREE.Color(color('trim')).multiplyScalar(1.12), { roughness: look.outfit === 2 ? 0.5 : 0.86, bumpMap: kit.weave, bumpScale: look.outfit === 2 ? 0.25 : 1 }),
    canvas: () => own(0xa09881, { roughness: 1, bumpMap: kit.weave, bumpScale: 1.2 }),
  };
  // Avental e colete são grossos: o que vai por cima deles passa mais à frente.
  const lift = look.outfit === 2 ? 0.022 : look.outfit === 3 ? 0.046 : 0;
  for (const [list, bloody, out] of [[outfit.shells, look.outfit === 2 ? 1 : 0, 0], [look.extra === TANK ? [] : EXTRAS[look.extra]!, 0, lift]] as const) {
    for (const s of list) {
      const field: Field = out ? (x, y, z) => s.field(x, y, z - Math.sign(z) * Math.min(Math.abs(z), out)) : s.field;
      const geometry = shellGeometry(out ? `${s.key}+${out}` : s.key, field, s.min, [s.max[0], s.max[1], s.max[2] + out], build, coarse, s.size);
      grime(geometry, bloody);
      wear(geometry, inks[s.ink](), (s.size ?? 1) > 0.0095);
    }
  }
  if (look.extra === TANK) rig.bones.chest.add(tank(kit));

  const boots = own(color('bootColor'), { roughness: 0.58, bumpMap: kit.paint.bumpMap, bumpScale: 0.5 });
  const bootsG = bootsGeometry(coarse);
  grime(bootsG, 0);
  wear(bootsG, boots);

  // ── Pele ────────────────────────────────────────────────────────────────
  const mask = MASKS[look.mask]!;
  const hat = HATS[look.hat]!;
  const kind = GLOVES[look.gloves]!;
  const flesh = new THREE.Color(TONES[look.tone]!);
  wear(
    handsGeometry(kind, outfit.cut.sleeve === 'long', coarse),
    kind === 'bare' ? own(flesh, { roughness: 0.6 }) : own(color('gloveColor'), { roughness: kind === 'long' ? 0.38 : 0.8, bumpMap: kind === 'long' ? null : kit.weave, bumpScale: 0.7 }),
    false,
  );
  const covered = mask.covers || hat.covers;
  const face = patternMaterial(kit, facePattern(), FACE, 0.0016, coarse, 0.6);
  face.uniforms.uSkin.value.copy(flesh).multiplyScalar(1.42);
  mine.push(face.material);
  wear(headGeometry(coarse), face.material, !covered);

  // ── Costas ──────────────────────────────────────────────────────────────
  const key = `${look.print}:${look.print === 0 || look.print === 4 ? badge.number : 0}`;
  if (!prints.has(key)) prints.set(key, backPrint(look.print, badge.number));
  const print = prints.get(key);
  if (print) {
    const base = clothes({ ...outfit.cut, folds: 0 });
    const over = outfit.shells.filter((s) => s.key === 'vest' || s.key === 'straps');
    const field = (x: number, y: number, z: number) => over.reduce((d, s) => Math.min(d, s.field(x, y, z)), base(x, y, z)) - 0.0045;
    wear(
      patchGeometry(`${look.outfit}`, field, build, false, 0.1, 1.285),
      own(new THREE.Color(badge.color).lerp(new THREE.Color(0xe8e0cc), 0.55), { map: print, transparent: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }),
      false,
    );
  }

  // ── Cabeça ──────────────────────────────────────────────────────────────
  const top = new THREE.Group();
  top.position.y = HEAD_Y - HEAD_BONE_Y;
  rig.bones.head.add(top);
  const place = (slot: 'hat' | 'mask', index: number, tint: number, scale: number) => {
    const soft = slot === 'hat' ? [3, 4, 8, 9, 10, 11].includes(index) : true;
    const materials: Partial<Record<GearInk, THREE.Material>> = {
      steel: kit.steel,
      dark: kit.darkSteel,
      glass: kit.glass,
      black: kit.black,
      leather: kit.leather,
      rope: kit.rope,
      lamp: kit.lamp,
    };
    for (const [ink, geometry] of gearParts(slot, index, coarse)) {
      if (ink === 'soft') materials.soft ??= own(tint, { roughness: 0.96, bumpMap: kit.weave, bumpScale: 1.2 });
      if (ink === 'tint') materials.tint ??= own(tint, soft ? { roughness: 0.55, bumpMap: kit.paint.bumpMap, bumpScale: 0.35 } : { roughness: 0.52, metalness: 0.22, bumpMap: kit.paint.bumpMap, bumpScale: 0.5 });
      const mesh = new THREE.Mesh(geometry, materials[ink]);
      mesh.scale.setScalar(scale);
      mesh.castShadow = ink === 'tint' || ink === 'soft';
      mesh.receiveShadow = true;
      top.add(mesh);
    }
  };
  // Tecido colado na pele fica um pouco maior, para os lábios não furarem.
  if (!hat.covers) place('mask', look.mask, color('maskColor'), look.mask === 1 || look.mask === 8 ? 1.05 : 1);
  // Máscara mais larga pede um chapéu um pouco maior.
  place('hat', look.hat, color('hatColor'), hat.covers ? 1 : mask.bulk);
  if (!covered) top.add(new THREE.Mesh(EYEBALLS, kit.eye), new THREE.Mesh(PUPILS, kit.black));

  const clean = mine.map((m) => m.color.clone());
  return {
    char: (k) => {
      for (const u of [cloth.uniforms, face.uniforms]) u.uChar.value = k;
      mine.forEach((m, i) => {
        if (m !== cloth.material && m !== face.material) m.color.copy(clean[i]!).multiplyScalar(1 - k * 0.93);
      });
    },
    dispose: () => {
      for (const m of mine) m.dispose();
    },
  };
}

/** Cilindro de oxigênio com válvula e correias, preso ao osso do peito. */
function tank(kit: Kit): THREE.Group {
  const g = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
  };
  const [y, z] = [0.075, -0.235];
  add(merge([-1, 1].map((s) => new THREE.CapsuleGeometry(0.056, 0.27, 6, 18).translate(s * 0.062, y, z))), kit.paintOf(0x8a6a24, 0.6, 0.5));
  add(
    merge([
      ...[-0.07, 0.09].map((dy) => box(0.25, 0.02, 0.122, 0, y + dy, z)),
      ...[-1, 1].map((s) => new THREE.CylinderGeometry(0.014, 0.018, 0.06, 10).translate(s * 0.062, y + 0.21, z)),
      box(0.15, 0.018, 0.02, 0, y + 0.225, z),
      new THREE.TorusGeometry(0.02, 0.006, 6, 14).rotateX(Math.PI / 2).translate(0, y + 0.246, z),
    ]),
    kit.darkSteel,
  );
  return g;
}
