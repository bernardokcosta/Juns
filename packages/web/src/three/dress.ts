import * as THREE from 'three';
import { COLORS, TONES, type Look } from '../game/look';
import { bootsGeometry, clothes, clothesGeometry, collarGeometry, handsGeometry, headGeometry, HEAD_BONE_Y, HEAD_Y, onHead, patchGeometry, shellGeometry, silhouette, type Bareness, type Build, type Glove, type Grip, type Rig } from './body';
import { gearParts, HATS, MASKS, type GearInk } from './gear';
import { box, merge, shadowOnly, skinned, type Kit } from './kit';
import type { Field } from './sdf';
import type { Quality } from './quality';
import { EXTRAS, FACE, facePattern, grime, OUTFITS, over, padOf, PATTERN, patternOf, type Pattern } from './outfits';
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
  vec3 ink = cutFrom(uPaint, rest, ahead).rgb;
  // Pele tem poro, não trama.
  float skin = min(ink.r, ink.g);
  vec2 at = vec2(rest.x + rest.z * 0.8, rest.y);
  return ink.b * uWindow.w + mix(texture2D(uWeave, at * 9.0).r * 0.0011, texture2D(uWeave, at * 23.0 + rest.z).g * 0.00022, skin);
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
  // Para quem envia as imagens à placa antes do primeiro quadro.
  material.userData.images = [pattern.paint, pattern.map];
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${HEAD}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvRestN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${HEAD}${TOOLS}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        // Frente ou costas pelo lugar no corpo, e só na emenda pela inclinação: no alto dos ombros tudo aponta para cima.
        float ahead = smoothstep(-0.16, 0.16, vRestN.z * 0.6 + (vRest.z + 0.018) * 9.0);
        vec3 ink = cutFrom(uPaint, vRest, ahead).rgb;
        vec3 tint = mix(mix(vec3(1.0), uMain, ink.r * (1.0 - ink.g)), uTrim, ink.g * (1.0 - ink.r));
        float bare = ink.r * ink.g;
        tint = mix(tint, uSkin, bare);
        diffuseColor.rgb *= cutFrom(uTone, vRest, ahead).rgb * tint * (1.0 - uChar * 0.93);`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        /* glsl */ `
        {
          // Contorno: o pano pega luz na penugem e a pele fica avermelhada onde é fina.
          float grazing = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          material.diffuseColor *= mix(vec3(1.0 + 0.55 * grazing), vec3(1.0 + 0.3 * grazing, 1.0 - 0.18 * grazing, 1.0 - 0.28 * grazing), bare);
        }
        #include <lights_fragment_begin>`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.56, bare);');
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
  /** Troca a pose das mãos: agarradas em um cabo, no gatilho, espalmadas. */
  grip(left: Grip, right: Grip): void;
  /** Escurece tudo, de 0 a 1. */
  char(k: number): void;
  dispose(): void;
}

const onEyes = (make: () => THREE.BufferGeometry) => merge([-1, 1].map((s) => make().translate(s * 0.031, -0.0002, 0.0738)));
const EYEBALLS = onEyes(() => new THREE.SphereGeometry(0.0128, 18, 12));
const IRISES = onEyes(() => new THREE.SphereGeometry(0.013, 16, 6, 0, Math.PI * 2, 0, 0.44).rotateX(Math.PI / 2));
const PUPILS = onEyes(() => new THREE.SphereGeometry(0.0132, 12, 4, 0, Math.PI * 2, 0, 0.2).rotateX(Math.PI / 2));

const OUTLINE = new THREE.MeshBasicMaterial();
const prints = new Map<string, THREE.CanvasTexture | null>();

