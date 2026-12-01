# NAVARO Studios Public Bot

Öffentlicher, modularer Discord-Bot für mehrere Server auf Node.js 24, discord.js 14 und SQLite.

## Einrichtung

1. Node.js 24 installieren.
2. `npm install` ausführen.
3. `.env.example` nach `.env` kopieren.
4. `BOT_TOKEN`, `BOT_CLIENT_ID` und `BOT_OWNER_ID` eintragen.
5. Im Discord Developer Portal die Intents **Server Members Intent** und **Message Content Intent** aktivieren.
6. Den Bot mit den Scopes `bot` und `applications.commands` einladen.
7. `npm run check` und anschließend `npm start` ausführen.

Der Bot benötigt je nach aktivierten Modulen unter anderem: View Channels, Send Messages, Embed Links, Read Message History, Attach Files, Manage Channels, Manage Roles, Moderate Members, Kick Members, Ban Members und Manage Messages. Gib nur die tatsächlich benötigten Berechtigungen frei.

## Kernfunktionen

- Servergetrennte Einstellungen und Modulaktivierung über `/setup`
- `/modules` und `/help` für die Modulübersicht
- Pro Server konfigurierbares Embed-Design über `/design`
- Standardfarbe `#005aff`, vollständig deaktivierbar mit `/design color off`
- Persistente SQLite-Daten und additive Datenbankmigrationen
- Welcome- und Leave-Nachrichten mit Platzhaltern sowie optionalem Embed
- Ticket-Auswahlmenü, Teamrolle, Übernahme, Schließen, Wiederöffnung und Transkript
- Moderation mit Verwarnungen, Timeout, Kick, Ban, Unban, Nachrichtenlöschung und Logs

## Konfiguration in Discord

- `/setup` aktiviert Module für den aktuellen Server. Bei mehr als 25 Modulen kann über `/setup seite:<nummer>` geblättert werden.
- `/design color #005aff` setzt die Serverfarbe.
- `/design color off` entfernt die Embed-Farbe vollständig. Es wird keine Ersatzfarbe gesetzt.
- `/design preview` zeigt das aktuell gespeicherte Design.
- `/ticket-config` setzt Ticket-Kategorie, Teamrolle und Transkriptkanal.
- `/modlog` setzt den Moderations-Logkanal.

## Daten und Sicherheit

SQLite speichert Serverkonfigurationen, Tickets und Moderationsfälle dauerhaft. Die Einstellungen werden über die Discord-Server-ID getrennt. Niemals eine echte `.env`, Tokens oder andere Zugangsdaten committen.

Die Moderations- und Ticketmodule müssen nach dem Aktivieren mit den erforderlichen Discord-Berechtigungen eingerichtet werden. Einzelne Module, die noch nicht vorhanden sind, werden nicht als fertig ausgegeben.
