#!/usr/bin/env node
/*
 * Converte um artefato do Claude Design em site estático publicável.
 *
 *   node tools/unbundle.js exports/<slug> <slug> ← arquivos-fonte, vindos do link
 *   node tools/unbundle.js exports/home home     ← publica a home, na raiz
 *   node tools/unbundle.js <bundle.html> <slug>  ← plano B: HTML exportado à mão
 *   node tools/unbundle.js --indices             ← só regera sitemap e robots
 *
 * O artefato não é um site: é um bundle auto-extraível com os assets em base64
 * dentro de um JSON e a página real guardada como string escapada. Este script
 * desfaz isso e conserta tudo que o export quebra pelo caminho.
 *
 * Falha com código 1 se a validação não passar — nunca publica meio pronto.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'image/svg+xml': '.svg', 'image/gif': '.gif', 'font/woff2': '.woff2',
};
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const log = (...a) => console.log('  ', ...a);
const falhas = [];

/* ------------------------------------------------------------------ *
 * 1. Abrir o bundle                                                    *
 * ------------------------------------------------------------------ */
// Não assume número de linha: o formato do export pode mudar.
function abrirBundle(file) {
  const linhas = fs.readFileSync(file, 'utf8').split('\n');
  let manifesto = null, pagina = null;

  for (const linha of linhas) {
    const t = linha.trim();
    if (!manifesto && t.startsWith('{"') && t.endsWith('}')) {
      try {
        const o = JSON.parse(t);
        const vals = Object.values(o);
        if (vals.length && vals.every(v => v && typeof v === 'object' && 'mime' in v && 'data' in v)) {
          manifesto = o;
          continue;
        }
      } catch { /* não é o manifesto */ }
    }
    if (!pagina && t.startsWith('"<!DOCTYPE') ) {
      try { pagina = JSON.parse(t); } catch { /* não é a página */ }
    }
  }

  if (!manifesto) throw new Error('manifesto de assets não encontrado no bundle');
  if (!pagina) throw new Error('página HTML não encontrada no bundle');
  return { manifesto, html: pagina };
}

/* ------------------------------------------------------------------ *
 * 1b. Abrir a pasta de arquivos-fonte (o que vem do link)              *
 * ------------------------------------------------------------------ */
