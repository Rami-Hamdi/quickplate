module.exports = {
  testEnvironment: "node",
  testMatch: ["**/tests/**/*.test.ts"],
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      { tsconfig: { module: "commonjs", target: "ES2022", esModuleInterop: true, strict: true, skipLibCheck: true } },
    ],
  },
  testTimeout: 30000,
};
