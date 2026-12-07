// Pure Connect logic QA. No React Native rendering or native SDK claim.
module.exports = {
  rootDir: '../..',
  testEnvironment: 'node',
  transform: {'^.+\\.[cm]?[jt]s$': '<rootDir>/scripts/connect-qa/typescript-transform.cjs'},
  moduleNameMapper: {
    '^@/lib/supabase$': '<rootDir>/scripts/connect-qa/supabase-mock.cjs',
    '^@react-native-async-storage/async-storage$': '<rootDir>/scripts/connect-qa/async-storage-mock.cjs',
    '^@/(.*)$': '<rootDir>/src/$1'
  },
  moduleFileExtensions: ['ts','tsx','mjs','js','cjs','json','node'],
  testMatch: ['<rootDir>/__tests__/connect*.test.ts'],
};
