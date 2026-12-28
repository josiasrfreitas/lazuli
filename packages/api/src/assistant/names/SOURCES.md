# Lists of the names rule

Lápis only lets known words reach the model. The lists that say which words are known, and which
are names, are third-party data. **They are not in this repository**: the server reads them from
the private storage the app already has ([ADR 0025](../../../../../docs/decisions/0025-use-aws-for-managed-infrastructure.md)),
so they are handed to nobody.

## Where they are read from

One package, `system/assistant-names/v1.json.gz`, in the private bucket of each environment
(`S3_BUCKET`). `package.ts` fixes its key and SHA-256; a file with another hash is never opened.
It is read once per process, at the first question, within five seconds. On a failure, Lápis
refuses the question (`names_unavailable`), logs one code and tries again at the next question. It
never falls back to the weaker rule.

| Code                 | What happened                                            |
| -------------------- | -------------------------------------------------------- |
| `package_unreadable` | the storage refused, is away or does not have the file   |
| `package_timeout`    | the storage did not finish within five seconds           |
| `package_altered`    | the file is not the one this version of the code expects |
| `list_unreadable`    | local folder only: a file is missing                     |
| `list_incomplete`    | a list is cut short                                      |

`ASSISTANT_NAME_LISTS_DIR`, a folder with the three files below, replaces the package in tests and
local machines. It is ignored when `NODE_ENV` is `production`.

| File                 | Rows    | What it holds                  | SHA-256 (first 16) |
| -------------------- | ------- | ------------------------------ | ------------------ |
| `vocabulary.tsv`     | 148,904 | word, times seen in subtitles  | `b52078ec6a0f939c` |
| `ibge-nome.tsv`      | 15,000  | first name, people who have it | `760370c5ba0bfaf1` |
| `ibge-sobrenome.tsv` | 12,000  | surname, people who have it    | `bd8eb8ad143d45fa` |

Size: 2,245,197 bytes; **774,011 bytes in the package**.

To build them again, from the fixed versions below, and pack them:

```sh
pnpm -F @lazuli/api exec tsx scripts/lapis-nomes/build-lists.ts <folder>
pnpm -F @lazuli/api exec tsx scripts/lapis-nomes/pack-lists.ts <folder>
```

The second command writes the package in the folder, prints its size and SHA-256 and sends nothing
anywhere. New lists take a new key (`v2`) and hash, and the package has to be in the bucket before
the version that asks for it is deployed. Another Node version may compress to other bytes, and so
to another hash, with the same lists inside.

## Sources

Links checked on 2026-12-18.

### VERO, Brazilian Portuguese dictionary

- Files: `pt_BR/pt_BR.dic` and `pt_BR/pt_BR.aff` of
  [LibreOffice/dictionaries at `79195b01`](https://github.com/LibreOffice/dictionaries/tree/79195b017e6d70151337856c59e7d13d311d6630/pt_BR)
- Version: that commit; the folder last changed on 2026-06-13
- Licence: LGPL 3.0 and MPL (its README does not say which MPL version)
  ([README](https://github.com/LibreOffice/dictionaries/blob/79195b017e6d70151337856c59e7d13d311d6630/pt_BR/README_pt_BR.txt),
  [LGPL 3.0](https://www.gnu.org/licenses/lgpl-3.0.html), [MPL](https://www.mozilla.org/en-US/MPL/))
- Use: which words exist. `vocabulary.tsv` holds forms made from it, so it is a derived work
- Credit: "Dicionário VERO, Copyright (C) 2006-2013 Raimundo Santos Moura e colaboradores,
  licenciado sob LGPL 3.0 e MPL."
- The project page its README links to no longer opens (404)

### SCOWL, American English dictionary

- Files: `en/en_US.dic` and `en/en_US.aff` of the same commit
- Version: 2020.12.07 (`5ef55f9`)
- Licence: permissive. The copyright and permission notices have to go with the copies, Ispell's
  BSD notice included
  ([full text](https://github.com/LibreOffice/dictionaries/blob/79195b017e6d70151337856c59e7d13d311d6630/en/README_en_US.txt),
  [project](http://wordlist.aspell.net/))
- Use: English words of a classroom
- Credit: "SCOWL, Copyright 2000-2018 Kevin Atkinson. Affix file derived from Ispell, Copyright
  1993 Geoff Kuenning." and the full notice above

### FrequencyWords, OpenSubtitles 2018

- Files: `content/2018/pt_br/pt_br_full.txt` and `content/2018/en/en_50k.txt` of
  [hermitdave/FrequencyWords at `525f9b56`](https://github.com/hermitdave/FrequencyWords/tree/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018)
- Version: 2018 lists; the files last changed in February 2019
- Licence: CC BY-SA 4.0 for the content, MIT for the code
  ([README](https://github.com/hermitdave/FrequencyWords/blob/525f9b560de45753a5ea01069454e72e9aa541c6/README.md),
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/))
- Use: how often each word is written. The counts are in `vocabulary.tsv`, so giving that file to
  others asks for the same licence and a note that it was changed
- Credit: "Frequências de FrequencyWords, de Hermit Dave (CC BY-SA 4.0), modificadas, a partir do
  corpus OpenSubtitles 2018 (OPUS, Lison, Tiedemann e Kouylekov, 2018)."
  ([corpus](https://opus.nlpl.eu/datasets/OpenSubtitles), [paper](https://aclanthology.org/L18-1275/))

### IBGE, Nomes no Brasil, Censo 2022

- API: [first names](https://servicodados.ibge.gov.br/api/v3/nomes/2022/localidade/0/ranking/nome?page=1)
  and [surnames](https://servicodados.ibge.gov.br/api/v3/nomes/2022/localidade/0/ranking/sobrenome?page=1)
- Version: Censo 2022; the 15,000 most common first names and 12,000 most common surnames, fetched
  on 2026-12-17
- Licence: **no written licence found** for this data
  ([technical note](https://censo2022.ibge.gov.br/nomes/nota_tecnica/notatecnica.pdf)). The
  institution's copyright page refused the automated check (403), so a person has to read it
- Use: which words are names, and of how many people. Only totals: nobody is identified
- Credit: "Fonte: IBGE, Censo Demográfico 2022, Nomes no Brasil."

## Still open

- MPL version of VERO, and whether `vocabulary.tsv` may join VERO (LGPL/MPL) and FrequencyWords
  (CC BY-SA) in one file that is given to others. Reading it only on the server does not give it
  to anybody, but a public repository or image would. This is a reading of the licences, not legal
  advice.
- IBGE's terms of reuse.
