import { pathToFileURL } from "node:url";
import { ConfigError, configFromEnv } from "./config.mjs";
import { logCode, start } from "./server.mjs";

export async function main(env = process.env) {
  try {
    const config = configFromEnv(env, { log: logCode });
    await start(config);
  } catch (error) {
    const code =
      error instanceof ConfigError && /^[a-z0-9_]+$/.test(error.code)
        ? error.code
        : "recovery_start_failed";
    process.stderr.write(`${code}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
