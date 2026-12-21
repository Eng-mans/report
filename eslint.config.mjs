import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "node_modules/**/*", "source/dist/**/*"],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];
