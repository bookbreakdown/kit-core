module.exports = {
  ...require('./jest.config'),
  testMatch: ['**/__tests__/**/*.parity.tsx'],
  testTimeout: 60000,
};
