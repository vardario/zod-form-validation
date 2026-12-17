import { configDefaults, defineWorkspace } from 'vitest/config';

// The same tests run against zod 3 (`zod`) and zod 4 (`zod-v4`, an alias of the zod 4 package).
export default defineWorkspace([
  {
    extends: './vite.config.ts',
    test: { name: 'zod3', exclude: [...configDefaults.exclude, 'src/tests/zod4-only.test.ts'] }
  },
  {
    extends: './vite.config.ts',
    test: { name: 'zod4', alias: [{ find: /^zod$/, replacement: 'zod-v4' }] }
  }
]);
