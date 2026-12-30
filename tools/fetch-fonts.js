#!/usr/bin/env node
/*
 * Baixa as fontes que o Claude Design referencia mas não embute no artefato.
 *
 * O CSS do artefato aponta para `../assets/fonts/<Nome>.woff2`. Como os kits ficam
 * em `/<slug>/`, esse caminho resolve para `/assets/fonts/` na raiz do repositório —
 * então basta popular essa pasta e o CSS existente passa a funcionar, sem reescrita.
 *
 * Roda uma vez, na montagem do projeto:  node tools/fetch-fonts.js
 * Idempotente: pula o que já existe. Use --force para rebaixar tudo.
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(process.cwd(), 'assets', 'fonts');
const FORCE = process.argv.includes('--force');

// Navegador moderno, senão o Google Fonts devolve TTF em vez de woff2.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// nome do arquivo → família e eixo, exatamente como o artefato referencia
const FONTS = [
  { file: 'Poppins-Regular.woff2',  query: 'Poppins:wght@400', pick: 400 },
  { file: 'Poppins-Medium.woff2',   query: 'Poppins:wght@500', pick: 500 },
  { file: 'Poppins-SemiBold.woff2', query: 'Poppins:wght@600', pick: 600 },
  { file: 'Poppins-Bold.woff2',     query: 'Poppins:wght@700', pick: 700 },
  { file: 'Baloo2-Variable.woff2',  query: 'Baloo+2:wght@400..800' },
  { file: 'Caveat-Variable.woff2',  query: 'Caveat:wght@400..700' },
];

// O subset `latin` cobre todo o português (inclui Latin-1: ã õ ç á é í ó ú â ê ô).
function pickLatinUrl(css) {
  const blocks = css.split('@font-face').slice(1);
  for (const b of blocks) {
    // o bloco `latin` é o que cobre U+0000-00FF sem ser latin-ext/outros scripts
    if (!/unicode-range:[^;]*U\+0000-00FF/.test(b)) continue;
    const m = b.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/);
    if (m) return m[1];
  }
  const any = css.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/);
  return any ? any[1] : null;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  let baixados = 0, pulados = 0;

  for (const f of FONTS) {
    const dest = path.join(OUT, f.file);
    if (!FORCE && fs.existsSync(dest)) {
      console.log(`  pula    ${f.file} (já existe)`);
      pulados++;
      continue;
    }

    const cssUrl = `https://fonts.googleapis.com/css2?family=${f.query}&display=swap`;
    const cssRes = await fetch(cssUrl, { headers: { 'User-Agent': UA } });
    if (!cssRes.ok) throw new Error(`CSS de ${f.file}: HTTP ${cssRes.status}`);
    const css = await cssRes.text();

    const url = pickLatinUrl(css);
    if (!url) throw new Error(`não achei woff2 latin para ${f.file}`);

    const binRes = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!binRes.ok) throw new Error(`woff2 de ${f.file}: HTTP ${binRes.status}`);
    const buf = Buffer.from(await binRes.arrayBuffer());
    if (buf.subarray(0, 4).toString('latin1') !== 'wOF2') {
      throw new Error(`${f.file} não veio em woff2`);
    }

    fs.writeFileSync(dest, buf);
    console.log(`  baixa   ${f.file}  ${(buf.length / 1024).toFixed(0)} KB`);
    baixados++;
  }

  console.log(`\n${baixados} baixadas, ${pulados} já existiam → assets/fonts/`);
  console.log('Todas sob SIL Open Font License. Commitar junto com o projeto.');
}

main().catch(e => { console.error('\nerro:', e.message); process.exit(1); });
