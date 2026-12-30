---
name: novo-kit
description: Cria e publica o mídia kit de um influenciador novo da CÖI pela primeira vez. Use quando a pessoa quiser adicionar um talento novo, criar um kit do zero, ou publicar o kit de alguém que ainda não está no site.
---

Primeira publicação do kit de um talento. Depois disso, as atualizações mensais
usam `/publicar-kit`.

Ler o `CLAUDE.md` antes de começar.

## 1. Coletar os dados

Perguntar, se não vierem no comando:

- **Nome** como aparece na vitrine (ex.: `Deco Passaglia`)
- **@** principal
- **Nicho** em uma linha (ex.: `Esporte, moda e lifestyle`)

## 2. Definir o slug

Propor a partir do nome, em minúsculas com hífen: `Deco Passaglia` → `deco-passaglia`.

Conferir que não colide com `kits.json`, com pasta existente, nem com nome que o site
possa querer depois (`sobre`, `contato`, `img`, `tools`, `assets`).

**Confirmar o slug com ela antes de criar.** Slug é contrato: uma vez enviado para uma
marca, nunca mais muda.

## 3. Verificar autorização

Perguntar, uma vez, se o influenciador **autorizou** a publicação das métricas e dos
dados numa página pública e indexável no Google.

Os kits expõem nome civil, cidade, demografia da audiência e performance de campanhas
de marcas nomeadas, e ficam visíveis em busca. Não é obstrução burocrática: é a
pendência P2 do PRD e é a pessoa real do influenciador que está exposta.

Se ela não souber, **não publicar**. Registrar como `rascunho` em `kits.json` e parar.

## 4. Conferir o contato do kit

Confirmar que o contato impresso no kit é da **CÖI**, não celular pessoal do
influenciador. Com a página indexada, um número pessoal vira resultado de busca
permanente e entra em raspador de dados.

## 5. Registrar e publicar

Adicionar a entrada em `kits.json`:

```json
{ "slug": "...", "nome": "...", "arroba": "...", "nicho": "...",
  "status": "rascunho", "atualizadoEm": null,
  "artefato": "https://claude.ai/artifact/...", "artefatoId": "<UUID do artefato>" }
```

Pedir o **link do artefato** antes de registrar. O `status` só vira `publicado` no passo 6
da `/publicar-kit`. Seguir o fluxo da skill `/publicar-kit` a partir do
passo 2 (obter o kit).

## 6. Fechar

Dar a URL e lembrar dos dois passos que **ela** faz, que não são automáticos:

1. **Adicionar o talento no grid da home**, no Claude Design, e republicar a home.
   Sem isso o kit existe mas não aparece na vitrine.
2. Guardar o link para enviar às marcas.
