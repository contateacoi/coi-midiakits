# coi-midiakits

Site dos mídia kits da **CÖI Assessoria**, publicado em `coiassessoria.com.br`
via GitHub Pages.

> ⚠️ **Este site está no ar e os links são enviados para marcas.** Um erro aqui
> aparece na tela de um cliente. Não há CI nem ambiente de teste: o que for
> commitado vai para o ar em ~1 minuto.

## Como funciona

A CÖI desenha cada mídia kit no **Claude Design** e manda o **link do artefato**.
O agente lê o artefato, converte e publica — ela não baixa arquivo nenhum.

O link entrega os **arquivos-fonte** do Claude Design: `project/Main.dc.html`, o CSS do
design system, fontes e imagens separadas. `tools/baixar-kit.js` baixa tudo para
`exports/<slug>/` (fora do git) e `tools/unbundle.js` converte em site estático limpo.
Ninguém faz isso à mão.

**A home é diferente:** é uma página HTML comum, com `index.html`, `img/` e `fonts/`, e o
artefato é privado. O agente lê os arquivos pela ferramenta de artefatos e salva em
`exports/home/`, na mesma estrutura.

**Plano B:** se a leitura por link falhar, ela exporta o HTML pelo Claude Design (cai em
`~/Downloads`, ~7,5 MB, tudo em base64 num arquivo só) e a mesma pipeline lê o arquivo.

## Fluxo normal

Ela usa as skills, não comandos:

| Skill | Quando |
|---|---|
| `/publicar-kit <slug>` | Todo mês, ao atualizar os números de um kit |
| `/reverter-kit <slug>` | Quando publicou um número errado |
| `/novo-kit` | Primeira publicação de um talento novo |

## Estrutura

```
CLAUDE.md
kits.json              → slug, nome, @, nicho, status e link do artefato de cada kit
index.html             → home (artefato do Claude Design, desenhada por ela)
sitemap.xml robots.txt → regerados pela pipeline a cada publicação
.nojekyll              → desliga o Jekyll do GitHub Pages
CNAME                  → o domínio do site; apagar tira o site do ar
<slug>/
  index.html           → o mídia kit
  img/<sha1>.jpg       → assets, nomeados pelo hash do conteúdo
assets/fonts/          → as 6 fontes que o artefato referencia mas não embute
tools/baixar-kit.js    → baixa os arquivos do kit pelo link
tools/unbundle.js      → a pipeline
tools/ver-local.command → dois cliques: abre o site neste computador, sem publicar
exports/               → arquivos baixados (o .gitignore barra)
tools/fetch-fonts.js   → baixa as fontes (roda uma vez, na montagem)
.claude/skills/        → as skills
```

## Regras que não se quebram

1. **Nunca commitar o bundle cru.** O normal é nem existir arquivo: o agente lê o
   artefato pelo link. No caminho de fallback, o export é lido de `~/Downloads` e só
   o resultado entra no git. O `.gitignore` barra, mas não force.
2. **Nunca renomear um slug.** O link já está na mão de marcas. Slug é contrato.
   Kit despublicado sai da home mas a URL continua viva.
3. **Imagens são nomeadas pelo SHA-1 do conteúdo**, não pelo UUID do bundle.
   Cada publicação pode gerar UUIDs novos para os mesmos arquivos; sem hash de
   conteúdo o histórico do git incha e estoura o limite de 1 GB do Pages.
4. **Não publicar se a validação falhar.** Ver abaixo.
5. **Não adicionar JavaScript à página publicada.** O site é estático por decisão.
   O carrossel de prints é CSS `scroll-snap`.

## O que a pipeline precisa consertar em todo artefato

Todo artefato do Claude Design vem com os mesmos problemas. A pipeline trata todos:

- **6 das 7 fontes quebradas** — o CSS aponta para `../assets/fonts/Poppins-*.woff2`,
  `Baloo2-Variable.woff2` e `Caveat-Variable.woff2`, que não existem no pacote. Só
  `Archivo Titulos` vem embutido.
  Como os kits ficam em `/<slug>/`, esse `../assets/fonts/` resolve para a raiz do
  repositório — então **não se reescreve o CSS**: basta a pasta `assets/fonts/` existir.
  Se faltar, rodar `node tools/fetch-fonts.js`. A validação barra o deploy sem elas.
- **Carrossel preso ao runtime** — 10 placeholders `{{...}}` na seção *Números*.
  Sem tratamento, a página mostra literalmente `{{caption}}` na tela.
- **Chips `Tag`** em `<x-import>` — viram markup estático, com o estilo do design system.
- **Links entre páginas** (`claude.ai/artifact/...`) — viram links do próprio site, usando o
  campo `artefato` de `kits.json`. Kit novo sem esse campo deixa a home presa ao claude.ai,
  e a validação barra.
