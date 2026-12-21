# Kortkoll

Webbapp (PWA) som visar vad Pokémonkort är värda i kronor, med en samling som räknar ihop totalvärdet.

- **Priser:** [TCGdex](https://tcgdex.dev) (Cardmarket i EUR och TCGplayer i USD), gratis och utan nyckel. Pokémon TCG API används bara som reserv tills det stängs 2027-03-01.
- **Växelkurs:** [Frankfurter](https://frankfurter.dev) (ECB-kurser), hämtas högst var 12:e timme.
- **Samlingen** sparas i webbläsarens localStorage på enheten. Använd *Säkerhetskopia* för att flytta den.
- **Skanna kort:** kameran läser kortet live med [Tesseract.js](https://github.com/naptha/tesseract.js) direkt i telefonen (filerna ligger i `www/vendor/tesseract/`). Namn och kortnummer måste stämma.
- **Skanna flera i rad:** varje kort läggs direkt i samlingen och kameran fortsätter. Samma kort räknas inte två gånger i följd, fler exemplar läggs till med +.
- **Prishistorik:** Cardmarkets snitt för 30/7/1 dagar, plus en egen historik som byggs upp varje dag du öppnar kortet eller uppdaterar samlingen.

## Struktur

Allt som körs ligger i `www/` och är vanlig HTML, CSS och JavaScript utan byggsteg.

- `www/index.html`, `www/styles.css`, `www/app.js`: appen
- `www/manifest.webmanifest`, `www/sw.js`, `www/icons/`: gör den installerbar och startbar utan nät
- `.github/workflows/pages.yml`: publicerar `www/` på GitHub Pages vid varje push till `main`

## Köra lokalt

```sh
python3 -m http.server 8000 -d www
```

## Göra en riktig mobilapp senare (Capacitor)

`capacitor.config.json` pekar redan på `www/`.

```sh
npm init -y
npm i @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap add android   # och/eller: npx cap add ios (kräver Mac + Xcode)
npx cap sync
npx cap open android
```

Byt `appId` till ett eget unikt id innan appen laddas upp i butikerna.

## API-nyckel (valfritt)

Utan nyckel tillåter Pokémon TCG API ungefär 1 000 anrop per dygn. En gratis nyckel från dev.pokemontcg.io kan sparas i webbläsarens konsol med
`localStorage.setItem('kk.apikey', JSON.stringify('DIN-NYCKEL'))`.
