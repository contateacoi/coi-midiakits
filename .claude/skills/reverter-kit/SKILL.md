---
name: reverter-kit
description: Volta um mídia kit da CÖI para a versão anterior publicada. Use quando a pessoa disser que publicou um número errado, quer desfazer, voltar atrás, reverter ou consertar um kit que foi ao ar com problema.
---

Volta um mídia kit para a versão anterior. É a rede de segurança do fluxo de
publicação: o repositório publica direto, sem preview, apostando que desfazer é fácil.

Trabalhar rápido e sem drama — provavelmente tem um número errado no ar agora.

## 1. Descobrir qual kit

Slug pelo comando ou perguntar, conferindo `kits.json`.

## 2. Mostrar o histórico

Listar os commits que tocaram aquela pasta:

```
git log --oneline -10 -- <slug>/
```

Mostrar para ela em linguagem simples: data e o que cada versão era. Perguntar para
qual voltar. O padrão é a anterior à atual, mas pode ser mais atrás.

## 3. Reverter só aquele kit

Restaurar apenas a pasta do kit, sem tocar nos outros:

```
git checkout <commit> -- <slug>/
```

**Não** usar `git reset` nem `revert` do repositório inteiro — os outros 5 kits não
têm nada a ver com o problema.

## 4. Publicar a volta

Conferir `git status --short`, commitar (`reverte mídia kit do Deco para <data>`) e
dar push.

Atualizar `atualizadoEm` em `kits.json` para refletir a versão que voltou ao ar.

## 5. Fechar

Confirmar a URL e avisar do ~1 minuto do Pages.

Perguntar o que estava errado. Se foi erro de dado, ela corrige no Claude Design e
republica com `/publicar-kit`. Se foi erro da pipeline, vale registrar — é bug nosso,
não dela.
