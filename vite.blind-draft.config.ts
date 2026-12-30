import fs from "node:fs";
import { defineConfig, type UserConfig } from "vite";
import { sharedConfig } from "./vite.config";

const certPath = process.env.TLS_CERT_PATH || "/certs/localhost.crt";
const keyPath = process.env.TLS_KEY_PATH || "/certs/localhost.key";
const hasCerts = fs.existsSync(certPath) && fs.existsSync(keyPath);

const apiTarget = process.env.INTERNAL_API_URL || "http://api:3001";
const showdownTarget = process.env.INTERNAL_SHOWDOWN_URL || "http://showdown:8000";
const hmrClientPort = process.env.VITE_HMR_CLIENT_PORT
  ? Number(process.env.VITE_HMR_CLIENT_PORT)
  : undefined;

export default defineConfig(async (config) => {
  const { command } = config;
  const baseCfg = await sharedConfig(config);

  return {
    ...baseCfg,
    base: "",
    publicDir: command === "serve" ? "assets" : false,
    server: {
      host: "0.0.0.0",
      port: 5173,
      allowedHosts: true,
      ...(hmrClientPort ? { hmr: { clientPort: hmrClientPort } } : {}),
      ...(hasCerts
        ? {
            https: {
              key: fs.readFileSync(keyPath),
              cert: fs.readFileSync(certPath),
            },
          }
        : {}),
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
          ws: true,
        },
        "/showdown": {
          target: showdownTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
  } satisfies UserConfig;
});
