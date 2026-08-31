module.exports = {
  displayName: 'graph-store-infrastructure',
  preset: '../../../../jest.preset.js',
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  testEnvironment: 'node',
  coverageDirectory: '../../../../coverage/libs/platform/graph-store/infrastructure',
};