/** Veste o esqueleto com a aparência escolhida. */
export function dress(root: THREE.Object3D, rig: Rig, kit: Kit, look: Look, badge: { color: THREE.ColorRepresentation; number: number }, quality: Quality): Dressed {
  // De longe a malha leve é igual: o relevo e a cor vêm do molde, que só o mais leve perde.
  const coarse = quality !== 'high';
  const plain = quality === 'low';
  const mine: THREE.MeshStandardMaterial[] = [];
  const own = (color: number | THREE.Color, options: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial({ color, vertexColors: true, ...options });
    mine.push(m);
    return m;
  };
  /** Peças que fazem sombra, sempre na malha leve. */
  const casters: (() => THREE.BufferGeometry)[] = [];
  const wear = (make: (coarse: boolean) => THREE.BufferGeometry, material: THREE.Material, shadow = true) => {
    const mesh = skinned(make(coarse), material);
    mesh.bind(rig.skeleton, new THREE.Matrix4());
    if (shadow) casters.push(() => make(true));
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
  const cloth = patternMaterial(kit, patternOf(look.outfit, plain), PATTERN, 0.0042, plain, outfit.roughness);
  // O molde é um pouco cinza: compensa para a cor sair como foi escolhida.
  cloth.uniforms.uMain.value.set(color('main')).multiplyScalar(1.35);
  cloth.uniforms.uTrim.value.set(color('trim')).multiplyScalar(1.35);
  cloth.uniforms.uSkin.value.set(TONES[look.tone]!).multiplyScalar(1.5);
  mine.push(cloth.material);
  wear((light) => clothesGeometry(outfit.cut, build, light), cloth.material);
  if (outfit.cut.neck !== 'none') wear((light) => collarGeometry(outfit.cut, light), cloth.material);

  const inks = {
    leather: () => own(0x54402f, { roughness: 0.62, bumpMap: kit.paint.bumpMap, bumpScale: 0.5 }),
    steel: () => own(0x9b9c98, { roughness: 0.42, metalness: 0.85 }),
    black: () => own(0x23221f, { roughness: 0.6 }),
    main: () => own(color('main'), { roughness: 0.9, bumpMap: kit.weave, bumpScale: 0.9 }),
    trim: () => own(new THREE.Color(color('trim')).multiplyScalar(1.12), { roughness: look.outfit === 2 ? 0.62 : 0.86, bumpMap: look.outfit === 2 ? kit.paint.bumpMap : kit.weave, bumpScale: look.outfit === 2 ? 0.9 : 1 }),
    canvas: () => own(0xa09881, { roughness: 1, bumpMap: kit.weave, bumpScale: 1.2 }),
  };
  // Avental e colete são grossos: o que vai por cima deles passa mais à frente.
  const lift = look.outfit === 2 ? 0.022 : look.outfit === 3 ? 0.046 : 0;
  for (const [list, bloody, out] of [[outfit.shells, look.outfit === 2 ? 1 : 0, 0], [look.extra === TANK ? [] : EXTRAS[look.extra]!, 0, lift]] as const) {
    for (const s of list) {
      const field: Field = out ? (x, y, z) => s.field(x, y, z - Math.sign(z) * Math.min(Math.abs(z), out)) : s.field;
      const pad = padOf(outfit.cut);
      const room = (v: readonly [number, number, number], sign: number) => [v[0] + sign * pad, v[1], v[2] + sign * (pad + out)] as const;
      const make = (light: boolean) => {
        const geometry = over(outfit.cut, () => shellGeometry(`${s.key}+${out}+${pad}`, field, room(s.min, -1), room(s.max, 1), build, light, s.size));
        grime(geometry, bloody);
        return geometry;
      };
      wear(make, inks[s.ink](), (s.size ?? 1) > 0.0095);
    }
  }
  if (look.extra === TANK) rig.bones.chest.add(tank(kit));

  const boots = own(color('bootColor'), { roughness: 0.58, bumpMap: kit.paint.bumpMap, bumpScale: 0.5 });
  const bootsOf = (light: boolean) => {
    const geometry = bootsGeometry(light);
    grime(geometry, 0);
    return geometry;
  };
  wear(bootsOf, boots);

  // ── Pele ────────────────────────────────────────────────────────────────
  const mask = MASKS[look.mask]!;
  const hat = HATS[look.hat]!;
  const kind = GLOVES[look.gloves]!;
  const flesh = new THREE.Color(TONES[look.tone]!);
  const pieces: { glove: Glove; mesh: THREE.SkinnedMesh }[] = [];
  const hand = (glove: Glove, material: THREE.Material) => pieces.push({ glove, mesh: wear((light) => handsGeometry(glove, outfit.cut, build, light), material, false) });
  // Luva de dedos cortados: a mão nua aparece por baixo.
  if (kind === 'bare' || kind === 'cut') hand('bare', own(flesh, { roughness: 0.58 }));
  if (kind !== 'bare') {
    hand(kind, own(color('gloveColor'), { roughness: kind === 'long' ? 0.4 : 0.78, bumpMap: kind === 'long' ? kit.paint.bumpMap : kit.weave, bumpScale: kind === 'long' ? 0.25 : 0.7 }));
  }
  const covered = mask.covers || hat.covers;
  const shown: Bareness = covered ? 'neck' : (mask.skin ?? 'full');
  const face = patternMaterial(kit, facePattern(), FACE, 0.0016, plain, 0.6);
  face.uniforms.uSkin.value.copy(flesh).multiplyScalar(1.42);
  mine.push(face.material);
  wear((light) => headGeometry(shown, light), face.material, !covered);

  // ── Costas ──────────────────────────────────────────────────────────────
  const key = `${look.print}:${look.print === 0 || look.print === 4 ? badge.number : 0}`;
  if (!prints.has(key)) prints.set(key, backPrint(look.print, badge.number));
  const print = prints.get(key);
  if (print) {
    const base = clothes({ ...outfit.cut, folds: 0 });
    const above = outfit.shells.filter((s) => s.key === 'vest' || s.key === 'straps');
    const field = (x: number, y: number, z: number) => above.reduce((d, s) => Math.min(d, s.field(x, y, z)), base(x, y, z)) - 0.0045;
    wear(
      () => over(outfit.cut, () => patchGeometry(`${look.outfit}`, field, build, false, 0.1, 1.275)),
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
    casters.push(...gearParts(slot, index, true).filter(([ink]) => ink === 'tint' || ink === 'soft').map(([, geometry]) => () => onHead(geometry, scale)));
    for (const [ink, geometry] of gearParts(slot, index, plain)) {
      if (ink === 'soft') materials.soft ??= own(tint, { roughness: 0.96, bumpMap: kit.weave, bumpScale: 1.2 });
      if (ink === 'tint') materials.tint ??= own(tint, soft ? { roughness: 0.55, bumpMap: kit.paint.bumpMap, bumpScale: 0.35 } : { roughness: 0.52, metalness: 0.22, bumpMap: kit.paint.bumpMap, bumpScale: 0.5 });
      const mesh = new THREE.Mesh(geometry, materials[ink]);
      mesh.scale.setScalar(scale);
      mesh.receiveShadow = true;
      top.add(mesh);
    }
  };
  // Tecido colado na pele fica um pouco maior, para os lábios não furarem.
  if (!hat.covers) place('mask', look.mask, color('maskColor'), look.mask === 1 || look.mask === 8 ? 1.05 : 1);
  // Máscara mais larga pede um chapéu um pouco maior.
  place('hat', look.hat, color('hatColor'), hat.covers ? 1 : mask.bulk);
  if (!covered) {
    top.add(new THREE.Mesh(EYEBALLS, kit.eye), new THREE.Mesh(IRISES, kit.iris), new THREE.Mesh(PUPILS, kit.black));
  }

  // ── Sombra ──────────────────────────────────────────────────────────────
  const outline = skinned(silhouette([look.outfit, look.extra, build, look.hat, look.mask].join(), () => casters.map((make) => make())), OUTLINE);
  outline.bind(rig.skeleton, new THREE.Matrix4());
  outline.frustumCulled = false;
  shadowOnly(outline);
  root.add(outline);

  const clean = mine.map((m) => m.color.clone());
  return {
    grip: (left, right) => {
      for (const { glove, mesh } of pieces) mesh.geometry = handsGeometry(glove, outfit.cut, build, coarse, left, right);
    },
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
