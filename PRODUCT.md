# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Menschen, die abnehmen wollen und FitPath selbst hosten. Der Betreiber des Projekts und fremde Selbsthoster zählen gleich viel: Ersteinrichtung, unbekannte Geräte und Nutzer ohne Vorwissen über FitPath sind bei jeder Entscheidung mitzudenken.

- **Situation:** Mehrmals am Tag kurz am Handy, rund ums Essen, beim Einkaufen und beim Wiegen. Am PC als zweites Gerät.
- **Aufgabe:** Eintragen, was gegessen wurde, und sofort sehen, was heute noch übrig ist.
- **Eine Instanz pro Person.** Keine Konten, keine Rollen. Wer zu zweit nutzen will, startet zwei Container.

## Product Purpose

FitPath ist ein persönlicher Begleiter zum Abnehmen als installierbare Web-App. Statt reinem Kalorienzählen gibt es ein eigenes Punktesystem. Schritte, Training, Gewicht und Körperfett kommen automatisch aus Health Connect.

Erfolg heißt: Das Erfassen geht so schnell, dass man es jeden Tag macht, und das Trendgewicht bewegt sich in einem gesunden Tempo zum Ziel.

## Positioning

- Eigene, offen dokumentierte Punkteformel, die Sattmachendes belohnt und frisches Obst und Gemüse freistellt.
- Das Budget lässt sich am echten Bedarf aus Einträgen und Gewicht nachstellen, nicht nur an einer Formel.
- Die Daten liegen auf dem eigenen Server. Auch die Suche nach Markenprodukten läuft dort.

## Operating Context

- **Betrieb:** Docker auf dem eigenen Server, HTTPS über einen Reverse Proxy. Anmeldung ohne Passwort per Einmal-Link, QR-Code oder Zahlencode.
- **Geräte:** Android mit Chrome ist der erprobte Hauptweg. iPhone wird unterstützt (Barcode über ZXing, Apple Health über Life Dashboard), die Kopplung ist mit echtem iPhone noch nicht getestet. PC-Browser für Einrichtung und Auswertung.
- **Tagesablauf:** Mahlzeiten erfassen (Suche, Zuletzt, Favoriten, Barcode, gespeicherte Mahlzeiten, Text oder Foto mit KI), Rest des Tages prüfen, bei Heißhunger den SOS-Knopf nutzen, wiegen.
- **Wochenablauf:** Wochenreserve ab Montag, Wochen-Challenge, Wochenrückblick, auf Wunsch Refeed-Tage.
- **Offline:** App-Hülle und letzter Stand bleiben nutzbar, Einträge warten in einer Warteschlange.

## Capabilities and Constraints

**Fest, nicht ohne Rückfrage ändern**

- **Zwei Stile**, „Lebendig“ (Standard) und „Sachlich“, jeweils hell und dunkel. Neue Oberfläche muss in alle vier Varianten passen (`tests/test_style.py`).
- **Punktesystem:** Punkte sind die Hauptanzeige, umschaltbar auf kcal, mit 0-Punkte-Lebensmitteln.
- **Gesundheitsgrenzen:** Untergrenzen für kcal-Ziel und Tempo sind fest eingebaut. Gesundheitshinweise bleiben immer sichtbar und werden nie eingeklappt.
- **KI nur auf Wunsch:** Ohne Schlüssel ist sie ausgeblendet, die Schätzung vom Essensfoto ist ab Werk aus. Erfasst wird nie ohne Bestätigung. An die KI geht nur, was der Nutzer dafür eingibt oder fotografiert.

**Technik**

- FastAPI und SQLite, Oberfläche in einfachem HTML, CSS und JavaScript ohne Build-Schritt oder Framework.
- Strenge Content-Security-Policy: Skripte und Schriften nur vom eigenen Server.
- Uhrzeit, Datum und Zahlen gibt die App unabhängig von der Browsersprache im deutschen Format ein.
- Aktualisiert wird auf dem Server, nicht aus der App heraus. Die App zeigt nur an, dass es eine neue Version gibt.

**Begriffe:** Punkte, Budget, Wochenreserve, Trendgewicht, Echter Bedarf, Refeed-Tag, Diätpause, Urlaub, Passt noch, Nochmal, Wenn-Dann-Plan, Lieber-Tausch, Heißhunger-SOS.

**Bewusst nicht:** mehrere Nutzer je Instanz, Community und Social, große Rezeptdatenbank, Mikronährstoffe.

**Offen:** ob es die Oberfläche auch auf Englisch geben soll. Heute ist sie nur auf Deutsch, die README enthält einen englischen Einrichtungs-Prompt.

## Brand Commitments

- **Name:** FitPath, im Manifest „FitPath – leichter werden“. App-Symbole in `app/static/icons/`.
- **Ansprache:** Deutsch, per Du, kurze Sätze.
- **Textregel:** Je Karte höchstens ein kurzer Hinweis, Ausführliches hinter „Mehr dazu“. Ausnahme sind Gesundheitshinweise.

## Evidence on Hand

- Lebensmittel: Bundeslebensmittelschlüssel 4.0 (Max Rubner-Institut, CC BY 4.0) in `seed/bls40.csv.gz`, Markenprodukte aus Open Food Facts (ODbL). Quellenangabe ist Pflicht.
- Rechenwege mit Begründung in `README.md` (Punktesystem), Verlauf in `CHANGELOG.md`, Pläne in `BACKLOG.md`, Prüfbericht in `SECURITY-AUDIT.md`.
- **Nicht vorhanden und nicht zu erfinden:** Nutzerstimmen, Nutzerzahlen, Abnehm-Erfolge, Studien zu FitPath selbst. Die Spanne der Foto-Schätzung ist eine Faustregel, nicht gemessen.

## Product Principles

1. **Erfassen gewinnt.** Widersprechen sich zwei Ziele auf einem Bildschirm, geht schnelles Eintragen und der Blick auf den Rest des Tages vor Motivation und Auswertung.
2. **Der Nutzer entscheidet.** Vorschläge von KI, Suche und Bedarfsrechnung sind Vorschläge. Übernommen wird auf Knopfdruck.
3. **Gesundheit vor Tempo.** Keine Funktion belohnt oder ermöglicht ein Budget unter der Untergrenze.
4. **Daten bleiben zu Hause.** Was den Server verlässt, ist klein, benannt und vom Nutzer ausgelöst oder ohne Personenbezug.
5. **Auch ohne Vorwissen verständlich.** Fremde Selbsthoster müssen Einrichtung und Begriffe ohne Hilfe des Entwicklers verstehen.

## Accessibility & Inclusion

Ein verbindlicher Standard ist noch nicht festgelegt. Vorhanden und zu erhalten: Schriftgröße folgt der Einstellung des Browsers, reduzierte Bewegung wird beachtet, hell und dunkel nach System.
