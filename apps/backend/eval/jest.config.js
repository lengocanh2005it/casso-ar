module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '..',
  roots: ['<rootDir>/eval'],
  // Suite files are *.eval.ts (they run scenarios); harness unit tests are
  // *.spec.ts, the repo's unit-test suffix, so Biome's spec override applies.
  // The backend's own jest config only scans src/, so these stay out of the
  // root `pnpm test` run.
  testRegex: '(\\.eval\\.ts|\\.spec\\.ts)$',
  transform: {
    '^.+\\.(t|j)s$': '@swc/jest',
  },
  testEnvironment: 'node',
};
