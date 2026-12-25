import type { MaterialKind } from '../model/scene';

export interface Look {
  color: string;
  metalness: number;
  roughness: number;
  opacity: number;
  wireframe?: boolean;
}

/** Display style per Solstice material type. spec: solstice-format.md#material */
export const LOOKS: Record<MaterialKind, Look> = {
  // Hardly metallic: a metal mostly shows what it reflects, and here there is nothing around it.
  mirror: { color: '#cfdbe8', metalness: 0.1, roughness: 0.6, opacity: 1 },
  matte: { color: '#a39d92', metalness: 0, roughness: 0.9, opacity: 1 },
  dielectric: { color: '#7fc8e8', metalness: 0.1, roughness: 0.05, opacity: 0.35 },
  thin_dielectric: { color: '#a8dcef', metalness: 0.1, roughness: 0.05, opacity: 0.25 },
  virtual: { color: '#6cc4f0', metalness: 0, roughness: 1, opacity: 0.35, wireframe: true },
  unknown: { color: '#d06bd0', metalness: 0, roughness: 0.8, opacity: 1 },
};

/** Colour of back faces when "show back faces" is on (makes inverted meshes obvious). */
export const BACK_TINT = '#e0603c';
export const SELECTED = '#f2b33d';
/** How far a selected object's own colour goes toward it: some is left to tell the materials apart. */
export const SELECTED_MIX = 0.6;
/** How strongly it also glows, so that it shows from its dark side. */
export const SELECTED_INTENSITY = 0.3;
/** Anchor markers (drawn on top of the geometry). spec: solstice-format.md#anchors */
export const ANCHOR_COLOR = '#5fd18b';
