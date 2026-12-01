/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo/android',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
};
