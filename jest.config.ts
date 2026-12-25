import { revisionSources } from './scripts/revisionSources'
import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  globals: { __EFFECT_REVISIONS__: revisionSources() },
  testEnvironment: 'jsdom',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transformIgnorePatterns: ['/node_modules/(?!@shaderfrog/glsl-parser/)'],
  testPathIgnorePatterns: ['/node_modules/', '/tests/browser/'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: [
    '**/*.test.ts',
    '**/*.test.tsx',
    '**/*.spec.ts',
    '**/*.spec.tsx'
  ],
  transform: {
    '^.+\\.(ts|tsx)$': 'ts-jest',
    '^.+\\.js$': ['babel-jest', { plugins: ['@babel/plugin-transform-modules-commonjs'] }]
  }
};

export default config; 