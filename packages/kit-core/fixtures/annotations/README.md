# Annotation fixtures (one-app G3b)

- `ec-v1-brenton-ch1-annotations.json`: EC Genesis 1 (Brenton) notes exactly as the live API serves them to a guest,
  fetched read-only on 2026-12-01 (`GET https://my.cleartexteditions.com/api/ec/editions/v1-brenton/chapters/1/annotations`,
  `X-App: ethiopiancanon`). Two notes, at 1:1 (words 0–2) and 1:27 (words 4–9); both free (Genesis is free in full).
- `ec-offer-ec-unlock.json`: the real `ec-unlock` offer block, from Exodus 4's annotations payload (same day, guest).
- A locked note is not served to guests in any chapter tried (they get the free share), so tests lock a real note with the
  server's own rule, `EcAccessRule::note()`: `locked:true`, `text:null`, `audio_url:null`, `locked_label` from config.
