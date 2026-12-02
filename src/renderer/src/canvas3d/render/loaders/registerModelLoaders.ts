/**
 * Registers custom `.obj` and `.fbx` `@pixi/3d` `Scene3DSource` loaders with PixiJS `Assets`.
 * Imported for side effects by `assetManager.ts`, `assetThumbnails.ts`, and `sceneManager.ts`.
 */

import { extensions } from 'pixi.js';
import { loadFbx } from './fbxLoader';
import { loadObj } from './objLoader';

let registered = false;

export function registerModelLoaders(): void {
  if (registered) return;
  registered = true;
  extensions.add(loadObj, loadFbx);
}

registerModelLoaders();
