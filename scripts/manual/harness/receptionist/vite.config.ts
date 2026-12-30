// Manual-testing setup (never part of the production build): runs the REAL app with two files swapped, so /client/receptionist and /client/summary can be used in a real browser with pretend
// calls, before the database draft is applied. Nothing here reaches a database, a phone company or an AI.
//   npx vite --config scripts/manual/harness/receptionist/vite.config.ts --port 5199
import path from "node:path";
import { mergeConfig } from "vite";
import base from "../../../../vite.config";

const here = import.meta.dirname;
const root = path.resolve(here, "../../../..");
export default mergeConfig(base, {
  root,
  plugins: [{
    name: "pretend-receptionist",
    enforce: "pre" as const,
    resolveId(source: string) {
      if (/\/receptionistConfig$/.test(source)) return path.join(here, "pretendConfig.ts");
      if (/\/useClientSession$/.test(source)) return path.join(here, "pretendSession.ts");
      return null;
    },
  }],
});
