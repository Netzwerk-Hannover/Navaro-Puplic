# NAVARO Studios Public Bot

Öffentlicher, modularer Discord-Bot für Community-, Gaming-, Creator- und Roleplay-Server. Laufzeit: Node.js 24, discord.js 14 und SQLite.

## Installation

1. Node.js 24 installieren.
2. `npm install` ausführen.
3. `.env.example` nach `.env` kopieren.
4. `BOT_TOKEN`, `BOT_CLIENT_ID` und `BOT_OWNER_ID` eintragen.
5. Im Discord Developer Portal die privilegierten Intents **Server Members Intent** und **Message Content Intent** aktivieren.
6. Den Bot mit den Scopes `bot` und `applications.commands` einladen.
7. `npm run check` und anschließend `npm start` ausführen.

Die SQLite-Datei liegt standardmäßig unter `./data/navaro.sqlite`. Auf Hosting-Plattformen muss `./data` auf einem dauerhaften Volume liegen.

## Vorhandene Module

- **Tickets:** privater Ticketkanal, Auswahlgrund, Team-/Moderatorrechte und Schließen.
- **Willkommen:** konfigurierbare Begrüßung mit `{user}` und `{server}`.
- **Verlassen:** konfigurierbare Nachricht beim Verlassen eines Mitglieds.

## Neue allgemeine Module

- **Moderation:** `/warn`, `/warnings`, `/timeout`, `/untimeout`, `/kick`, `/ban`, `/unban`, `/purge`, `/modlog`. Mit Fallnummern und Moderationsprotokoll.
- **Server-Logs:** Mitglieder, gelöschte/bearbeitete Nachrichten, Rollen, Kanäle und Voice. Nachrichteninhalte sind standardmäßig aus.
- **Verifizierung:** `/verify-config`, `/verify-panel`; konfigurierbare Rollenvergabe.
- **Selfroles:** `/selfrole add`, `/selfrole remove`, `/selfrole panel`; Allowlist und Rollen-Hierarchie-Schutz.
- **Vorschläge:** `/suggest`, `/suggestion-config`, `/suggestion-status`; Abstimmungsreaktionen und Diskussions-Threads.
- **Meldungen:** `/bug`, `/report`, `/report-config`, `/report-status`; Team-Benachrichtigung und Threads.
- **FAQ:** `/faq add`, `/faq remove`, `/faq search`, `/faq list`.
- **Umfragen:** `/poll` und `/poll-close`; bis zu fünf Antwortmöglichkeiten, automatisches Ende und Auswertung.
- **Ankündigungen:** `/announce`; Zielkanal, Titel, Text, optionale Rollen-Erwähnung und Bild.
- **Auto-Rollen:** `/autorole set`, `/autorole remove`; sichere Rolle für neue Mitglieder.
- **Erinnerungen:** `/remind`, `/reminders`, `/reminder-cancel`; private DM-Erinnerungen mit Speicherung.
- **Gewinnspiele:** `/giveaway start`, `/giveaway end`; Reaktionsbeitritt und automatische Auslosung.
- **Info & Utility:** `/ping`, `/serverinfo`, `/userinfo`, `/avatar`, `/roleinfo`, `/botinfo`, `/invite`.
- **AutoMod:** `/automod-config`; Filter für Einladungen, Links, Erwähnungsspam, Spam und Blockwörter.
- **Temporäre Voice-Kanäle:** `/tempvoice-config`, `/tempvoice-disable`; Räume automatisch erstellen und leere Räume löschen.
- **Serverstatistik:** `/stats-config`; zählt Mitglieder, Bots, Menschen und Boosts über einen Voice-Kanalnamen.
- **XP & Level:** `/rank`, `/level-top`, `/level-config`; XP mit Nachrichten-Cooldown und Rangliste.
- **Geburtstage:** `/birthday set`, `/birthday remove`, `/birthday list`, `/birthday-config`; Zeitzone und automatische Glückwünsche, ohne das Geburtsjahr zu speichern.

Alle Module werden über den zentralen `/setup`-Befehl aktiviert und konfiguriert. Das Dashboard enthält die Modul-Auswahl und eigene Einstellungsbereiche für Tickets, Willkommen, Verlassen, Logs, Moderation, Verifizierung, Selfroles, Vorschläge, Meldungen, AutoMod, Auto-Rollen, TempVoice, Statistiken, Levelsystem und Geburtstage. Separate Konfigurations-Slash-Commands werden nicht veröffentlicht. Funktionsbefehle wie `/warn`, `/poll`, `/suggest`, `/bug`, `/report` und `/rank` bleiben bestehen.

Beim ersten Beitritt in einen Server erstellt NAVARO einmalig einen schreibgeschützten Kanal `#navaro-readme` mit einer Anleitung, Modulübersicht und den ersten Einrichtungsschritten. Der Kanal wird in der SQLite-Serverkonfiguration markiert und bei Neustarts nicht erneut erstellt. Dafür benötigt der Bot die Berechtigung **Kanäle verwalten**. Einstellungen und Daten werden über die Discord-Server-ID getrennt.

## Berechtigungen

Je nach aktivierten Modulen benötigt der Bot unter anderem View Channels, Send Messages, Embed Links, Read Message History, Attach Files, Manage Channels, Manage Roles, Moderate Members, Kick Members, Ban Members, Manage Messages, Add Reactions und Move Members. Die Bot-Rolle muss oberhalb der Rollen liegen, die der Bot verwalten soll.

## Daten und Sicherheit

Die Datenbank speichert Serverkonfigurationen, Moderationsfälle, Vorschläge, Meldungen, FAQ, Erinnerungen, Umfragen und Gewinnspiele. Eine echte `.env`, Tokens oder andere Zugangsdaten dürfen niemals committet werden.

## Prüfungen

`npm run check` prüft die Syntax aller JavaScript-Dateien, Moduldefinitionen, eindeutige Slash-Commands und die SQLite-Tabellen sowie die servergetrennte Modulaktivierung.
