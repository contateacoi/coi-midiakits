#!/usr/bin/env node
/*
 * Baixa os arquivos-fonte de um kit a partir do link do artefato.
 *
 *   node tools/baixar-kit.js <slug>
 *
 * Lê o `artefatoId` do kit em kits.json e salva em exports/<slug>/, pasta que o
 * .gitignore barra. Depois: node tools/unbundle.js exports/<slug> <slug>
 *
 * Só funciona com artefato compartilhado como público. Se for privado, o agente
 * lê os arquivos pela ferramenta de artefatos e salva na mesma estrutura.
 */
const fs = require('fs');
const path = require('path');

const EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'image/svg+xml': '.svg', 'image/gif': '.gif', 'image/avif': '.avif', 'font/woff2': '.woff2',
};

async function baixar(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${new URL(url).pathname}`);
  return { url: r.url, tipo: (r.headers.get('content-type') || '').split(';')[0], buf: Buffer.from(await r.arrayBuffer()) };
}

async function main() {
  const slug = process.argv[2];
  const cfg = JSON.parse(fs.readFileSync('kits.json', 'utf8'));
  const kit = (cfg.kits || []).find(k => k.slug === slug);
  if (!kit) throw new Error(`slug "${slug}" não está em kits.json`);
  if (!/^[0-9a-f-]{36}$/.test(kit.artefatoId || '')) throw new Error(`falta o artefatoId de "${slug}" em kits.json`);

  const host = `https://${kit.artefatoId}.frame.claudeusercontent.com`;
  let entrada;
  try { entrada = await baixar(`${host}/_f/current/`); }
  catch (e) { throw new Error(`não consegui abrir o artefato (${e.message}). Ele está compartilhado como público?`); }
  const projeto = new URL('project/', entrada.url).href;

  // Baixa para uma pasta nova e só troca no fim: falha no meio não estraga a anterior.
  const final = path.resolve('exports', slug);
  const tmp = `${final}.baixando`;
  fs.rmSync(tmp, { recursive: true, force: true });
  const salvar = (rel, buf) => {
    const dest = path.resolve(tmp, rel);
    if (!dest.startsWith(tmp + path.sep)) throw new Error(`caminho inválido: ${rel}`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
  };

  const main = await baixar(projeto + 'Main.dc.html');
  const html = main.buf.toString('utf8');
  salvar('project/Main.dc.html', main.buf);

  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/url\((?:["']|&quot;)?([^"')&]+)/g)) refs.add(m[1]);
  const fila = [...refs].filter(r => !/^(https?:|mailto:|tel:|data:|#|\/\/)/.test(r) && !/\.js$/.test(r));

  let n = 0, bytes = 0;
  const trabalhar = async () => {
    for (let r; (r = fila.shift()); ) {
      const blob = r.match(/^\/_blob\/([0-9a-f]+)$/);
      const f = await baixar(blob ? host + r : new URL(r, projeto).href);
      salvar(blob ? `_blob/${blob[1]}${EXT[f.tipo] || ''}` : `project/${r}`, f.buf);
      n++; bytes += f.buf.length;
    }
  };
  await Promise.all(Array.from({ length: 6 }, trabalhar));

  fs.rmSync(final, { recursive: true, force: true });
  fs.renameSync(tmp, final);
  console.log(`✓ ${kit.nome}: ${n} arquivos, ${(bytes / 1048576).toFixed(1)} MB → exports/${slug}/`);
}

main().catch(e => { console.error(`\n✋ NÃO BAIXOU — ${e.message}\n`); process.exit(1); });
