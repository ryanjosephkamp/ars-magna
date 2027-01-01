---
license: cc-by-sa-4.0
pretty_name: Ars Magna Atlas
language:
- en
size_categories:
- 1M<n<10M
tags:
- anagrams
- wordplay
- lexicon
- word-list
- english
configs:
- config_name: two-words
  default: true
  data_files:
  - split: atlas
    path: data/two-words.parquet
- config_name: words
  data_files:
  - split: atlas
    path: data/words.parquet
- config_name: families
  data_files:
  - split: atlas
    path: data/families.parquet
- config_name: one-letter-more
  data_files:
  - split: atlas
    path: data/one-letter-more.parquet
- config_name: same-meaning
  data_files:
  - split: atlas
    path: data/same-meaning.parquet
- config_name: entries
  data_files:
  - split: atlas
    path: data/entries.parquet
---

# Ars Magna Atlas

Which English words and phrases turn into which, and how they connect: every one-word and two-word anagram of
{{words}} words, every pair of dictionary entries with the same letters, and every step from one word to another by
adding a letter.

| Table | Rows | One row says |
|---|---:|---|
{{tables}}

Some of what is in it:

- **Definitions that agree.** `dormitory` is `dirty room`, and WordNet defines a dormitory with the word *room*. The
  `clue` column marks {{clues}} two-word anagrams like that one, among them `postings` = `stop sign` and `facades` =
  `sad face`.
- **Anagrams that mean the same.** `angered` and `enraged` share a definition. So do `sideburns` and `burnsides`, and
  WordNet defines `veto` with `vote`.
- **Entries nobody paired on purpose.** `civil engineers` = `receiving lines`, `microminerals` = `minor miracles`,
  `oriental carpet` = `centroparietal`.
- **Words that stand alone.** {{lone}} of the {{words}} words have no one-word or two-word anagram here at all.

## What complete means here

A list of all anagrams has no end: any two texts together make a third. So the atlas says exactly what it covers, and
covers all of it.

