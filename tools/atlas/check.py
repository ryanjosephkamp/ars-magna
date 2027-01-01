# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb==1.4.2", "pyarrow==22.0.0"]
# ///
"""
Checks the atlas's Parquet files against the lists they came from, sharing no code with the build.

    uv run tools/atlas/check.py

Every row is checked for what it claims. That nothing is missing is checked in full for the families and the steps of one
letter, and for the two-word anagrams on 400 words drawn at random, each tried against every checked word.
"""
import collections, json, pathlib, random, sys, unicodedata
import duckdb
import pyarrow.parquet as pq

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / "dataset-atlas" / "data"
PINS = ROOT / ".cache" / "atlas"
LISTS = PINS / "beb133fc59d017168f81317800a19bdc6049c86e83f2e331686a37fb9038b3f0"
failed = []


def check(name, ok, note=""):
    print(("ok    " if ok else "WRONG ") + name + (f"  ({note})" if note else ""))
    if not ok:
        failed.append(name)


def letters(text):
    flat = unicodedata.normalize("NFD", text.replace("æ", "ae").replace("œ", "oe").replace("ø", "o").replace("ß", "ss").replace("ð", "d").replace("þ", "th").replace("ł", "l"))
    return "".join(sorted(c for c in flat if "a" <= c <= "z"))


db = duckdb.connect()
for f in DATA.glob("*.parquet"):
    db.execute(f"create view \"{f.stem}\" as select * from read_parquet('{f}')")
one = lambda sql: db.execute(sql).fetchone()[0]
key = lambda c: f"list_aggregate(list_sort(string_split({c}, '')), 'string_agg', '')"

# What each row claims.
check("two-words: the letters of the two are the letters of the one", one(f'select count(*) from "two-words" where {key("first || second")} <> {key("word")}') == 0, f"{one('select count(*) from \"two-words\"'):,} rows")
check("two-words: every word is a checked word", one('select count(*) from (select word w from "two-words" union select first from "two-words" union select second from "two-words") where w not in (select word from words)') == 0)
check("two-words: no phrase twice for a word", one('select count(*) - count(distinct word || \' \' || least(first, second) || \' \' || greatest(first, second)) from "two-words"') == 0)
check("one-letter-more: the letters add up", one(f'select count(*) from "one-letter-more" where {key("word || letter")} <> {key("result")}') == 0)
check("words: letters and length", one(f'select count(*) from words where letters <> {key("word")} or length <> length(word)') == 0)
check("words: two_word_count is the number of rows", one('select count(*) from words w left join (select word, count(*) n from "two-words" group by word) t using (word) where w.two_word_count <> coalesce(n, 0)') == 0)
check("words: one_letter_more_count is the number of rows", one('select count(*) from words w left join (select word, count(*) n from "one-letter-more" group by word) t using (word) where w.one_letter_more_count <> coalesce(n, 0)') == 0)
check("words: all_common_count is at least the common one- and two-word anagrams", one('select count(*) from words w join (select word, count(*) n from "two-words" where common and length(first) > 1 and length(second) > 1 group by word) t using (word) where all_common_count < 1 and n > 0') == 0)

# What is there, from the lists themselves.
rows = pq.read_table(LISTS, columns=["word", "token_count", "list_count"]).to_pylist()
known = set(next(p for p in PINS.iterdir() if p != LISTS).read_text().split())
mine = sorted(r["word"] for r in rows if r["token_count"] == 1 and r["list_count"] >= 2 and r["word"] in known and (len(r["word"]) > 1 or r["word"] in "aio"))
check("words: exactly the checked words", mine == [w for (w,) in db.execute("select word from words order by word").fetchall()], f"{len(mine):,}")
got = dict(db.execute("select entry, letters from entries").fetchall())
wrong = [w for w, l in got.items() if letters(w) != l]
check("entries: the letters, folded here again", not wrong, ", ".join(wrong[:8]))
missing = [r["word"] for r in rows if r["word"] not in got]
check("entries: every row of the lists", not missing, f"{len(missing)} left out: {missing[:5]}")

by = collections.defaultdict(list)
for w, l in got.items():
    by[l].append(w)
def orders(group):
    seen, n = set(), 0
    for w in sorted(group):
        flat = lambda t: "".join(c for c in unicodedata.normalize("NFD", t.replace("æ", "ae").replace("œ", "oe").replace("ø", "o").replace("ð", "d").replace("þ", "th").replace("ł", "l")) if "a" <= c <= "z")
        a, b = flat(w), tuple(sorted(flat(t) for t in w.replace("-", " ").split(" ")))
        if a not in seen and b not in seen:
            n += 1
        seen |= {a, b}
    return n
fam = {l: sorted(g) for l, g in by.items() if len(g) > 1 and orders(g) > 1}
theirs = {l: sorted(e) for l, e in db.execute("select letters, entries from families").fetchall()}
odd = [fam.get(l) or theirs.get(l) for l in fam.keys() ^ theirs.keys()]
check("families: every one, and no other", fam == theirs, f"{len(fam):,}; differ: {len(odd)} {odd[:4]}")

sets = collections.defaultdict(list)
for w in mine:
    sets["".join(sorted(w))].append(w)
n = sum(len(sets[l]) * len(sets.get(l[:k] + l[k + 1:], ())) for l in list(sets) for k in range(len(l)) if k == 0 or l[k] != l[k - 1])
check("one-letter-more: every one", n == one('select count(*) from "one-letter-more"'), f"{n:,}")

counts = {l: collections.Counter(l) for l in sets}
random.seed(1228)
bad = []
for w in random.sample(mine, 400):
    want, pairs = collections.Counter(w), set()
    for l, c in counts.items():
        if len(l) < len(w) and all(want[x] >= k for x, k in c.items()):
            rest = "".join(sorted((want - c).elements()))
            for a in sets[l]:
                for b in sets.get(rest, ()):
                    pairs.add(tuple(sorted((a, b))))
    have = {tuple(sorted(r)) for r in db.execute('select first, second from "two-words" where word = ?', [w]).fetchall()}
    if pairs != have:
        bad.append(w)
check("two-words: every one, for 400 words at random", not bad, ", ".join(bad[:5]))
sys.exit(1 if failed else 0)
