export default {
  base: "./",
  esbuild: { jsx: "automatic" },
  resolve: { dedupe: ["react", "react-dom", "@forge/bridge", "@atlaskit/tokens"] },
  build: { outDir: "build", assetsInlineLimit: 0 },
};
