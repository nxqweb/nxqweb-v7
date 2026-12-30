import fs from 'node:fs';

const tutorial = fs.readFileSync('src/components/ClientPortalTutorialOverlay.tsx', 'utf8');
const app = fs.readFileSync('src/App.tsx', 'utf8');
const topCards = fs.readFileSync('src/components/ClientPortalTopCards.tsx', 'utf8');

const portal = fs.readFileSync('src/pages/ClientPortal.tsx', 'utf8');
const account = fs.readFileSync('src/components/AccountDetails.tsx', 'utf8') + fs.readFileSync('src/pages/ClientAccount.tsx', 'utf8');
const domain = fs.readFileSync('src/pages/ClientDomainStatus.tsx', 'utf8');

const checks = [
  ['Tutorial is versioned for future reruns', /nxq-client-portal-tutorial-v\d+-complete/.test(tutorial)],
  ['Tutorial appears only until completion', tutorial.includes('window.localStorage.getItem') && tutorial.includes('window.localStorage.setItem')],
  ['The Account page shows the Terium ID', account.includes('Terium ID')],
  ['The Domain page says when a domain needs the client', domain.includes('action_required')],
  ['Tutorial is mounted on main client portal', app.includes('<ClientPortalTutorialOverlay />')],
  ['Denied clients get a clear hard-stop notice', topCards.includes('Website setup was not approved')],
  ['Denied clients get support contact (the one support address in appConfig)', topCards.includes('appConfig.supportEmail')],
  ['Denied clients do not see Commerce shortcut card', /!setupIsOpen && clientDecisionStatus !== "denied" \? \(\s*<>\s*\{[^\n]*<ClientCommercePortalTab \/>/.test(portal) && !topCards.includes('ClientCommercePortalTab')],
];

let failed = 0;
for (const [name, ok] of checks) {
  if (ok) console.log(`PASS  ${name}`);
  else { console.error(`FAIL  ${name}`); failed += 1; }
}
console.log(`\n${checks.length - failed}/${checks.length} client tutorial/denial UX checks passed.`);
if (failed) process.exit(1);