**The entries** are the {{entries}} strings of the [CEOL Universe's open subset](https://huggingface.co/datasets/ryanjosephkamp/ceol-universe-open),
which is what six open lists of English have: WordNet 3.0, the English Wiktionary, three hunspell dictionaries, and
SCOWL up to size 70. They are words, compounds, names, and phrases.

**The checked words** are {{words}} of them: the ones that are a single word of the letters a to z, that at least two of the
six lists have, and that the vocabulary of [Ars Magna](https://ars-magna.pages.dev/) has. Of the one-letter strings, only
`a`, `i`, and `o` count.

Within that, nothing is left out:

- `two-words` has **every** pair of checked words that uses exactly the letters of a checked word.
- `words` has **every** other checked word with the same letters, in its `one_word` column.
- `one-letter-more` has **every** pair of checked words where one has the other's letters and one more.
- `families` has **every** set of entries that share their letters, as long as at least two of them are truly rearranged. The
  same letters in the same order (`home birthing`, `homebirthing`) do not make a family, and neither do the same words in
  another order.

Letters are compared as a to z. Accents fold (`é` is `e`), ligatures split, and spaces, hyphens, and apostrophes do not count.

## Limits

- **A row says that letters match.** It does not say that a phrase makes sense. Most two-word anagrams don't. `cost`, `common`,
  and `clue` are there to find the ones that do.
- **Word lists have odd words in them.** Being on two lists is a low bar, and the lists are not independent: the hunspell
  dictionaries come from SCOWL. For everyday words only, keep the rows where `common` is true: {{commonTwo}} of the two-word rows.
- **Names, slurs, and crude words are in the lists,** and so in here. Nothing was removed for being offensive.
- **`clue` and `same-meaning` go by WordNet's wording alone.** They miss most pairs a person would call related, and now and
  then catch a coincidence.
- **Three words and more are counted, not listed.** `all_common_count` says how many anagrams of any length a word has:
  `{{most.word}}` has {{most.n}}.

## The columns

**`two-words`**, sorted by `word` and then by `cost`

| Column | Type | Meaning |
|---|---|---|
| `word` | string | a checked word |
| `first`, `second` | string | two checked words that use its letters, in the order that reads better |
| `common` | bool | all three are in Ars Magna's Common dictionary, which is everyday words |
| `cut` | bool | the word is just the two put together (`steamboat`, `steam boat`) |
| `clue` | string or null | the one of the two that has to do with the word: they share a WordNet sense, or one is used to define the other. Not given where the spelling shows it |
| `cost` | float | how hard the phrase is to read as English, by Ars Magna's own rule: how common its words are, and whether words of their kinds go together. Lower reads better |

**`words`**

| Column | Type | Meaning |
|---|---|---|
| `word` | string | a checked word |
| `letters` | string | its letters in the order of the alphabet, the key every anagram shares |
| `length` | int32 | how many letters |
| `common` | bool | in the Common dictionary |
| `listed_by` | string | the open lists that have it, joined by `;` |
| `scowl_size` | int32 or null | the smallest SCOWL list that has it, 10 for the most ordinary words to 70; null when none does |
| `one_word` | list of strings | the other checked words with the same letters |
| `one_word_count`, `two_word_count` | int32 | how many one-word and two-word anagrams it has here |
| `one_letter_more_count`, `one_letter_less_count` | int32 | how many checked words have its letters and one more, or all but one |
| `all_common_count` | int64 | how many anagrams of any number of words it has with the Common dictionary and no one-letter words, counted exactly. Words that share their letters count once, the order of words does not matter, and the word itself is left out. This is the total the site shows for the word when its dictionary is set to Common |

**`families`**, the shortest first

| Column | Type | Meaning |
|---|---|---|
| `letters`, `length` | string, int32 | the letters they share, in the order of the alphabet, and how many |
| `entries` | list of strings | every entry with those letters |
| `orders` | int32 | in how many truly different orders they put them |
| `phrases`, `names`, `checked` | int32 | how many of the entries are more than one word, are marked as names, and are checked words |

**`one-letter-more`**

| Column | Type | Meaning |
|---|---|---|
| `word`, `letter`, `result` | string | a checked word, the letter added, and the checked word that makes |
| `common` | bool | both words are in the Common dictionary |
| `shuffled` | bool | the letters had to move. `cat` to `cart` is false; `cat` to `chat` is false; `cat` to `tact` is true |

**`same-meaning`**

| Column | Type | Meaning |
|---|---|---|
| `a`, `b` | string | two checked words that are anagrams |
| `relation` | string | `same-sense`: WordNet gives them one definition. `defines`: one is used in the definition of the other |
| `spelling` | bool | one word spelled two ways, as far as moving a single letter can tell (`theater`, `theatre`) |
| `same_root` | bool | they start the same way (`agonies`, `agonise`) |
| `definition` | string | the definition that connects them |

**`entries`**

| Column | Type | Meaning |
|---|---|---|
| `entry`, `letters`, `length`, `words` | string, string, int32, int32 | the entry, its letters in order, how many letters, and how many words |
| `listed_by` | string | the open lists that have it, joined by `;` |
| `google_books` | bool or null | it is a word in Google Books' English corpus; null for phrases |
| `name` | bool or null | WordNet or Wiktionary marks the phrase as a name; null for single words, which are not marked |
| `in_ars_magna`, `checked` | bool | the site's search knows it; it is a checked word |
| `orders` | int32 | in how many truly different orders entries put its letters: 1 when it has no anagram |

## Using it

```python
from datasets import load_dataset

two = load_dataset("{{repo}}", "two-words", split="atlas")
print(two.filter(lambda r: r["word"] == "dormitory")[0])
```

With DuckDB, nothing needs to be downloaded first:

```sql
-- The anagrams that comment on themselves, best first
SELECT word, first || ' ' || second AS phrase, clue
FROM 'hf://datasets/{{repo}}/data/two-words.parquet'
WHERE clue IS NOT NULL AND common AND NOT cut
ORDER BY cost LIMIT 100;

-- Phrases that turn into other phrases
SELECT entries FROM 'hf://datasets/{{repo}}/data/families.parquet'
WHERE phrases > 1 AND names = 0 AND orders > 1 AND length >= 12;
```

[The site](https://ars-magna.pages.dev/) finds the anagrams of any text, with any number of words.

## How it was made and checked

`pnpm atlas:build` in [the code](https://github.com/ryanjosephkamp/ars-magna) makes these files from the pinned sources in
about a minute, the same bytes each time. For each set of letters it walks a tree of all the others that fit inside it and
looks up what is left. No trained model is used anywhere.

`tools/atlas/check.py` then checks the files with separate code, from the lists themselves. It checks every row for what it
claims. It works the families and the one-letter steps out again in full, and the two-word anagrams for 400 words at
random against every checked word.

| File | Bytes | SHA-256 |
|---|---:|---|
{{files}}

## License

[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), because the English Wiktionary and FrequencyWords ask it of
anything made from them. `NOTICES.md` carries the notices of every source, and has to travel with a copy.

| Source | What it gives |
|---|---|
| [CEOL Universe, open subset](https://huggingface.co/datasets/ryanjosephkamp/ceol-universe-open), revision `{{lists}}` | every entry, and which lists have it |
| [Ars Magna Vocabulary](https://huggingface.co/datasets/ryanjosephkamp/ars-magna-vocabulary), revision `{{vocabulary}}` | which words the site knows |
| [FrequencyWords](https://github.com/hermitdave/FrequencyWords) | which words are everyday words |
| [WordNet 3.1](https://wordnet.princeton.edu/) | definitions, and what kind of word each can be |

To cite it: Ryan Kamp, *Ars Magna Atlas*, version 1.0, Hugging Face dataset `{{repo}}`.
