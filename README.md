# Kupongbordet (mobil PWA)

Personlig tippare för Stryktipset / Europatipset med synligt matchminne.

## Kör lokalt

```bash
npm install
npm run dev
```

Öppna `http://127.0.0.1:5173`. På telefon i samma nät: bygg och servera `dist/`, eller använd en tunnel.

## Installera på telefon

1. Öppna appen i Safari (iOS) eller Chrome (Android).
2. Dela / meny → **Lägg till på hemskärmen**.
3. Appen körs fristående (PWA) med offline-cache via service worker.

## Vad som är “smartare”

- Regelbaserad tippmotor (oddsfavorit → streck → H2H-minne).
- ≥2 H2H + dominant tecken som motsäger favoriten **bryter spik → halvgardering**.
- Varje match visar steg-för-steg-förklaring och tidigare möten.
- Lokal träffstatistik när facit fylls i.

Data lagras i `localStorage` (`kb2:*`). Exempelomgång är seedad — ingen live-inlämning till Svenska Spel.
