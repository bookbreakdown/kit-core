# Anchor fixtures (one-app G3a)

- `aq-article-I-2-3.json`: Summa Theologiae I, q. 2, a. 3 ("Whether God exists?") as the live Aquinas API serves it,
  fetched read-only as a guest on 2026-12-01 (`GET https://my.cleartexteditions.com/api/aq/articles/I/2/3`, `X-App: aquinas`).
  Kept: identity, title and `blocks` (index + text) and `rights`; the notes, audio and offer fields were dropped.
  Public-domain text (English Dominican Fathers, 1920).
- EC Genesis 1 (Brenton) is `../timing/ec-v1-brenton-ch1-chapter.json` (pulled in G2), reused here.
