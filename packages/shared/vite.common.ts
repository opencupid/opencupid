import path from 'path'
import os from 'os'
import { loadEnv, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import mkcert from 'vite-plugin-mkcert'
import serveStatic from 'serve-static'
import { getPackageVersion } from './version'
import { findUpSync } from './findUp'
import { z } from 'zod'
import { appConfigSchema } from './zod/config/appConfig.schema'

export const hostname = os.hostname()
export const mdnsName = hostname + '.local'

export const devCertPlugin = () =>
  mkcert({
    hosts: ['localhost', '127.0.0.1', hostname, mdnsName],
    savePath: path.join(__dirname, '../../certs'),
    keyFileName: hostname + '-key.pem',
    certFileName: hostname + '-cert.pem',
    autoUpgrade: false,
  })

/**
 * Dev-server counterpart of the production `media` container: the API returns
 * image URLs relative to MEDIA_URL_BASE, so each app must serve that path itself.
 */
export const serveMediaPlugin = (
  env: Record<string, string | undefined>,
  appDir: string
): Plugin => ({
  name: 'serve-static-media',
  configureServer(server) {
    server.middlewares.use(
      env.MEDIA_URL_BASE!,
      serveStatic(path.resolve(appDir, env.MEDIA_UPLOAD_DIR!))
    )
  },
  configurePreviewServer(server) {
    server.middlewares.use(
      env.MEDIA_URL_BASE!,
      serveStatic(path.resolve(appDir, env.MEDIA_UPLOAD_DIR!))
    )
  },
})

/**
 * Dev server config, and the `vite preview` config the e2e suite runs the
 * production build under: both proxy the backend the same way.
 */
export const server = (mode: string, env: Record<string, string | undefined>, appDir: string) => {
  const backendPort = env.BACKEND_PORT ?? '3000'
  const workerPort = env.WORKER_PORT ?? '3100'

  const proxy = {
    '/api': {
      target: `http://localhost:${backendPort}`,
      changeOrigin: true,
      secure: false,
      headers: { 'X-Admin-Authenticated': 'true' },
      configure: (proxy: any) => {
        proxy.on('proxyReq', (proxyReq: any, req: any) => {
          const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress
          if (clientIp) {
            proxyReq.setHeader('X-Forwarded-For', clientIp)
          }
        })
      },
    },
    '/bull-board': {
      target: `http://localhost:${workerPort}`,
      changeOrigin: true,
      secure: false,
      headers: { 'X-Admin-Authenticated': 'true' },
    },
    '/ws': {
      target: `ws://localhost:${backendPort}`,
      rewriteWsOrigin: true,
      ws: true,
      secure: false,
    },
    // Proxy Tolgee API through HTTPS so the browser extension can connect
    // from other LAN devices without hitting mixed-content blocks.
    // Configure the Tolgee extension API URL to https://<hostname>.local:5173
    '/v2/': {
      target: 'http://localhost:8085',
      changeOrigin: true,
    },
  }

  if (mode !== 'development') return { preview: { proxy } }

  return {
    server: {
      host: true,
      allowedHosts: ['localhost', '127.0.0.1', hostname, mdnsName],
      proxy,
      fs: {
        allow: [
          appDir,
          path.resolve(appDir, '../../packages/shared'),
          path.resolve(appDir, '../../node_modules'),
        ],
      },
    },
  }
}

export const loadProjectEnv = (mode: string) => {
  const envFile = findUpSync('.env') ?? findUpSync('.env.example')

  if (!envFile) {
    return {
      ...process.env,
    }
  }

  const envDir = path.dirname(envFile)

  return {
    ...process.env,
    ...loadEnv(mode, envDir, ''),
  }
}

export const define = (appDir: string) => {
  const appVersion = getPackageVersion(path.join(appDir, 'package.json'))

  return {
    envDir: '../../',
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
  }
}

export const runtimeConfigPlugin = (mode: string): Plugin => {
  const env = mode === 'development' ? loadProjectEnv(mode) : process.env

  const schemaKeys = Object.keys(appConfigSchema.shape)
  const envSubset = Object.fromEntries(
    schemaKeys.map((k) => [k, env[k]]).filter(([, v]) => v !== undefined)
  )
  const parseResult = appConfigSchema.safeParse(envSubset)

  if (!parseResult.success) {
    const formatted = z.treeifyError(parseResult.error)
    throw new Error(
      `Invalid __APP_CONFIG__: check your .env file.\n${JSON.stringify(formatted, null, 2)}`
    )
  }

  const configJs = `window.__APP_CONFIG__ = ${JSON.stringify(parseResult.data)};
`

  const serveConfigJs = (server: PreviewServer | ViteDevServer) => {
    server.middlewares.use((req, res, next) => {
      if (req.url === '/config.js') {
        res.setHeader('Content-Type', 'application/javascript')
        res.setHeader('Cache-Control', 'no-cache')
        res.end(configJs)
        return
      }
      next()
    })
  }

  return {
    name: 'runtime-config',
    configureServer: serveConfigJs,
    configurePreviewServer: serveConfigJs,
  }
}
