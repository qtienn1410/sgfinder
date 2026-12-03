// Dịch src/app.jsx → app.js và Tailwind → app.css, rồi gắn mã phiên bản vào index.html để trình duyệt lấy bản mới.
import { build, context } from 'esbuild';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: ['src/app.jsx'], outfile: 'app.js', bundle: true, minify: true, format: 'iife',
  target: ['es2019'], jsx: 'transform', loader: { '.jsx': 'jsx' }, legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
};
if (watch) { const ctx = await context(opts); await ctx.watch(); console.log('Đang theo dõi src/…'); }
else await build(opts);

execSync('npx tailwindcss -i src/app.css -o app.css --minify', { stdio: 'inherit' });

const v = (f) => createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 8);
let html = readFileSync('index.html', 'utf8');
html = html.replace(/app\.js(\?v=[\w]+)?"/, `app.js?v=${v('app.js')}"`).replace(/app\.css(\?v=[\w]+)?"/, `app.css?v=${v('app.css')}"`);
writeFileSync('index.html', html);
console.log('Xong: app.js, app.css');
