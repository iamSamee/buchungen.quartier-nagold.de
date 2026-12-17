# Quartier Nagold – Buchungsverwaltung

Eigenständige Web-App, mit der der Vermieter seine Quartiere verwaltet:
Anfragen, Buchungen, Kalender, Sperrzeiten, Preise und Zusatzleistungen.
Unabhängig von der Website (`../quartier-nagold`): eigener Code, eigener
Login, eigene Datenbank.

## Start

```bash
npm install
cp .env.example .env.local
npm run user -- add ich@example.com   # ersten Benutzer anlegen
npm run dev                  # http://localhost:3100
npm run build && npm start   # Produktion, Port 3100
```

Benötigt **Node.js 22.13+** (nutzt das eingebaute `node:sqlite`, keine native Abhängigkeit).

## Logins

Jeder Benutzer meldet sich mit **E-Mail und Passwort** an. „Passwort vergessen“
schickt einen Link (60 Minuten gültig, nur einmal nutzbar) über den SMTP-Zugang
der Website. Unter Einstellungen kann jeder sein Passwort ändern; dabei werden
andere Geräte abgemeldet.

**Benutzer & Rechte** (Einstellungen, nur für Administratoren): Benutzer anlegen,
Rolle wählen, Seiten freigeben, löschen. Neue Benutzer bekommen eine E-Mail mit
einem Link (7 Tage gültig), um ihr Passwort selbst festzulegen.

- **Administrator**: alles, auch löschen und Benutzer verwalten.
- **Mitarbeiter**: nur die freigegebenen Seiten (z. B. Anfragen, Buchungen,
  Kalender); kann nichts löschen. „Mein Konto“ (Passwort ändern) hat jeder.

Es bleibt immer mindestens ein Administrator. Bestehende Benutzer wurden beim
Update zu Administratoren. Notfalls geht es auch per Befehl:

```bash
# auf dem Server
sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh add name@example.com "Vorname Nachname"
sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh list
sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh password name@example.com   # neues Passwort, alle Geräte abmelden
sudo /var/www/quartier-nagold-buchungen/current/deploy/user.sh remove name@example.com

# lokal
npm run user -- add name@example.com "Vorname Nachname"
```

`add` und `password` erzeugen ein zufälliges Passwort und zeigen es einmal an.

## Funktionen

| Bereich | Was es tut |
| --- | --- |
| Übersicht | Offene Anfragen, Belegung heute, Auslastung und Umsatz des Monats, An-/Abreisen der nächsten 14 Tage |
| Kalender | Monatsansicht je Quartier, Anfragen in eigener Zeile, Klick auf freien Tag legt Buchung an |
| Anfragen | Board (Neu / Angebot gesendet / Angenommen) oder Liste mit Verfügbarkeit je Quartier: Angebot senden, bestätigen, reservieren oder ablehnen |
| Buchungen | Kommend / aktuell / vergangen / storniert, Suche, Detailseite mit Verlauf und Notizen. Offene Anfragen erscheinen hier erst nach der Bestätigung |
| Verfügbarkeit | Zeiträume sperren (Renovierung, Eigennutzung, Buchungen über andere Portale) |
| Rechnungen | Rechnung aus der Buchung, PDF per E-Mail; optional automatische Kopie (BCC) an den Steuerberater (Einstellungen → Rechnungsdaten) |
| Preise & Extras | Quartiere, Preisstaffeln nach Aufenthaltsdauer (Nacht/Monat, pro Person oder pauschal), Saisonpreise, Zusatzleistungen |

Status: **Anfrage** → **Reserviert** (blockiert den Zeitraum) → **Bestätigt**;
außerdem **Abgelehnt** und **Storniert**. Reserviert und Bestätigt verhindern
Doppelbuchungen – im Browser als Warnung, auf dem Server als harte Prüfung.
Der Abreisetag ist für die nächste Anreise frei.

## Preise

