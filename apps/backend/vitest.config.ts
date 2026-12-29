import { defineConfig } from 'vitest/config'
import tsconfigPaths from 'vite-tsconfig-paths'
import { getPackageVersion } from '../../packages/shared/version'
import path from 'path'

const appVersion = getPackageVersion(path.join(__dirname, 'package.json'))
const frontendVersion = getPackageVersion(path.join(__dirname, '../frontend/package.json'))

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __FRONTEND_VERSION__: JSON.stringify(frontendVersion),
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/__tests__/**/*.ts'],
    setupFiles: ['src/test-utils/setupUnitTests.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'src/__tests__/',
        'src/__integration_tests__/',
        '**/*.d.ts',
        'prisma/',
        'dist/',
      ],
    },
  },
  server: {
    deps: { external: ['dotenv'] },
  },
  plugins: [tsconfigPaths()],
})
