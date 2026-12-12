import {defineConfig, type Plugin} from 'vite';

/**
 * xrblocks@0.25.0's internal WebGPUUIMaterials.js performs an optional dynamic
 * import of "@pmndrs/uikit/webgpu" inside a try/catch, but @pmndrs/uikit@1.0.77+
 * does not publish a "/webgpu" subpath export. Providing a harmless empty
 * virtual module prevents Vite 8's import-analysis plugin from throwing a fatal
 * overlay error in dev mode or emitting an unresolved bare specifier in builds.
 */
function uikitWebGpuShimPlugin(): Plugin {
  const virtualId = '\0virtual:uikit-webgpu-shim';
  return {
    name: 'uikit-webgpu-shim',
    enforce: 'pre',
    resolveId(id) {
      if (id === '@pmndrs/uikit/webgpu') {
        return virtualId;
      }
      return null;
    },
    load(id) {
      if (id === virtualId) {
        return 'export {};\n';
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [uikitWebGpuShimPlugin()],
  server: {
    hmr: false,
  },
  optimizeDeps: {
    exclude: ['@pmndrs/uikit/webgpu'],
  },
});