Pro Quartier gilt die Preisstufe mit der höchsten erreichten Nächtezahl.
Monatspreise werden anteilig berechnet (Preis × Nächte / 30). Saisonpreise
ersetzen den Nachtpreis für die Nächte im Zeitraum. Der Übernachtungspreis kann
je Buchung manuell überschrieben werden. Der Gesamtbetrag wird beim Speichern
festgeschrieben – spätere Preisänderungen ändern alte Buchungen nicht.

Startwerte stammen von der Website (62 €/Nacht, 1.400 / 1.290 / 1.180 €/Monat
ab 3 / 6 / 9 Monaten, **pro Person**, Mindestaufenthalt 29 Nächte) und sollten
mit dem Kunden geprüft werden.

## Daten

SQLite-Datei `data/buchungen.db` (oder `$DATA_DIR/buchungen.db`). Wird beim
ersten Start angelegt. Enthält personenbezogene Daten – nicht committen (steht
in `.gitignore`).

**Backup** (auch im laufenden Betrieb sicher):

```bash
sqlite3 data/buchungen.db ".backup 'backup-$(date +%F).db'"
```

## Anfragen von der Website

Die App nimmt Anfragen unter `POST /api/anfragen` entgegen, sobald
`INTAKE_API_KEY` gesetzt ist. Die Feldnamen entsprechen dem, was das
Website-Formular heute schon an seine eigene `/api/anfrage` schickt:

```bash
curl -X POST https://<buchungs-domain>/api/anfragen \
  -H "Authorization: Bearer $INTAKE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"arrivalDate":"2027-01-10","departureDate":"2027-02-15","guests":2,"rooms":1,
       "firstName":"Max","lastName":"Muster","company":"privat","email":"max@example.com",
       "phone":"0170 000000","message":"…","inquiryType":"private","source":"formular"}'
```

Antwort: `201 {"success":true,"id":…}`. Ohne gültigen Schlüssel `401`.
E-Mail und Telefon sind Pflicht, sonst `422 {"error":"missing_contact"}`.
Optional: `"vatId"` (USt-IdNr. bei Firmenbuchungen, erscheint auf der Rechnung).

## Angebote

Ablauf: Anfrage → Quartier wählen, bei Bedarf Preis oder Zusatzleistungen
anpassen → **Angebot senden** (auf der Anfragen-Liste, der Buchungsseite oder
beim Erfassen einer neuen Anfrage „Speichern & Angebot senden“). Der Gast bekommt eine E-Mail ohne
PDF mit Quartier, Zeitraum, Preisübersicht und zwei Buttons: **Angebot annehmen**
und **Ablehnen**. Die Buttons öffnen eine Seite (`/angebot`, signierter Link,
ohne Login), auf der der Gast noch einmal tippt – Link-Scanner in Mailprogrammen
lösen so nichts aus.

- **Angenommen**: Ist das Quartier noch frei und die Anfrage seit dem Angebot
  unverändert, wird die Buchung sofort bestätigt. Sonst landet sie unter
  „Angenommen“ zum Prüfen. Danach Zugangscodes eintragen und die
  Buchungsbestätigung senden.
- **Abgelehnt**: Die Anfrage wird geschlossen.
- In beiden Fällen geht eine kurze E-Mail an die Adresse aus den Rechnungsdaten.

Ein offenes Angebot blockiert das Quartier nicht (wer zuerst annimmt, bekommt
es); die Auswahl zeigt „angeboten an …“. Erneut senden fragt vorher nach und
macht die Buttons der alten E-Mail ungültig. Vorlage (Betreff, Text,
Gültigkeit in Tagen, Standard 7) unter Einstellungen → Angebote.

### Mehrere Quartiere in einer Anfrage

Fragt ein Gast mehrere Quartiere an (Website-Feld `rooms`, z. B. eine Firma mit 4
Monteuren), wird die Anfrage beim Eingang automatisch aufgeteilt: pro Quartier eine
eigene Anfrage (gleicher Gast, gleicher Zeitraum, Personen verteilt, mindestens 1 je
Quartier), alle in einer Gruppe. Ältere Anfragen: **In 4 Quartiere aufteilen**.
**+ Weiteres Quartier** geht auch bei telefonischen Anfragen. Auf der Buchungsseite
bei „Aufenthalt & Quartiere“ jedem Teil ein Quartier und
die Personen geben.

