# Mein Jahr

Jahresplaner als Web-App für iPhone, iPad und Computer: Heute, Woche mit Kalender, Ziele, Übersicht, Journal. Läuft offline, ohne Server und ohne Build-Schritt.

Im Code stehen keine persönlichen Inhalte. Einträge liegen im Browser des Geräts und, wenn verbunden, in einer Datei in einem **privaten** GitHub-Repository.

## Online stellen (GitHub Pages)

1. In diesem Repository: Settings → Pages → „Deploy from a branch“ → Branch `main`, Ordner `/ (root)` → Save.
2. Nach ein paar Minuten die dort angezeigte Adresse in Safari öffnen → Teilen → „Zum Home-Bildschirm“.

## Geräte verbinden

In der App: Einstellungen → „Erstes Gerät einrichten“, danach „Weiteres Gerät hinzufügen“. Die Schritte stehen dort. Abgeglichen wird beim Öffnen, kurz nach jeder Änderung und alle 10 Sekunden, solange die App offen ist. Ändern zwei Geräte denselben Eintrag, gilt die spätere Änderung.

## Claude trägt ein (Briefkasten)

`post.json` enthält nur verschlüsselte Einträge, `post-code.txt` den öffentlichen Code der App (kann nur verschlüsseln). Nie Klartext in dieses Repository legen.

    node tests/einwerfen.mjs /pfad/ausserhalb/eintraege.json   # {"records":[…],"patches":[{"id","u","set":{…}}]}

Danach `post.json` committen und pushen. Die App sieht beim Öffnen und alle 30 Sekunden nach.

## Widget

`widget/mein-jahr-widget.js` läuft in der App Scriptable. Einrichtung: Einstellungen → „Widget für den Home-Bildschirm“.

## Ändern

    node tests/version.mjs        # nach jeder Änderung, sonst sehen Geräte die alte Version
    node --test tests/            # braucht Playwright mit Chromium

`js/dates.js` Datum · `js/store.js` Speicher und Backup · `js/logic.js` Rechenregeln · `js/sync.js` Abgleich · `js/app.js` Oberfläche
