import { useTheme, type Theme } from '../app/theme';
import type { MaterialKind } from '../model/scene';
import type { RayLines } from './rays';

/** How a side of a surface is lit. */
export interface Look {
  color: string;
  metalness: number;
  roughness: number;
}

/** What of a side's drawing does not depend on the theme. */
export interface Surface {
  opacity: number;
  wireframe?: boolean;
}

/** Colours of the 3D view in one theme. CSS properties of the host do not reach them. */
export interface SceneColors {
  background: string;
  grid: { cell: string; section: string };
  /** X, Y and Z axes; three.js's own when absent. */
  axes?: readonly [string, string, string];
  /** Sky and ground light, the fixed light from above, and the one of the camera. */
  lights: { sky: string; ground: string; sun: number; camera: number };
  /** Display style per Solstice material type. spec: solstice-format.md#material */
  looks: Record<MaterialKind, Look>;
  /** Colour of back faces when "Tint back faces" is on (makes inverted meshes obvious). */
  backTint: string;
  selected: string;
  /** How far a selected object's own colour goes toward it: some is left to tell the materials apart. */
  selectedMix: number;
  /** How strongly it also glows, so that it shows from its dark side. */
  selectedGlow: number;
  /** Color a heliostat goes toward when it is off, by `offMix` (ADR 0010). */
  off: Record<'standby' | 'disabled', string>;
  offMix: number;
  /** Anchor markers (drawn on top of the geometry). spec: solstice-format.md#anchors */
  anchor: string;
  rays: Record<keyof RayLines, string>;
}

export const SURFACES: Record<MaterialKind, Surface> = {
  mirror: { opacity: 1 },
  matte: { opacity: 1 },
  dielectric: { opacity: 0.35 },
  thin_dielectric: { opacity: 0.25 },
  virtual: { opacity: 0.35, wireframe: true },
  unknown: { opacity: 1 },
};

/**
 * The lights and looks go together: seen from any side, a mirror has a
 * contrast of at least 3 to 1 with the background (`e2e/contrast.spec.ts`).
 * It is hardly metallic, since a metal mostly shows what it reflects, and here
 * there is nothing around it.
 */
export const SCENE_COLORS: Record<Theme, SceneColors> = {
  dark: {
    background: '#1d2026',
    grid: { cell: '#2c313a', section: '#4a5160' },
    lights: { sky: '#dfe8f5', ground: '#5a544e', sun: 1.2, camera: 1.4 },
    looks: {
      mirror: { color: '#cfdbe8', metalness: 0.1, roughness: 0.6 },
      matte: { color: '#a39d92', metalness: 0, roughness: 0.9 },
      dielectric: { color: '#7fc8e8', metalness: 0.1, roughness: 0.05 },
      thin_dielectric: { color: '#a8dcef', metalness: 0.1, roughness: 0.05 },
      virtual: { color: '#6cc4f0', metalness: 0, roughness: 1 },
      unknown: { color: '#d06bd0', metalness: 0, roughness: 0.8 },
    },
    backTint: '#e0603c',
    selected: '#f2b33d',
    selectedMix: 0.6,
    selectedGlow: 0.3,
    off: { standby: '#a583f5', disabled: '#ff7088' },
    offMix: 0.75,
    anchor: '#5fd18b',
    rays: {
      sunlight: '#f5c542', // the sun arrow's
      reflected: '#ff8a5c',
      normal: '#7fd4ff',
      target: '#e87bd0',
    },
  },
  light: {
    background: '#eceff4',
    grid: { cell: '#d3d8e1', section: '#adb5c3' },
    axes: ['#c62828', '#2e7d32', '#1565c0'],
    lights: { sky: '#ffffff', ground: '#8c8782', sun: 0.6, camera: 1.2 },
    looks: {
      mirror: { color: '#3b78ad', metalness: 0, roughness: 0.8 },
      matte: { color: '#7a6f62', metalness: 0, roughness: 0.9 },
      dielectric: { color: '#1f86b4', metalness: 0, roughness: 0.4 },
      thin_dielectric: { color: '#2f9ac4', metalness: 0, roughness: 0.4 },
      virtual: { color: '#0b6fa4', metalness: 0, roughness: 1 },
      unknown: { color: '#b43fb4', metalness: 0, roughness: 0.8 },
    },
    backTint: '#8e2a7a',
    selected: '#cf5200',
    selectedMix: 0.7,
    selectedGlow: 0,
    off: { standby: '#7a2fd0', disabled: '#c01840' },
    offMix: 0.8,
    anchor: '#0f7a44',
    rays: {
      sunlight: '#946200',
      reflected: '#c2410c',
      normal: '#0b6fa4',
      target: '#b0248a',
    },
  },
};

export const useSceneColors = (): SceneColors => SCENE_COLORS[useTheme()];