- Ein Angebot für alle: jedes Quartier mit Preis, dazu Gesamtpreis und Kaution.
  Gesendet wird von der ersten Anfrage der Gruppe (Hauptanfrage).
- Ein Klick auf „Annehmen“ bestätigt alle Quartiere zusammen. Geht das bei einem
  nicht (belegt oder geändert), warten alle unter „Angenommen“; dann „Alle bestätigen“.
- Kalender, Reinigung, Zugangscodes und Buchungsbestätigung bleiben pro Quartier.
- Eine Rechnung für alle Quartiere der Gruppe (abgelegt bei der Hauptanfrage).

## E-Mails an Gäste

- Signatur: Einstellungen → Standardwerte → „E-Mail-Signatur“. Steht unter Angebot,
  Buchungsbestätigung, Rechnung, Bewertungsanfrage und Werbemails.
- Antworten: Alle Gäste-Mails haben als Antwortadresse (Reply-To) die E-Mail aus
  Einstellungen → Rechnungsdaten. Klickt ein Gast auf „Antworten“, landet die Mail dort.
- Kopien: Angebot, Buchungsbestätigung und Rechnung gehen immer in Kopie (BCC) an
  info@ und service@quartier-nagold.de, egal wer angemeldet ist. Dorthin gehen auch die
  Nachrichten, wenn ein Gast ein Angebot annimmt oder ablehnt. Ändern: TEAM_EMAILS in
  src/lib/invoices.ts.
- Angebote mit mehreren Quartieren listen die Zusatzleistungen unter dem jeweiligen Quartier.
- Zugangssystem: Einstellungen → Standardwerte → „Link zum Zugangssystem (SUITEe)“. Dann
  steht neben „Zugangscodes“ ein Button „SUITEe öffnen“.

## Buchung ändern

Es gibt keine eigene Bearbeiten-Seite und keine Speichern-Buttons. Auf der
Buchungsseite sind alle Karten offen; jede Änderung wird nach einer kurzen Pause
automatisch gespeichert (oben rechts in der Karte steht „Speichern …“ bzw.
„Gespeichert“). Ist eine Angabe ungültig, z. B. eine unvollständige E-Mail, zeigt die
Karte den Fehler und speichert erst, wenn er behoben ist.

| Karte | Inhalt | Bei mehreren Quartieren |
|---|---|---|
| Aufenthalt & Quartiere | An-/Abreise, Personen, Quartier, mit Live-Preis und Belegung | Zeitraum für alle, Quartier und Personen je Teil |
| Gast | Name, Firma, Kontakt, USt-IdNr., Rechnungsadresse, Notizen | Für alle Teile (Notizen nur für diesen) |
| Zusatzleistungen | Endreinigung, Bettwäsche usw. aus „Preise & Extras“ oder eigene | Pro Teil |
| Preis & Zahlung | Manueller Preis, Zahlstatus, Bezahlt, Kaution | Pro Teil |
| Zugangscodes | Codes für die Buchungsbestätigung | Pro Teil |

Bis eine Änderung gespeichert ist, sind Angebot, Bestätigung und Status gesperrt,
damit nichts mit ungespeicherten Daten rausgeht. Links mit `#aufenthalt`, `#gast`,
`#extras`, `#preis` oder `#zugangscodes` springen zur Karte.

Offene und abgelehnte Anfragen haben die Adresse `/anfragen/…` (Menü „Anfragen“).
Sobald eine Anfrage reserviert oder bestätigt ist, liegt sie unter `/buchungen/…`.
Falsche oder alte Links leiten automatisch weiter. Alte Links auf
`/buchungen/…/bearbeiten` landen auf der Buchungsseite. Der Status wechselt über die
Karte „Status“; neue Anfragen erfasst man weiter über **Anfrage erfassen**.