- **Referência HTML-escapada** — `url(&quot;uuid&quot;)` escapa de reescrita ingênua de `src`.
- **React + ReactDOM (142 KB)** vêm no pacote e não são usados — descartar.
- **43 das 98 imagens sem `loading="lazy"`** — adicionar.
- **Nenhuma tag Open Graph** — injetar, senão o link chega cru no WhatsApp.

## Como rodar a pipeline

```
node tools/baixar-kit.js <slug>                  → baixa o kit para exports/<slug>/
node tools/unbundle.js exports/<slug> <slug>     → converte em /<slug>/
node tools/unbundle.js exports/home home         → converte a home, na raiz
node tools/unbundle.js <export.html> <slug>      → plano B, HTML exportado à mão
node tools/unbundle.js --indices                 → regera só sitemap e robots
```

O slug precisa existir em `kits.json`. A pipeline é idempotente: rodar de novo sobre
o mesmo artefato gera exatamente os mesmos nomes de arquivo, então o git não duplica nada.

**A home é um artefato como qualquer outro**, só que vai para a raiz. Isso exige um
ajuste que a pipeline faz sozinha: o CSS do artefato aponta para `../assets/fonts/`,
que funciona de `/<slug>/` mas, da raiz, sairia para fora do site. Na home esse
caminho vira `assets/fonts/`.

A cada publicação a pipeline também regera, sem ninguém pedir:

- `sitemap.xml` — com a home e todo kit de `status: publicado`
- `robots.txt` — liberando tudo e apontando o sitemap
- `.nojekyll` — o Pages roda Jekyll por padrão; isso desliga e evita surpresa

## Validação obrigatória antes de publicar

A pipeline sai com código 1 e **não escreve o `index.html`** se:

- sobrou placeholder `{{...}}` no HTML;
- alguma referência local aponta para arquivo inexistente (incluindo as escapadas
  em `url(&quot;...&quot;)`);
- alguma fonte de `../assets/fonts/` está faltando;
- sobrou script do runtime, evento de JavaScript ou custom element do Claude Design;
- sobrou link para o `claude.ai`;
- faltam as tags Open Graph ou a meta description.

Se ela falhar, **não contornar**. O erro é real e vai parar na tela de uma marca.

## Manter a documentação e o `.gitignore` em dia

Este repositório é público e o `.gitignore` é a única barreira entre um arquivo de
trabalho e a internet. Tratar os dois como parte do trabalho, não como burocracia.

**Antes de todo commit, conferir o que está sendo versionado.** Rodar
`git status --short` e olhar a lista de verdade. Se aparecer algo que não seja
página publicada, asset, pipeline, skill ou doc — **parar e pensar antes de commitar**.

**Atualizar o `.gitignore` sempre que surgir** um tipo de arquivo novo: artefato de
build, cache de ferramenta, pasta temporária, export, backup, `.env`, credencial,
chave, token, planilha de métricas, print solto, PDF de contrato. Na dúvida sobre se
um arquivo deve ir ao ar, ele não deve — ignora primeiro, decide depois.

**Nunca commitar, em nenhuma hipótese:** token ou chave de API, credencial de GitHub
ou Cloudflare, `.env`, dado pessoal de influenciador que não esteja no kit publicado
(CPF, endereço, telefone pessoal, contrato, valor de cachê), e export cru do Claude Design.

> Os kits publicados **já expõem** nome civil, cidade, métricas e contato comercial —
> isso é intencional e foi autorizado. O que não pode vazar é o que está **além** disso:
> dado de bastidor, valor negociado e qualquer credencial.

**Atualizar a documentação junto com a mudança, no mesmo commit.** Se mudar a estrutura
de pastas, a pipeline, uma convenção ou o fluxo das skills, o `CLAUDE.md` e a skill
afetada mudam junto. Documentação que descreve um repositório que não existe mais é
pior que documentação nenhuma — ela faz o próximo agente tomar a decisão errada com
confiança.

**Se encontrar algo sensível já commitado**, avisar imediatamente e não resolver
sozinho com um commit por cima: o histórico do git guarda, e em repo público significa
que já vazou. Remover do histórico e rotacionar a credencial é decisão da CÖI.


## Identidade visual

```
--coi-purple: #401461    --coi-lime: #c9f33a
--coi-ink:    #1c1526    --coi-black: #141018
```

Tipografia: Poppins (corpo), Archivo Titulos (display), Baloo 2 e Caveat (apoio).
Todas SIL OFL, servidas pelo próprio site — sem CDN de terceiro.

## Contexto que evita retrabalho

- **6 influenciadores**, atualização **mensal**. O que muda todo mês são as métricas
  de topo e os 8 prints do Instagram Insights, não as campanhas históricas.
- **A home é desenhada por ela no Claude Design**, igual aos kits. O grid de talentos
  é atualizado à mão quando entra ou sai kit — não é gerado.
- **Não existe template** no repositório, e isso é deliberado. O template vive dentro
  do Claude Design, duplicando um kit existente.
