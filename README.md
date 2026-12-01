# NAVARO Studios Public Bot

Öffentlicher, modularer Discord-Bot für mehrere Server auf Node.js 24, discord.js 14 und SQLite.

## Einrichtung

1. Node.js 24 installieren.
2. `npm install` ausführen.
3. `.env.example` nach `.env` kopieren.
4. `BOT_TOKEN`, `BOT_CLIENT_ID` und `BOT_OWNER_ID` eintragen.
5. Im Discord Developer Portal **Server Members Intent** und **Message Content Intent** aktivieren. Für DM-Bewerbungen muss der Bot zusätzlich die Direct-Messages-Gateway-Events abonnieren, was der Code bereits tut.
6. Den Bot mit den OAuth2-Scopes `bot` und `applications.commands` einladen. Für einen allgemein nutzbaren Bot in der Discord Developer Portal App die öffentliche Bot-Nutzung aktivieren.
7. `npm run check` und anschließend `npm start` ausführen.

Der Host muss ein dauerhaftes Volume für `./data` bereitstellen, sonst geht die SQLite-Datenbank bei einem Container-Neustart oder Re-Deploy verloren.

## Implementierte Module

- **Grundsystem:** servergetrennte Einstellungen, Modulaktivierung über `/setup`, Mehrseiten-Menü, `/help`, `/modules`, Owner-Sperre.
- **Design:** `/design color`, `/design footer`, `/design timestamp`, `/design preview`; Standardfarbe `#005aff`, pro Server änderbar oder mit `/design color off` vollständig ohne Ersatzfarbe.
- **Willkommen / Verlassen:** `/welcome-config` und `/leave-config`, Platzhalter, optionales Embed und Avatar.
- **Tickets:** Select-Menü, private Kanäle, Teamrolle, Übernahme, Schließen/Wiederöffnen und Transkript. Vor dem Panel müssen Teamrolle und Logkanal mit `/ticket-config` gesetzt werden.
- **Support:** Text-Supportkanäle, Teamübernahme, Schließen, optionaler Voice-Warteraum und Team-Benachrichtigung.
- **Moderation:** `/warn`, `/warnings`, `/timeout`, `/untimeout`, `/kick`, `/ban`, `/unban`, `/purge`, `/modlog`; persistente Fallhistorie.
- **Verifizierung / Selfroles:** Regelbestätigung, Rollenvergabe, sichere Selfrole-Allowlist und Rollenmenüs.
- **Vorschläge / Bugs:** Einreichung, Teambenachrichtigung bei Bugs, automatische Diskussionsthreads und Statusverwaltung.
- **FAQ:** Einträge nach Kategorien speichern, suchen, auflisten und entfernen.
- **Bewerbungen:** DM-Fragen, gespeicherter Gesprächsstand, Protokollkanal und Annahme/Ablehnung.
- **Logs:** Mitglieds-, Nachrichten-, Rollen-, Kanal- und Voice-Ereignisse; Nachrichteninhalte sind standardmäßig deaktiviert.
- **Umfragen:** bis zu fünf Antwortmöglichkeiten, Reaktionsabstimmung und automatisches Ende.
- **Geburtstage:** Datum pro Server speichern, Zeitzone konfigurieren und automatische Nachricht am Geburtstag. Es wird kein Geburtsjahr gespeichert.

## Konfiguration in Discord

- `/setup` aktiviert Module für den aktuellen Server. Bei mehr als 25 Modulen kann über `/setup seite:<nummer>` geblättert werden.
- `/design color #005aff` setzt die Serverfarbe.
- `/design color off` entfernt die Embed-Farbe vollständig. Es wird keine Ersatzfarbe gesetzt.
- `/design preview` zeigt das aktuell gespeicherte Design.
- `/ticket-config` setzt Ticket-Kategorie, Teamrolle und Transkriptkanal; alle drei Werte sollten vor `/ticket-panel` gesetzt sein.
- `/modlog` setzt den Moderations-Logkanal.
- `/support-config` setzt Support-Teamrolle, Text-Kategorie, Protokollkanal und optionalen Voice-Warteraum.
- `/verify-config` und `/verify-panel` richten die Verifizierung ein.
- `/selfrole add`, `/selfrole remove` und `/selfrole panel` verwalten Selfroles.
- `/suggestion-config`, `/bug-config`, `/application-config`, `/logs-config`, `/birthday-config` konfigurieren die jeweiligen Zielkanäle.
- `/poll` erstellt eine Umfrage; `/birthday set TT.MM.` speichert deinen Geburtstag auf dem jeweiligen Server.

## Berechtigungen

Je nach aktivierten Modulen benötigt der Bot: View Channels, Send Messages, Embed Links, Read Message History, Attach Files, Manage Channels, Manage Roles, Moderate Members, Kick Members, Ban Members, Manage Messages und für Voice-Support zusätzlich Move Members und Connect. Gib nur die für die tatsächlich genutzten Module erforderlichen Rechte frei. Die Bot-Rolle muss oberhalb der Rollen liegen, die der Bot verwalten soll.

## Daten und Sicherheit

SQLite speichert Serverkonfigurationen, Tickets, Supportanfragen, Moderationsfälle, Bewerbungen, FAQ, Vorschläge, Bugmeldungen, Umfragen und Geburtstage dauerhaft. Die Einstellungen werden über die Discord-Server-ID getrennt. Niemals eine echte `.env`, Tokens oder andere Zugangsdaten committen.

## Noch nicht umgesetzt

Die im Konzept ebenfalls genannten Gaming-/Roleplay-Funktionen (Fraktionsverwaltung und Dienstsysteme), Shop/Währung, kaufbare Rollen, Level-/XP-System, Statistiken und benutzerdefinierte Bewerbungsfragen sind noch offen. Sie werden nicht als fertig ausgegeben.
