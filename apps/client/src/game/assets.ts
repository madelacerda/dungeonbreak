import {
  Color3, LoadAssetContainerAsync, Matrix, Mesh, PBRMaterial, Quaternion, TransformNode,
  type AbstractMesh, type AnimationGroup, type AssetContainer, type Scene,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

export const HERO_MODELS = ['Knight', 'Mage', 'Rogue_Hooded'];
export const ENEMY_MODELS = ['Skeleton_Minion', 'Skeleton_Rogue', 'Skeleton_Mage', 'Skeleton_Warrior'];
export const WEAPONS = ['Skeleton_Blade', 'Skeleton_Staff', 'Skeleton_Crossbow', 'Skeleton_Axe', 'Skeleton_Shield_Large_A'];
export const PIECES = ['floor_tile_large', 'floor_tile_large_rocks', 'wall', 'wall_cracked', 'wall_broken', 'pillar_decorated', 'torch_mounted',
  'banner_patternA_red', 'banner_shield_red', 'barrel_large', 'barrel_small_stack', 'crates_stacked', 'box_stacked', 'keg_decorated', 'trunk_large_A',
  'rubble_half', 'candle_triple', 'sword_shield_broken', 'table_long_broken', 'shelves', 'coin_stack_large', 'chest_gold', 'floor_tile_grate', 'column'];

export interface CharacterInstance {
  root: TransformNode;
  anims: Map<string, AnimationGroup>;
  meshes: AbstractMesh[];
  materials: PBRMaterial[];
}

export class Assets {
  private containers = new Map<string, AssetContainer>();
  private pieceSources = new Map<string, Mesh[]>();

  constructor(private scene: Scene) {}

  async load(onProgress: (f: number) => void) {
    const all = [
      ...HERO_MODELS.map((m) => ['char', m] as const), ...ENEMY_MODELS.map((m) => ['char', m] as const),
      ...WEAPONS.map((m) => ['weapon', m] as const), ...PIECES.map((m) => ['piece', m] as const),
    ];
    let done = 0;
    await Promise.all(all.map(async ([kind, name]) => {
      const url = kind === 'piece' ? `/models/dungeon/${name}.glb` : `/models/${name}.glb`;
      const c = await LoadAssetContainerAsync(url, this.scene);
      this.containers.set(name, c);
      onProgress(++done / all.length);
    }));
  }

  /** Clones a skinned character with its own skeleton, animation groups and materials. */
  character(model: string, opts: { show?: string[]; tint?: [number, number, number]; weapons?: { file: string; hand: 'r' | 'l' }[] } = {}): CharacterInstance {
    const c = this.containers.get(model)!;
    const inst = c.instantiateModelsToScene((n) => n, true, { doNotInstantiate: true });
    const root = new TransformNode(`char-${model}`, this.scene);
    for (const r of inst.rootNodes) r.parent = root;
    const meshes = root.getChildMeshes(false);
    for (const m of meshes) {
      m.isPickable = false;
      if (opts.show && !(m as Mesh).skeleton && m.getTotalVertices() > 0) {
        const owner = m.name.replace(/_primitive\d+$/, '');
        m.setEnabled(opts.show.some((s) => owner === s || owner.startsWith(s + '.')));
      }
    }
    if (opts.weapons) {
      const nodes = root.getChildTransformNodes(false);
      for (const w of opts.weapons) {
        const slot = nodes.find((n) => n.name === `handslot.${w.hand}`);
        const wc = this.containers.get(w.file);
        if (!slot || !wc) continue;
        const wi = wc.instantiateModelsToScene((n) => n, true, { doNotInstantiate: true });
        for (const r of wi.rootNodes) {
          for (const wm of r.getChildMeshes(false)) {
            wm.parent = slot;
            wm.position.setAll(0);
            wm.rotationQuaternion = Quaternion.Identity();
            wm.scaling.setAll(1);
            wm.isPickable = false;
            meshes.push(wm);
          }
          r.dispose(true);
        }
      }
    }
    const materials = new Set<PBRMaterial>();
    for (const m of meshes) if (m.material instanceof PBRMaterial) materials.add(m.material);
    if (opts.tint) for (const mat of materials) mat.albedoColor = new Color3(...opts.tint);
    const anims = new Map<string, AnimationGroup>();
    for (const g of inst.animationGroups) {
      g.stop();
      g.enableBlending = true;
      g.blendingSpeed = 0.12;
      anims.set(g.name, g);
    }
    return { root, anims, meshes, materials: [...materials] };
  }

  /** Meshes of a static piece with its glTF transform baked in, ready to carry thin instances. */
  pieceMeshes(name: string): Mesh[] {
    const cached = this.pieceSources.get(name);
    if (cached) return cached;
    const c = this.containers.get(name);
    if (!c) return [];
    const inst = c.instantiateModelsToScene((n) => `${name}:${n}`, false, { doNotInstantiate: true });
    const out: Mesh[] = [];
    for (const r of inst.rootNodes) {
      for (const m of r.getChildMeshes(false)) {
        if (!(m instanceof Mesh) || !m.geometry) continue;
        m.setParent(null);
        m.bakeCurrentTransformIntoVertices();
        m.isPickable = false;
        out.push(m);
      }
      r.dispose(true);
    }
    this.pieceSources.set(name, out);
    return out;
  }

  /** Places many copies of a piece with one draw call per sub-mesh. */
  thin(name: string, matrices: Matrix[], opts: { shadows?: boolean } = {}) {
    if (!matrices.length) return [];
    const meshes = this.pieceMeshes(name);
    const buf = new Float32Array(matrices.length * 16);
    matrices.forEach((m, i) => m.copyToArray(buf, i * 16));
    for (const m of meshes) {
      m.thinInstanceSetBuffer('matrix', buf, 16, true);
      m.thinInstanceRefreshBoundingInfo(false);
      m.freezeWorldMatrix();
      m.receiveShadows = !!opts.shadows;
    }
    return meshes;
  }

  /** A standalone (non-instanced) copy, for animated props like the treasure chest. */
  prop(name: string): TransformNode {
    const c = this.containers.get(name)!;
    const inst = c.instantiateModelsToScene((n) => `${name}:${n}`, true, { doNotInstantiate: true });
    const root = new TransformNode(`prop-${name}`, this.scene);
    for (const r of inst.rootNodes) r.parent = root;
    return root;
  }
}
