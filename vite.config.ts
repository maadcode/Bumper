import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

function availableModelsPlugin(): Plugin {
  const virtualModuleId = 'virtual:available-models';
  const resolvedVirtualModuleId = '\0' + virtualModuleId;

  return {
    name: 'available-models-manifest',
    resolveId(id) {
      if (id === virtualModuleId) {
        return resolvedVirtualModuleId;
      }
      return undefined;
    },
    load(id) {
      if (id === resolvedVirtualModuleId) {
        const modelsDir = path.resolve(process.cwd(), 'public', 'models');
        let files: string[] = [];
        try {
          if (fs.existsSync(modelsDir)) {
            files = fs
              .readdirSync(modelsDir)
              .filter((file) => file.toLowerCase().endsWith('.glb'));
          }
        } catch {
          files = [];
        }
        return `export default ${JSON.stringify(files)};`;
      }
      return undefined;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [availableModelsPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2022',
  },
});