## Löschen

Nur Administratoren. Anfragen und Buchungen einzeln (Buchungsseite) oder
mehrere auf einmal (Häkchen in der Buchungsliste bzw. Anfragen → Liste).
Außerdem einzelne Kontakte der Gästeliste, alte Werbemails und Testrechnungen.
Echte Rechnungen werden storniert, nicht gelöscht (GoBD).

## Buchungsbestätigung

Bei bestätigten Buchungen gibt es auf der Buchungsseite die Karte
„Buchungsbestätigung“. Sie lässt sich erst senden, wenn in der Buchung die
Zugangscodes eingetragen sind; die Codes werden beim Senden immer frisch aus
der Buchung eingesetzt (Zeile `[Zugangscodes]` im Text). Die Gästemappe (PDF,
max. 10 MB) wird unter Einstellungen hochgeladen, in `$DATA_DIR/gaestemappe.pdf`
gespeichert und hängt an jeder Bestätigung.
Die Website macht diesen Aufruf bei jeder Anfrage, sobald dort
`BOOKING_INTAKE_URL` und `BOOKING_INTAKE_KEY` gesetzt sind (übernimmt das Setup-Skript).

## Automatische E-Mails

Ein Hintergrundjob (`src/instrumentation.ts` → `src/lib/scheduler.ts`) prüft stündlich:

- **Reinigungsauftrag**: am Abreisetag (ab der eingestellten Uhrzeit) eine E-Mail pro
  Quartier an Hausmeister/Reinigung, mit Button „Erledigt melden“ (öffentliche Seite
  `/erledigt`, signierter Link, keine Anmeldung). Einstellungen → Hausmeister & Reinigung.
- **Bewertungsanfrage**: am Tag nach der Abreise ab 10 Uhr, einmal pro Buchung, mit
  Abmeldelink. Nur Abreisen der letzten 7 Tage. Einstellungen → Bewertungsanfrage.

Beide sind aus, bis sie in den Einstellungen eingeschaltet werden.

## Werbemails

- Gästeliste als CSV importieren (Werbemails → Gästeliste importieren). Spalten werden an
  der Überschrift erkannt (Anrede, Vorname, Name, E-Mail, Mobil, Firma, Anschrift oder
  Straße/PLZ/Ort); UTF-8 oder Windows-1252, Trennzeichen `;` `,` oder Tab.
- Platzhalter `{anrede}` → „Sehr geehrte Frau Muster“ (ohne Anrede: „Guten Tag Max Muster“).
- Aufbau: Logo oben links, Betreff als Überschrift, Text, Button (Text und Link frei wählbar).

## Betrieb auf dem Server

Läuft auf demselben VPS wie die Website, als eigener Dienst
`quartier-nagold-buchungen` auf Port 3100, erreichbar unter
https://buchungen.quartier-nagold.de (Caddy).

| Pfad | Inhalt |
| --- | --- |
| `/var/www/quartier-nagold-buchungen/current` | aktuelle Version (Symlink auf `releases/…`) |
| `/var/www/quartier-nagold-buchungen/shared/.env.local` | Schlüssel, SMTP-Zugang |
| `/var/www/quartier-nagold-buchungen/shared/data/buchungen.db` | Datenbank – **regelmäßig sichern** |

- **Einrichtung (einmalig, als root):**
  `curl -fsSL https://raw.githubusercontent.com/iamSamee/buchungen.quartier-nagold.de/main/deploy/server-setup.sh | sudo bash`
- **Deploy:** jeder Push auf `main` (GitHub Actions, Secrets `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `VPS_HOST`).
  Manuell: `sudo -u deploy /var/www/quartier-nagold-buchungen/deploy.sh`
- **Logs:** `journalctl -u quartier-nagold-buchungen -f`
- Das Repository muss öffentlich bleiben (der Server klont per HTTPS ohne Zugangsdaten) – oder vorher einen Deploy-Key einrichten.