// Kit: exports/<slug>/project/Main.dc.html + ds/ + img/, e _blob/ para os uploads.
// Home: exports/home/index.html + img/ + fonts/.
function abrirPasta(dir, ehHome, outDir) {
  const raiz = ehHome ? dir : path.join(dir, 'project');
  let html = fs.readFileSync(path.join(raiz, ehHome ? 'index.html' : 'Main.dc.html'), 'utf8');

  // a) scripts do runtime saem; o CSS do design system vai para dentro da página.
  //    O fonts.css já aponta para ../assets/fonts/, que cai na raiz do site.
  html = html.replace(/<script src="(?:\.\/support\.js|ds\/[^"]+\.js)"><\/script>\s*/g, '');
  const css = [];
  html = html.replace(/<link rel="stylesheet" href="(ds\/[^"]+\.css)">\s*/g, (_, href) => {
    const t = fs.readFileSync(path.join(raiz, href), 'utf8');
    if (!/^\s*(@import[^;]+;\s*)+$/.test(t)) css.push(t.trim());
    return '';
  });
  const ajudante = [];
  html = html.replace(/<helmet>([\s\S]*?)<\/helmet>\s*/g, (_, c) => { ajudante.push(c.trim()); return ''; });
  html = html.replace(/<meta name="claude:[^>]*>\s*/g, '');

  // b) cada arquivo local citado vira img/<hash do conteúdo>
  const blobs = path.join(dir, '_blob');
  const nomesBlob = fs.existsSync(blobs) ? fs.readdirSync(blobs) : [];
  const mapa = new Map();
  let bytes = 0;
  const trocar = ref => {
    if (/^(https?:|mailto:|tel:|data:|#|\/\/)/.test(ref)) return ref;
    if (mapa.has(ref)) return mapa.get(ref);
    const b = ref.match(/^\/_blob\/([0-9a-f]+)$/);
    const arq = b ? path.join(blobs, nomesBlob.find(n => n.startsWith(b[1])) || b[1]) : path.join(raiz, ref);
    if (!fs.existsSync(arq)) { falhas.push(`arquivo não baixado: ${ref}`); return ref; }
    const buf = fs.readFileSync(arq);
    const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
    const nome = `img/${hash}${path.extname(arq).toLowerCase()}`;
    fs.mkdirSync(path.join(outDir, 'img'), { recursive: true });
    if (!fs.existsSync(path.join(outDir, nome))) fs.writeFileSync(path.join(outDir, nome), buf);
    mapa.set(ref, nome);
    bytes += buf.length;
    return nome;
  };
  const trocarTudo = t => t
    .replace(/(\s(?:src|href)=")([^"]+)"/g, (_, a, ref) => `${a}${trocar(ref)}"`)
    .replace(/url\((["']|&quot;)?([^"')&]+)(["']|&quot;)?\)/g, (_, a = '', ref, z = '') => `url(${a}${trocar(ref)}${z})`);
  html = trocarTudo(html);
  const cabeca = (css.length ? `<style>\n${css.join('\n')}\n</style>\n` : '') + trocarTudo(ajudante.join('\n'));
  html = html.replace('</head>', () => cabeca + '\n</head>');
  log(`${mapa.size} assets, ${(bytes / 1048576).toFixed(2)} MB`);
  return html;
}

// Os links entre as páginas apontam para claude.ai. No site, apontam para o próprio site.
function ligarPaginas(html, cfg, ehHome) {
  const raiz = ehHome ? './' : '../';
  const destinos = [[cfg.home && cfg.home.artefato, raiz],
    ...(cfg.kits || []).map(k => [k.artefato, `${raiz}${k.slug}/`])];
  let n = 0;
  html = html.replace(/<a\b[^>]*>/g, tag => {
    const m = tag.match(/href="https:\/\/claude\.ai\/(?:code\/)?artifact\/([^"#?]+)[^"]*"/);
    const d = m && destinos.find(([url]) => url && url.split('/').pop() === m[1]);
    if (!d) return tag;
    n++;
    return tag.replace(m[0], `href="${d[1]}"`).replace(/ target="_blank"/, '').replace(/ rel="noopener"/, '');
  });
  if (n) log(`${n} links entre páginas agora apontam para o site`);
  return html;
}

/* ------------------------------------------------------------------ *
 * 2. Assets com nome por hash de conteúdo                              *
 * ------------------------------------------------------------------ */
// O export gera UUIDs novos a cada publicação. Nomear pelo conteúdo faz o git
// guardar cada imagem uma vez só — sem isso o histórico estoura o 1 GB do Pages.
function extrairAssets(manifesto, html, outDir) {
  fs.mkdirSync(path.join(outDir, 'img'), { recursive: true });
  const mapa = new Map();
  let n = 0, bytes = 0;

  for (const [id, asset] of Object.entries(manifesto)) {
    const ext = EXT[asset.mime];
    if (!ext) continue;                 // JS do runtime: descartado
    if (!html.includes(id)) continue;   // asset órfão (React, etc.)

    const buf = Buffer.from(asset.data, 'base64');
    const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
    const nome = `img/${hash}${ext}`;
    const dest = path.join(outDir, nome);

    if (!fs.existsSync(dest)) fs.writeFileSync(dest, buf);
    mapa.set(id, nome);
    n++; bytes += buf.length;
  }

  // referências diretas e as HTML-escapadas dentro de url(&quot;...&quot;)
  for (const [id, nome] of mapa) {
    html = html.split(`"${id}"`).join(`"${nome}"`);
    html = html.split(`&quot;${id}&quot;`).join(`&quot;${nome}&quot;`);
  }

  log(`${n} assets, ${(bytes / 1048576).toFixed(2)} MB`);
  return { html, mapa, bytes };
}

/* ------------------------------------------------------------------ *
 * 3. Remover o runtime do Claude Design                                *
 * ------------------------------------------------------------------ */
function removerRuntime(html) {
  html = html.replace(new RegExp(`<script src="${UUID}"></script>`, 'g'), '');
  html = html.replace(/<script type="text\/x-dc"[\s\S]*?<\/script>/g, '');
  html = html.replace(/<\/?x-dc[^>]*>/g, '');
  // chips <x-import ... Tag> viram markup estático
  html = html.replace(
    /<x-import[^>]*CIDesignSystem_[^>]*>([\s\S]*?)<\/x-import>/g,
    (_, inner) => `<span class="coi-tag">${inner.trim()}</span>`
  );
  html = html.replace(/<x-import[^>]*CIDesignSystem_[^>]*\/?>/g, '<span class="coi-tag"></span>');
  return html;
}

/* ------------------------------------------------------------------ *
 * 4. Carrossel: do runtime para scroll-snap em CSS                     *
 * ------------------------------------------------------------------ */
// O carrossel de prints é a única parte interativa da página. No runtime ele
// dependia de 10 placeholders {{...}}. Vira scroll-snap: swipe nativo no celular,
// âncoras numeradas no desktop, zero JavaScript. Perde o autoplay de propósito —
// em prova de métrica a marca quer parar e ler.
function converterCarrossel(html) {
  if (!html.includes('{{track}}')) return html;

  // a) a faixa vira o container de scroll
  html = html.replace(/transform:\s*\{\{track\}\}/g, 'overflow-x:auto; scroll-snap-type:x mandatory');

  // b) sem autoplay, não há o que segurar/soltar
  html = html.replace(/\s*(?:sc-camel-on-pointer-|onPointer)(enter|leave)="\{\{(hold|release)\}\}"/gi, '');

  // c) cada print ganha id e ponto de encaixe
  let i = 0;
  const abre = html.search(/<div class="k-track"/);
  if (abre !== -1) {
    // O print pode ser a <img> direto ou vir dentro de um <div>: marca os filhos da faixa.
    const inicio = html.indexOf('>', abre) + 1;
    let nivel = 0, saida = '', pos = inicio;
    const re = /<(\/?)(div|img)\b/g;
    re.lastIndex = inicio;
    for (let m; (m = re.exec(html)); ) {
      if (m[1]) { if (nivel === 0) break; nivel--; continue; }
      if (nivel === 0) {
        i++;
        saida += html.slice(pos, m.index) + `<${m[2]} id="print-${i}" class="k-slide"`;
        pos = re.lastIndex;
      }
      if (m[2] === 'div') nivel++;
    }
    html = html.slice(0, inicio) + saida + html.slice(pos);
  }
  // d) os três botões do runtime viram pontos-âncora
  const iPrev = html.indexOf('<button type="button" aria-label="Print anterior"');
  const iNext = html.indexOf('{{next}}');
  if (iPrev !== -1 && iNext !== -1) {
    const fimBotoes = html.indexOf('</button>', iNext) + '</button>'.length;
    const pontos = Array.from({ length: i }, (_, k) =>
      `<a class="k-dot" href="#print-${k + 1}" aria-label="Print ${k + 1} de ${i}">${k + 1}</a>`
    ).join('');
    html = html.slice(0, iPrev) +
      `<nav class="k-dots" aria-label="Prints do Instagram">${pontos}</nav>` +
      html.slice(fimBotoes);
  }

  // e) a legenda dependia da posição atual, que só o runtime sabia
  html = html.replace(
    /\{\{caption\}\}<br><span[^>]*>\{\{count\}\} · \{\{playText\}\}<\/span>/,
    `Prints do Instagram Insights<br><span style="font-weight:400;font-size:13px">arraste para o lado, ou toque nos números</span>`
  );
  html = html.replace(/aria-label="\{\{playLabel\}\}"/g, 'aria-label="Prints do Instagram"');

  log(`carrossel: ${i} prints em scroll-snap, sem JS`);
  return html;
}

/* ------------------------------------------------------------------ *
 * 5. Carregamento sob demanda                                          *
 * ------------------------------------------------------------------ */
// As duas primeiras imagens são a capa: carregam de imediato. O resto espera.
function lazyLoad(html) {
  let n = 0, vistas = 0;
  html = html.replace(/<img ([^>]*?)>/g, (tag, attrs) => {
    vistas++;
    if (/loading=/.test(attrs)) return tag;
    if (vistas <= 2) return `<img ${attrs} fetchpriority="high">`;
    n++;
    return `<img ${attrs} loading="lazy" decoding="async">`;
  });
  log(`${n} imagens marcadas para carregar sob demanda`);
  return html;
}

/* ------------------------------------------------------------------ *
 * 6. Cabeçalho: Open Graph, descrição, canonical, analytics            *
 * ------------------------------------------------------------------ */
function montarHead(html, { slug, kit, base, capa, token, ehHome }) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
                            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const titulo = (html.match(/<title>([^<]*)<\/title>/) || [, kit.nome])[1];
  const desc = kit.descricao ||
    `Mídia kit de ${kit.nome}${kit.arroba ? ` (${kit.arroba})` : ''}. ${kit.nicho || ''}`.trim();
  const url = ehHome ? `${base}/` : `${base}/${slug}/`;
  const img = capa ? (ehHome ? `${base}/${capa}` : `${base}/${slug}/${capa}`) : '';

  const meses = ['janeiro','fevereiro','março','abril','maio','junho',
                 'julho','agosto','setembro','outubro','novembro','dezembro'];
  const hoje = new Date();
  const atualizado = `${meses[hoje.getMonth()]} de ${hoje.getFullYear()}`;

  const tags = [
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="CÖI Assessoria">`,
    `<meta property="og:locale" content="pt_BR">`,
    `<meta property="og:title" content="${esc(titulo)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    img ? `<meta property="og:image" content="${esc(img)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(titulo)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    img ? `<meta name="twitter:image" content="${esc(img)}">` : '',
    `<meta name="coi:atualizado-em" content="${hoje.toISOString().slice(0, 10)}">`,
  ].filter(Boolean);

  // estilos que vinham do design system descartado (a home tem os dela)
  if (!ehHome) tags.push(`<style>
.coi-tag{display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:999px;
  font-family:var(--font-body);font-weight:500;font-size:var(--text-small);
  background:var(--coi-purple);color:#fff;border:2px solid var(--coi-purple)}
.k-track{scrollbar-width:none;-ms-overflow-style:none}
.k-track::-webkit-scrollbar{display:none}
.k-slide{scroll-snap-align:center;scroll-margin-top:90px}
.k-dots{display:flex;gap:6px;justify-content:center;flex-wrap:wrap}
.k-dot{display:grid;place-items:center;width:30px;height:30px;border-radius:999px;
  border:1px solid var(--coi-gray-200);background:var(--coi-white);color:var(--coi-gray-700);
  font:600 12px/1 var(--font-body);text-decoration:none;font-variant-numeric:tabular-nums}
.k-dot:hover{background:var(--coi-lime);border-color:var(--coi-lime);color:var(--coi-ink)}
.k-dot:focus-visible{outline:2px solid var(--coi-purple);outline-offset:2px}
.coi-atualizado{font:400 12px/1.4 var(--font-body);color:var(--coi-gray-700);
  text-align:center;padding:0 0 28px}
@media print{
  .k-dots{display:none}
  .k-track{overflow:visible!important;display:block!important}
  .k-slide{page-break-inside:avoid;max-width:420px;margin:0 auto 12px}
  a[href^="http"]::after{content:" (" attr(href) ")";font-size:10px;color:#666}
}
@media (prefers-reduced-motion:reduce){.k-track{scroll-behavior:auto}}
</style>`);

  if (token) {
    tags.push(`<script defer src="https://static.cloudflareinsights.com/beacon.min.js" ` +
              `data-cf-beacon='{"token":"${esc(token)}"}'></script>`);
  }

  html = html.replace('</head>', tags.join('\n') + '\n</head>');

  // carimbo visível de atualização, logo antes do fim da página
  if (!ehHome) html = html.replace(/<\/body>/,
    `<p class="coi-atualizado">Dados atualizados em ${atualizado}.</p>\n</body>`);

  return { html, atualizado, desc };
}

/* ------------------------------------------------------------------ *
 * 7. Validação — o portão antes do push                                *
 * ------------------------------------------------------------------ */
function validar(html, outDir, token, ehHome) {
  // a) placeholders não resolvidos
  const ph = [...new Set(html.match(/\{\{[^{}]*\}\}/g) || [])];
  if (ph.length) falhas.push(`placeholders não resolvidos: ${ph.join(' ')}`);

  // b) toda referência local existe em disco
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="((?!https?:|mailto:|tel:|#|\/\/)[^"]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/url\(&quot;([^&]+)&quot;\)/g)) refs.add(m[1]);
  for (const m of html.matchAll(/url\(["']?(?!https?:|data:|#|&quot;)([^"')]+)["']?\)/g)) refs.add(m[1]);

  const quebradas = [], fontesFora = [];
  for (const r of refs) {
    if (r.includes('assets/fonts/')) {
      // nos kits o caminho é relativo ("../"); na home já é a partir da raiz
      const alvo = path.join(process.cwd(), r.replace(/^\.\.\//, ''));
      if (!fs.existsSync(alvo)) fontesFora.push(r);
      continue;
    }
    if (/^\.\.?\/([\w-]+\/)?$/.test(r)) continue;   // link para outra página do site
    if (!fs.existsSync(path.join(outDir, r))) quebradas.push(r);
  }
  if (quebradas.length) falhas.push(`referências quebradas (${quebradas.length}): ${quebradas.slice(0, 5).join(', ')}`);
  if (fontesFora.length) {
    falhas.push(`fontes ausentes (${fontesFora.length}): ${fontesFora.join(', ')}\n` +
                `     rode: node tools/fetch-fonts.js`);
  }

  // c) nada do runtime pode sobrar
  if (/<script src="[0-9a-f-]{36}"/.test(html)) falhas.push('script do runtime ainda presente');
  if (/<(x|sc|dc)-[a-z]|<helmet/.test(html)) falhas.push('custom element do Claude Design ainda presente');
  if (/<[^>]*\son[a-z]+=/i.test(html.replace(/<style[\s\S]*?<\/style>/g, ''))) falhas.push('sobrou evento de JavaScript (onClick etc.)');
  const presos = [...new Set(html.match(/https:\/\/claude\.ai\/[^"]*/g) || [])];
  if (presos.length) falhas.push(`link ainda aponta para o claude.ai: ${presos.join(', ')}\n     falta o "artefato" dessa página em kits.json`);

  // d) Open Graph
  for (const t of ['og:title', 'og:description', 'og:url', 'og:image']) {
    if (!html.includes(`property="${t}"`)) falhas.push(`falta a tag ${t}`);
  }
  if (!html.includes('name="description"')) falhas.push('falta a meta description');

  if (!token) log('aviso: sem token do Cloudflare Analytics (kits.json → analyticsToken)');
}

/* ------------------------------------------------------------------ *
 * 8. sitemap, robots e .nojekyll                                       *
 * ------------------------------------------------------------------ */
// Regerados a cada publicação, para não dependerem de alguém lembrar.
function gerarIndices(cfg, base) {
  // O Pages roda Jekyll por padrão; .nojekyll desliga e evita surpresa.
  fs.writeFileSync('.nojekyll', '');

  const hoje = new Date().toISOString().slice(0, 10);
  const urls = [{ loc: `${base}/`, pri: '1.0' }];
  for (const k of cfg.kits || []) {
    if (k.status === 'publicado') urls.push({ loc: `${base}/${k.slug}/`, pri: '0.8' });
  }

  fs.writeFileSync('sitemap.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${hoje}</lastmod>\n` +
                  `    <priority>${u.pri}</priority>\n  </url>`).join('\n') +
    '\n</urlset>\n');

  fs.writeFileSync('robots.txt',
    `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`);

  log(`sitemap.xml: ${urls.length} URLs · robots.txt · .nojekyll`);
}

/* ------------------------------------------------------------------ *
 * main                                                                 *
 * ------------------------------------------------------------------ */
function main() {
  const [bundle, slug] = process.argv.slice(2);
  if (bundle === '--indices') {
    const cfg = JSON.parse(fs.readFileSync('kits.json', 'utf8'));
    return gerarIndices(cfg, cfg.base.replace(/\/$/, ''));
  }
  if (!bundle || !slug) {
    console.error('uso: node tools/unbundle.js <pasta ou bundle.html> <slug>');
    process.exit(1);
  }
  if (!fs.existsSync(bundle)) {
    console.error(`erro: não achei o arquivo ${bundle}`);
    process.exit(1);
  }

  const cfg = JSON.parse(fs.readFileSync('kits.json', 'utf8'));
  const base = (cfg.base || 'https://coiassessoria.com.br').replace(/\/$/, '');

  // A home é um artefato como qualquer outro, mas vai para a raiz do site.
  const ehHome = slug === 'home';
  const kit = ehHome
    ? (cfg.home || { nome: 'CÖI Assessoria' })
    : (cfg.kits || []).find(k => k.slug === slug);

  if (!kit) {
    console.error(`erro: slug "${slug}" não está em kits.json`);
    console.error(`       conhecidos: ${(cfg.kits || []).map(k => k.slug).join(', ') || '(nenhum)'}, home`);
    process.exit(1);
  }
  const outDir = ehHome ? process.cwd() : path.resolve(slug);

  console.log(`\n${kit.nome} → ${ehHome ? '/ (raiz)' : '/' + slug + '/'}\n`);

  let html;
  if (fs.statSync(bundle).isDirectory()) {
    html = abrirPasta(bundle, ehHome, outDir);
  } else {
    const { manifesto, html: bruto } = abrirBundle(bundle);
    ({ html } = extrairAssets(manifesto, bruto, outDir));
  }
  html = ligarPaginas(html, cfg, ehHome);

  html = removerRuntime(html);
  html = converterCarrossel(html);
  html = lazyLoad(html);

  // A capa vira a imagem do Open Graph — é o que aparece no WhatsApp.
  // Prefere JPEG: no kit as fotos são .jpg e o logo da CÖI é .png, então pegar
  // "a primeira imagem grande" traria o logo em vez do retrato do influenciador.
  const imgs = [...html.matchAll(/<img[^>]*src="(img\/[^"]+)"/g)].map(m => m[1]);
  const tamanho = f => { try { return fs.statSync(path.join(outDir, f)).size; } catch { return 0; } };
  const capa = imgs.find(f => f.endsWith('.jpg') && tamanho(f) > 60_000)
            || imgs.find(f => f.endsWith('.jpg'))
            || imgs[0];

  // Da raiz, "../assets/fonts/" sairia para fora do site e quebraria a tipografia.
  if (ehHome) {
    const antes = (html.match(/\.\.\/assets\/fonts\//g) || []).length;
    html = html.split('../assets/fonts/').join('assets/fonts/');
    if (antes) log(`${antes} caminhos de fonte ajustados para a raiz`);
  }

  const r = montarHead(html, { slug, kit, base, capa, token: cfg.analyticsToken, ehHome });
  html = r.html;

  validar(html, outDir, cfg.analyticsToken, ehHome);

  if (falhas.length) {
    console.error('\n✋ VALIDAÇÃO FALHOU — nada foi publicado\n');
    falhas.forEach(f => console.error(`   • ${f}`));
    console.error('\nCorrija e rode de novo. Não commite este resultado.\n');
    process.exit(1);
  }

  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  // Imagem que saiu do kit não fica no ar. O histórico do git guarda a versão antiga.
  for (const f of fs.readdirSync(path.join(outDir, 'img'))) {
    if (!html.includes(`img/${f}`)) fs.unlinkSync(path.join(outDir, 'img', f));
  }
  gerarIndices(cfg, base);

  const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
  log(`index.html: ${kb} KB`);
  log(`capa (og:image): ${capa}`);
  log(`atualizado em: ${r.atualizado}`);
  console.log(`\n✓ pronto — ${ehHome ? base + '/' : `${base}/${slug}/`}\n`);
}

try {
  main();
} catch (e) {
  // Nunca mostrar stack trace: quem lê isso é a CÖI, não um desenvolvedor.
  console.error('\n✋ NÃO FOI POSSÍVEL CONVERTER — nada foi publicado\n');
  console.error(`   ${e.message}\n`);
  if (/manifesto|página HTML/.test(e.message)) {
    console.error('   Isso costuma significar que o arquivo não é um artefato do');
    console.error('   Claude Design, ou que o download veio incompleto.');
    console.error('   Confira o tamanho: um artefato tem ~5 a 10 MB.\n');
  }
  process.exit(1);
}
