# NAVARO Studios Public Bot

Öffentlicher, modularer Discord-Bot für mehrere Server auf Node.js 24, discord.js 14 und SQLite.

## Einrichtung

1. Node.js 24 installieren.
2. `npm install` ausführen.
3. `.env.example` nach `.env` kopieren.
4. `BOT_TOKEN`, `BOT_CLIENT_ID` und `BOT_OWNER_ID` eintragen.
5. Im Discord Developer Portal **Server Members Intent** und **Message Content Intent** aktivieren. Für DM-Bewerbungen ist der Direct-Messages-Gateway-Intent im Code ebenfalls aktiviert.
6. Den Bot mit den OAuth2-Scopes `bot` und `applications.commands` einladen. Für einen allgemein nutzbaren Bot in der Discord Developer Portal App die öffentliche Bot-Nutzung aktivieren.
7. `npm run check` und anschließend `npm start` ausführen.

Der Host muss ein dauerhaftes Volume für `./data` bereitstellen, sonst geht die SQLite-Datenbank bei einem Container-Neustart oder Re-Deploy verloren.

## Implementierte Module

- **Grundsystem:** servergetrennte Einstellungen, Modulaktivierung über `/setup`, Mehrseiten-Menü, `/help`, `/modules`, `/ping`, `/invite`, `/botinfo`, `/serverinfo`, `/userinfo` und Owner-Sperre.
- **Design:** `/design color`, `/design footer`, `/design timestamp`, `/design thumbnail`, `/design banner`, `/design preview`; Standardfarbe `#005aff`, pro Server änderbar oder mit `/design color off` vollständig ohne Ersatzfarbe.
- **Willkommen / Verlassen:** `/welcome-config` und `/leave-config`, Platzhalter, optionales Embed, Avatar und konfigurierbare Autorolle.
- **Tickets:** Select-Menü, private Kanäle, Teamrolle, Übernahme, Schließen/Wiederöffnen, Transkript und optionale 1–5-Sterne-Bewertung mit Logeintrag. Vor dem Panel müssen Teamrolle und Logkanal mit `/ticket-config` gesetzt werden.
- **Support:** Text-Supportkanäle, Teamübernahme, Schließen, optionaler Voice-Warteraum und Team-Benachrichtigung.
- **Moderation:** `/warn`, `/warnings`, `/timeout`, `/untimeout`, `/kick`, `/ban`, `/unban`, `/purge`, `/modlog`; persistente Fallhistorie.
- **Verifizierung / Selfroles:** Regelbestätigung, Rollenvergabe, sichere Selfrole-Allowlist und Rollenmenüs.
- **Vorschläge / Bugs:** Einreichung, Teambenachrichtigung bei Bugs, automatische Diskussionsthreads und Statusverwaltung.
- **FAQ:** Einträge nach Kategorien speichern, suchen, auflisten und entfernen.
- **Bewerbungen:** DM-Fragen, anpassbare Fragen pro Bewerbungsart, gespeicherter Gesprächsstand, Protokollkanal und Annahme/Ablehnung.
- **Logs:** Mitglieds-, Nachrichten-, Rollen-, Kanal- und Voice-Ereignisse; Nachrichteninhalte sind standardmäßig deaktiviert.
- **Umfragen / Geburtstage:** Bis zu fünf Abstimmungsoptionen, automatisches Umfrageende, Geburtstagsnachrichten mit Server-Zeitzone. Geburtstage speichern kein Geburtsjahr.
- **Community-Wirtschaft:** Servergetrennte Coins, Daily-Belohnung, Inventar, Shop, kaufbare Rollen, Transaktionshistorie und Rangliste.
- **XP & Level:** XP pro Nachricht mit 60-Sekunden-Cooldown, Rangprofile, Rangliste und konfigurierbare Levelaufstiegsnachrichten.
- **Teamverwaltung:** Freigegebene Teamrollen, Rollenvergabe und Teamübersichten.
- **Roleplay:** Fraktionsverwaltung, Mitgliederränge, optionale Fraktionsrollen, Dienststart/-ende, Dienststatus, Dienst-Rangliste und eigenes RP-Regelwerk.
- **Ankündigungen:** Gestaltete Ankündigungen mit optionalem Bild und gezielter Rollen-Erwähnung.

