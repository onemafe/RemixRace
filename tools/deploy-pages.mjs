// Publish dist/ to the gh-pages branch of origin (GitHub Pages serves that branch).
// Usage: npm run deploy   (builds first)
import { execSync } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';

const sh = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
const remote = execSync('git remote get-url origin').toString().trim();
if (!existsSync('dist/index.html')) throw new Error('dist/ is missing: run vite build first');
writeFileSync('dist/.nojekyll', '');
sh('git init -q -b gh-pages', 'dist');
sh('git add -A', 'dist');
sh(`git -c user.name=deploy -c user.email=deploy@localhost commit -q -m "deploy ${new Date().toISOString()}"`, 'dist');
sh(`git push -q -f "${remote}" gh-pages`, 'dist');
console.log('deployed to gh-pages');
