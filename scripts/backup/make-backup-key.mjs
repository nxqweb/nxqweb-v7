// Makes the key pair for the nightly backups. Run it once, on the owner's own computer:  node scripts/backup/make-backup-key.mjs <folder outside this repository>
// backup-private-key.pem  opens the backups. It belongs in the owner's password manager and nowhere else: not in Supabase, GitHub, a chat or this repository. Without it no backup can be read.
// backup-public-key.pem   can only lock. It goes into the Supabase function setting NXQ_BACKUP_PUBLIC_KEY.
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const folder = process.argv[2] && path.resolve(process.argv[2]);
if (!folder) { console.error("Say which folder: node scripts/backup/make-backup-key.mjs <folder outside this repository>"); process.exit(2); }
fs.mkdirSync(folder, { recursive: true });
for (let at = fs.realpathSync(folder); ; at = path.dirname(at)) {
  if (fs.existsSync(path.join(at, ".git"))) { console.error("That folder belongs to a code repository. Pick one outside it."); process.exit(2); }
  if (at === path.dirname(at)) break;
}
const files = { private: path.join(folder, "backup-private-key.pem"), public: path.join(folder, "backup-public-key.pem") };
if (Object.values(files).some((file) => fs.existsSync(file))) { console.error("There is already a backup key in that folder. A new key cannot open old backups, so nothing was changed."); process.exit(2); }
const pair = generateKeyPairSync("rsa", { modulusLength: 4096, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
fs.writeFileSync(files.private, pair.privateKey, { mode: 0o600, flag: "wx" });
fs.writeFileSync(files.public, pair.publicKey, { flag: "wx" });
console.log(`Done.\n1. Save this file in your password manager, then delete it from this computer: ${files.private}\n2. This one goes into the Supabase setting NXQ_BACKUP_PUBLIC_KEY: ${files.public}`);
