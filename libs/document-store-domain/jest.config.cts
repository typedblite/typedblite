module.exports = {
  displayName: 'document-store-domain',
  preset: '../../../../jest.preset.js',
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  testEnvironment: 'node',
  coverageDirectory: '../../../../coverage/libs/platform/document-store/domain',
};