## Konfiguration in Discord

- `/setup` aktiviert Module für den aktuellen Server. Bei mehr als 25 Modulen kann über `/setup seite:<nummer>` geblättert werden.
- `/design color #005aff` setzt die Serverfarbe.
- `/design color off` entfernt die Embed-Farbe vollständig. Es wird keine Ersatzfarbe gesetzt.
- `/design thumbnail url:<https-url|off>` und `/design banner url:<https-url|off>` setzen bzw. entfernen die serverweiten Bildstandards.
- `/design preview` zeigt das aktuell gespeicherte Design.
- `/ping`, `/botinfo`, `/serverinfo` und `/userinfo` liefern grundlegende Status- und Informationsdaten; `/invite` erstellt den Einladungslink.
- `/ticket-config` setzt Ticket-Kategorie, Teamrolle und Transkriptkanal; Teamrolle und Logkanal müssen vor `/ticket-panel` gesetzt sein.
- `/modlog` setzt den Moderations-Logkanal.
- `/support-config` setzt Support-Teamrolle, Text-Kategorie, Protokollkanal und optionalen Voice-Warteraum.
- `/verify-config` und `/verify-panel` richten die Verifizierung ein.
- `/selfrole add`, `/selfrole remove` und `/selfrole panel` verwalten Selfroles.
- `/suggestion-config`, `/bug-config`, `/application-config`, `/application-questions`, `/logs-config` und `/birthday-config` konfigurieren weitere Module.
- `/economy-config`, `/shop`, `/coins-admin`, `/daily` und `/balance` steuern die Server-Wirtschaft.
- `/level-config`, `/rank` und `/level-top` steuern und zeigen XP.
- `/team role-add` gibt eine Teamrolle frei; anschließend können berechtigte Teamleiter `/team add` und `/team remove` nutzen.
- `/fraktion`, `/dienst`, `/dienst-top` und `/rp-rules` verwalten Roleplay-Daten.
- `/announce` veröffentlicht eine Serverankündigung.
- `/poll` erstellt eine Umfrage; `/birthday set TT.MM.` speichert deinen Geburtstag auf dem jeweiligen Server.

## Berechtigungen

Je nach aktivierten Modulen benötigt der Bot: View Channels, Send Messages, Embed Links, Read Message History, Attach Files, Manage Channels, Manage Roles, Moderate Members, Kick Members, Ban Members, Manage Messages und für Voice-Support zusätzlich Move Members und Connect. Gib nur die für die tatsächlich genutzten Module erforderlichen Rechte frei. Die Bot-Rolle muss oberhalb der Rollen liegen, die der Bot verwalten soll.

## Daten und Sicherheit

SQLite speichert Serverkonfigurationen, Tickets, Supportanfragen, Moderationsfälle, Bewerbungen, FAQ, Vorschläge, Bugmeldungen, Umfragen, Geburtstage, Coins, Inventare, XP, Fraktionen und Dienstzeiten dauerhaft. Einstellungen, Kontostände und Community-Daten sind über die Discord-Server-ID getrennt. Niemals eine echte `.env`, Tokens oder andere Zugangsdaten committen.

## Noch offen

Eine konkrete externe Spielserver-Statusanzeige benötigt die jeweilige zuverlässige Server-API. Da keine API-Details für einen bestimmten Spielserver vorliegen, wird kein Status erfunden. Erweiterte Ingame-Synchronisationen oder Fraktionsdaten aus einem Spiel werden ebenfalls erst mit einer echten Schnittstelle ergänzt.
