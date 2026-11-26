import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

type AppTarget = 'listener' | 'admin';

const resolveAppTarget = (): AppTarget =>
  process.env.APP_TARGET === 'admin' ? 'admin' : 'listener';

/**
 * Serves admin.html directly at '/' during `dev:admin` and normalizes
 * `dist-admin/admin.html` -> `dist-admin/index.html` during `build:admin`
 * so Capacitor (`webDir: 'dist-admin'`) and static hosts load index.html cleanly.
 */
const standaloneTargetPlugin = (target: AppTarget, outDir: string): Plugin => ({
  name: 'church-radio-standalone-target',
  configureServer(server) {
    if (target !== 'admin') return;
    server.middlewares.use((req, _res, next) => {
      const rawUrl = req.url || '/';
      const pathname = rawUrl.split('?')[0];
      if (pathname === '/' || pathname === '/index.html') {
        req.url = rawUrl.replace(/^\/(index\.html)?/, '/admin.html');
      }
      next();
    });
  },
  closeBundle() {
    const outRoot = path.resolve(__dirname, outDir);
    if (target === 'admin') {
      const adminHtmlPath = path.join(outRoot, 'admin.html');
      const indexHtmlPath = path.join(outRoot, 'index.html');
      if (fs.existsSync(adminHtmlPath)) {
        fs.renameSync(adminHtmlPath, indexHtmlPath);
      }
      const listenerManifest = path.join(outRoot, 'manifest.webmanifest');
      if (fs.existsSync(listenerManifest)) {
        fs.unlinkSync(listenerManifest);
      }
    } else {
      const adminManifest = path.join(outRoot, 'manifest-admin.webmanifest');
      if (fs.existsSync(adminManifest)) {
        fs.unlinkSync(adminManifest);
      }
    }
  },
});

export default defineConfig(() => {
  const target = resolveAppTarget();
  const outDir = target === 'admin' ? 'dist-admin' : 'dist-listener';
  const entryHtml =
    target === 'admin'
      ? path.resolve(__dirname, 'admin.html')
      : path.resolve(__dirname, 'index.html');

  return {
    plugins: [react(), standaloneTargetPlugin(target, outDir)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        input: entryHtml,
      },
    },
  };
});
