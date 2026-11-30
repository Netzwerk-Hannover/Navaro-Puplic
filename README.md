# NAVARO Studios

Öffentlicher modularer Discord-Bot auf Node.js 24 und discord.js.

## Einrichtung
1. Node.js 24 installieren.
2. `npm install`
3. `.env.example` zu `.env` kopieren und Token, Client-ID und Owner-ID eintragen.
4. `npm start`

SQLite speichert persistente Serverdaten. Niemals die echte `.env` oder Tokens committen.

## Implementierungsstand
Das Grundgerüst enthält Konfiguration, SQLite-Registrierung, Modul-Lader, `/setup`-Auswahloberfläche, Owner-Grundbefehle, Avatar-Start-Hook und Guild-Join/Leave-Protokollierung. Die vollständigen Modulkonfigurationen, Ticketabläufe, Support-Warteraum, Shop- und weitere Fachmodule müssen noch ergänzt und getestet werden.
