# Plume

Notes rapides, locales d'abord. Markdown en direct, tâches et rappels, journal, pièces jointes.

## Obtenir l'APK (sans rien installer sur votre PC)
1. Créez un dépôt GitHub (privé ou public) et poussez ce dossier :
       git init && git add . && git commit -m "Plume" && git branch -M main
       git remote add origin https://github.com/<vous>/plume.git && git push -u origin main
2. Onglet **Actions** → « Construire l'APK Android » → **Run workflow**.
3. Après ~6 min, ouvrez l'exécution → **Artifacts** → `plume-apk` → décompressez → `app-debug.apk`.
4. Sur le téléphone : ouvrez le .apk, autorisez « installer des applications inconnues » pour le navigateur/gestionnaire de fichiers, installez.

## Version web (PWA)
Activez Settings → Pages → Source : GitHub Actions. Le workflow « Publier la version web » met Plume en ligne ;
sur le téléphone : menu du navigateur → « Installer l'application ».

## Développement
    npm install
    npm run dev       # compile en continu
    npm run serve     # serveur local
    node build.mjs --single   # dist/plume-web.html, un seul fichier

## Raccourcis
Alt+N nouvelle note · Alt+J aujourd'hui · Alt+T tâches · Ctrl/Cmd+K palette.
Dates dans une tâche : `@demain 14h`, `@lun`, `@+3j`, `@12/10`.

## Android natif
Widget d'accueil, tuile « Nouvelle note » dans les réglages rapides, raccourcis d'icône (appui long),
partage de texte vers Plume. Liens : `plume://new`, `plume://today`, `plume://tasks`.

## Agenda et calendrier du téléphone (APK)
- La note du jour affiche un bloc **Agenda** : rendez-vous du jour, tâches en retard ou du jour (des autres notes), aperçu des 7 prochains jours. Il se replie d'un appui.
- Premier affichage : Plume demande l'accès au calendrier. Sans accès, seules les tâches sont affichées. Plume ne modifie jamais un événement existant.
- Une tâche avec date **et heure** (`- [ ] RDV dentiste demain 14h`) est reconnue à la fin de la ligne : Plume propose « Ajouter au calendrier ». L'événement dure 1 h ; la ligne reçoit un 📅 pour ne pas être proposée deux fois.
- Dates en clair reconnues sur une ligne de tâche, à condition d'avoir une heure : `demain 14h`, `mardi 9h30`, `le 20/12 à 14:00`, `15/10 18:00`.
- Sur le web, il n'y a pas de calendrier local : le bloc montre les tâches et indique que les rendez-vous sont disponibles dans l'application Android.
- Permissions ajoutées par `scripts/prepare-android.mjs` : `READ_CALENDAR`, `WRITE_CALENDAR`. Plugin : `@ebarooni/capacitor-calendar`.

## Synchronisation (Supabase)
1. Exécuter `supabase/schema.sql` dans le SQL Editor (réexécutable sans risque).
2. Authentication → Emails : le modèle « Magic Link » doit contenir `{{ .Token }}`.
3. Réglages de Plume → Synchronisation → recevoir le code par e-mail.
Les clés publiques du projet sont dans `src/config.js`.


## Phase 1 : rappels d'assistant (v0.3.0)

- **Tâches récurrentes** : écrire `chaque vendredi 16h`, `tous les jours 7h`, `chaque mois le 5`, `en semaine 9h`… sur une ligne de tâche. Elle devient `@date heure ↻semaine`. Cocher la tâche ne la ferme pas : elle passe à la prochaine échéance.
- **Point du matin** : une notification à l'heure choisie (Réglages > Rappels, 07:30 par défaut) avec les rendez-vous du téléphone et les tâches du jour. Rien n'est envoyé si la journée est vide. Un appui ouvre le journal du jour. Planifiée pour 7 jours, remise à jour à chaque ouverture de l'application.
- **Boutons dans les rappels** : *Fait*, *Dans 1 h*, *Demain*. Android ouvre brièvement l'application pour appliquer l'action, puis la referme.

## Widget Agenda et dictée vocale (v0.4.0, APK)

- **Widget « Plume Agenda »** (ajout depuis la liste des widgets de l'écran d'accueil) : date du jour, rendez-vous du téléphone et tâches du jour (en retard en rouge), boutons *Dicter* et *+ Note*. L'application dépose un instantané de 7 jours à chaque modification et quand vous la quittez ; le widget se redessine aussi toutes les 30 minutes. Les rendez-vous ajoutés directement dans votre calendrier apparaissent après la prochaine ouverture de Plume.
- **Dictée** : bouton « Dicter du texte » dans la barre d'outils d'une note (le texte est inséré au curseur), micro dans la saisie rapide de Tâches, lien `plume://dictate` (nouvelle note) et `plume://dictate?mode=task` (tâche dans le journal du jour, dates et heures comprises : « appeler Marc demain à 14h »). Raccourci d'icône « Dicter » (appui long). Ponctuation à voix haute : *virgule*, *point final*, *point d'interrogation*, *à la ligne*…
- Code natif : `native/java/PlumeNativePlugin.java` (dictée via SpeechRecognizer d'Android, instantané du widget) et `AgendaWidget.java`, installés par `scripts/prepare-android.mjs`.

## Phase 2 : relier ses notes (v0.5.0)

- **Liens `[[Titre]]`** : taper `[[` propose les notes existantes (ou « nouvelle note »). Un lien existant s'ouvre d'un appui ; un lien vers une note qui n'existe pas (pointillés) la crée. La comparaison ignore casse et accents. Sous chaque note, « Mentionnée dans N notes » liste les notes qui la citent. Attention : si vous renommez une note, les liens écrits avec l'ancien titre ne la retrouvent plus (ils redeviennent « à créer »).
- **Boîte de réception** : tout ce qui est partagé vers Plume (lien, texte) y arrive. Pour un lien seul, le titre de la page est récupéré (APK). **Trier** : garder en note, dans un dossier, en faire une tâche, corbeille, ou plus tard. Ces éléments n'apparaissent pas dans « Notes » tant qu'ils ne sont pas triés. Lien : `plume://inbox`.
- **Personnes** : une note de type personne par contact (`☎` et `✉` pour les coordonnées). Boutons Appeler / Message / Écrire, tâches ouvertes qui citent la personne (`[[Marc Dupont]]`), et mentions. Dans l'APK, « Importer… » lit les contacts du téléphone (autorisation demandée une fois).
- **Revue de la semaine** : en retard (Fait / Demain / Lundi / Sans date), 7 prochains jours (avec le calendrier), tâches sans date, boîte de réception. Rappel le dimanche soir (18:00, réglable). Lien : `plume://review`.
- Aucun changement à la base Supabase : boîte de réception et personnes utilisent le champ `kind` existant.

## Phase 3 — habitudes, modèles, temps passé, collections, écriture

- **Habitudes** (menu « Habitudes ») : saisir « Sport 3/semaine » ou « Méditer » (chaque jour). Une note par habitude, lignes `⟳ 3/semaine`, `⏰ HH:MM` (rappel avec bouton *Fait*), `✓ AAAA-MM-JJ` (jours validés). Semaine en 7 boutons, série (jours ou semaines).
- **Modèles** : Intervention client, Compte rendu, Poème, Fiche de lecture, Fiche de film, Idée de projet ; « Enregistrer comme modèle » depuis le menu ⋯ d'une note. Marqueurs : `{{date}} {{iso}} {{heure}} {{curseur}}`.
- **Temps passé** : écrire `temps: 1h30`, `temps: 45min` ou `temps: 1,5h` (ou avec ⏱, ou `durée:`, `tps:`) dans une note ; le client est le `[[lien]]` de la même ligne, sinon le premier lien de la note. Résumé copiable pour un ticket.
- **Collections** : propriétés `clé:: valeur` (ex. `statut:: lu`, `note:: 5`) ; pastilles dans la liste, filtre par statut dans les vues d'étiquette.
- **Mode écriture** (menu ⋯) : plein écran, compteur de syllabes ≈ (automatique avec #poème), versions. Les versions restent sur l'appareil (non synchronisées). Le décompte de syllabes est approximatif (pas de diérèse).

## Phase 3 bis — le quotidien (v0.7.0)

Le menu est regroupé : **Suivi** (Habitudes, Santé, Minuteur, Temps passé), **Quotidien** (Courses, Budget, Météo et trains), **Personnes et modèles**, **Dossiers**, **Étiquettes**. L'état ouvert/fermé est mémorisé ; le groupe de la page affichée reste ouvert.

- **Courses** : listes de cases à cocher (kind `shopping`), plusieurs listes possibles, « Vider » retire les articles cochés. Ne comptent pas dans « Tâches ».
- **Budget** : une note par mois (`Budget 2026-11`), lignes `AAAA-MM-JJ | -12.50 | Catégorie | libellé`. Totaux, catégories, plafond (`plafond:: 2500`), export CSV copié. Aucune connexion bancaire.
- **Santé** : une note `Santé` ; lignes `AAAA-MM-JJ poids 78,5` et `AAAA-MM-JJ séance Push 60min`, `objectif:: 85`. Courbe de poids, séances de la semaine.
- **Minuteur** : chrono libre, 25 ou 50 min. À l'arrêt, ajoute `temps: 25min [[Client]]` au journal du jour (compté dans « Temps passé »). Notification de fin (APK) ; l'état survit à la fermeture de l'appli.
- **Météo et trains** : Open-Meteo (météo, ville modifiable) et transport.opendata.ch (prochains départs, retards, voies). Trajets par défaut Sion ↔ Martigny, modifiables. Nécessite une connexion ; les dernières données restent affichées hors ligne.

## v0.7.1 — dictée de tâches

Une tâche dictée ou saisie rapidement comprend maintenant le jour en début ou en fin de phrase, avec ou sans heure : « demain migration Windows 11 », « appeler Marc lundi à 9 h », « dans 3 jours rendre le rapport », « le 15 novembre renouveler le certificat », « ce soir sortir les poubelles », « rappeler Paul à 16 h ». Le jour devient l'échéance (`@AAAA-MM-JJ`), donc la tâche apparaît dans Tâches, dans le widget et dans les rappels. Une tâche sans date écrite dans le journal du jour s'affiche aujourd'hui dans le widget.

## v0.8.0 — Briefing du matin

Nouvel écran **Briefing** (premier du menu, lien `plume://briefing`, et c'est lui qu'ouvre la notification du matin) :
- résumé en une phrase, alertes (retard de train ≥ 5 min sur le **premier** trajet, pluie probable), rendez-vous, tâches du jour (en retard, prévues, sans date écrites dans le journal d'aujourd'hui) cochables, habitudes à faire, météo, prochains trains, actualités ;
- **Actualités** : flux RSS/Atom au choix (bouton « Sources »). Départ : Le Temps, RTS Info, Le Monde, Korben, BleepingComputer — adresses non vérifiées depuis le serveur de développement : le gestionnaire montre l'état de chaque source, remplacez ou retirez celles qui ne répondent pas ;
- **Résumé rédigé par l'IA** (facultatif) : bouton « Résumer avec l'IA ». Rien ne part sans ce geste. Par défaut seuls les titres d'actualités sont envoyés ; la case « avec mes tâches et rendez-vous du jour » ajoute leurs intitulés. Le résumé est gardé pour la journée.
- Côté serveur : fonction Supabase `supabase/functions/plume-assistant` (la clé Anthropic y reste). Installation pas à pas : `guide-assistant.html`. Elle refuse tout compte absent de `ALLOWED_EMAILS`.
- Limite connue : le contenu du briefing est chargé à l'ouverture de l'écran (la notification de 7 h 30 le rappelle, elle ne le contient pas) ; les trains appli fermée : voir v0.9.0.


## v0.9.0 — Alertes de train en arrière-plan + durcissement

- **Alertes de retard** : sur l'écran « Météo et trains », bouton « Prévenir en cas de retard » sur un trajet → heure de départ habituelle (ex. 07:40). En semaine, dans la fenêtre de ±45 min autour de cette heure, une tâche Android (WorkManager, toutes les ~15 min, appli fermée) interroge transport.opendata.ch et envoie une notification si un des 3 prochains départs a ≥ 5 min de retard (nouvelle notification seulement si le retard change de ≥ 2 min). Bouton « Tester » : notification immédiate avec le prochain départ.
- Limite : Android peut décaler les tâches d'arrière-plan (économie d'énergie) : précision de l'ordre de quelques minutes à ~15 min. Sur Samsung : Paramètres → Batterie → Plume → « Non restreint » pour de meilleurs résultats.
- Code : `native/java/TrainWatch.java`, méthodes `setTrainWatch` / `checkTrainsNow` du plugin, `src/trainwatch.js`. `prepare-android.mjs` ajoute `androidx.work:work-runtime`.
- **Sécurité** : sauvegarde automatique Android désactivée (`allowBackup=false`), taille des requêtes de la fonction serveur limitée (60 ko).

## v0.9.1

- Correctif : l'icône du bloc « Résumé » s'affichait comme du code SVG.
- Correctif : le résumé IA pouvait être coupé en pleine phrase (limite de réponse trop basse) → limite relevée à 2000 et dernière ligne incomplète retirée. **Il faut redéployer la fonction** `plume-assistant` (copier le code du guide, Deploy).

## v1.0.0 — Étape 1 de la refonte : accueil « Aujourd'hui » et nouveau nom

- **Nom** : défini dans `brand.json` (« Aube »). Un seul endroit à changer : le build l'applique à l'écran, au manifeste web, à `capacitor.config.json` et aux libellés des widgets. L'identifiant technique de l'appli ne change pas : l'APK s'installe par-dessus l'ancienne et garde toutes les données. Si l'icône ou le nom du lanceur ne change pas tout de suite, redémarrer le lanceur.
- **Accueil** : l'appli s'ouvre sur « Aujourd'hui » (le briefing). L'ancienne option « Ouvrir sur une nouvelle note » est désactivée une fois (réactivable dans les réglages). La note du jour s'appelle maintenant « Journal du jour ».
- **Trois espaces** (barre du bas sur téléphone) : Aujourd'hui, Notes, Suivis. Le menu latéral regroupe tous les suivis dans un seul groupe.
- **Suivis** : nouvelle vue d'ensemble (habitudes, santé et sport, budget, temps passé, minuteur, courses, météo et trains). Chaque carte ouvre son écran.
- La notification du matin, le widget et le bouton Retour d'Android reviennent à « Aujourd'hui ».

## v1.1.0 — Étape 2 : l'agent en conversation

- Nouvel espace **Agent** (4e onglet, menu latéral, palette, bouton « Demander à l'agent » du briefing). Dictée par le micro.
- **Il propose, tu valides** : l'agent ne modifie rien. Ses propositions (tâche, note, rendez-vous du calendrier) s'affichent en cartes ; rien n'est fait avant « Ajouter ». Les propositions invalides (date impossible, outil inconnu) sont écartées avant affichage.
- **Il ne voit que ce que tu coches** : Ma journée (tâches, rendez-vous, habitudes du jour), Ma semaine (7 jours), Actualités du briefing. Rien d'autre n'est envoyé ; les notes entières ne le sont jamais (la recherche dans les notes arrive à l'étape 3).
- **Coût maîtrisé** : limite de demandes par jour (30 par défaut, réglable dans Réglages → Agent), historique limité aux 12 derniers messages, réponses plafonnées, compteur d'usage du mois. La vraie limite de dépense reste celle de la console Anthropic.
- **Fonction serveur à redéployer** : `supabase/functions/plume-assistant/index.ts` gère maintenant `briefing` et `chat` (outils `create_task`, `create_note`, `create_event`). Même nom, même secrets ; il suffit de remplacer le code (voir `guide-assistant.html`).

## v1.2.0 — Étape 3 : poser des questions à ses notes

- Nouvelle case **Mes notes** dans l'écran Agent (et l'action « Interroger mes notes » de la palette).
- **Recherche sur l'appareil** (`src/notesearch.js`) : les notes sont découpées en extraits (~700 caractères) et classées (BM25 léger, accents et pluriels ignorés, titre favorisé). Seuls les 6 meilleurs extraits, 2 par note au maximum et 4 500 caractères au total, partent au serveur avec la question. Jamais une note entière, jamais le reste.
- Exclus : corbeille, modèles, courses, budget, santé.
- **Citations** : l'agent cite ses sources `[N1]`, rendues en pastilles numérotées qui ouvrent la note. Les références inventées sont retirées de l'affichage. Sous la réponse, « Notes lues » liste tout ce qui a été envoyé.
- Si aucune note ne correspond, l'agent le dit au lieu d'improviser.
- La fonction serveur change (consigne de citation, contexte jusqu'à 9 000 caractères) : redéployer `plume-assistant`.
- Limite connue : recherche par mots (pas par sens). « voiture » ne trouve pas « auto ». Une recherche par sens (embeddings) pourra venir plus tard si le besoin se confirme.

## v1.3.0 — Étape 4 : fiches synthétiques et cartes mentales

- **Depuis une note** (menu ⋯) : « Fiche synthétique (agent) » et « Carte mentale (agent) ». La note désignée (4 000 caractères au plus) est envoyée en entier à l'agent, avec rien d'autre, et il s'en tient à elle. On peut aussi demander une fiche ou une carte sur un sujet libre dans l'écran Agent.
- **Fiche** : résumé, points clés, « À retenir » (chiffres, dates), suites possibles. « Enregistrer en note » crée une note avec l'étiquette `#fiche` ; si elle vient de notes, les sources sont ajoutées en liens `[[…]]`.
- **Carte mentale** : une carte est une note (titre, `#carte`, liste à puces imbriquée). La liste est la source de vérité : modifier le texte modifie la carte, et corriger la carte réécrit le texte. Visionneuse SVG : touche un élément pour le renommer, lui ajouter un sous-élément, le supprimer, le replier ; boutons − / + pour le zoom ; ajustée à la largeur de l'écran à l'ouverture.
- **Voir en carte mentale** (menu ⋯ de n'importe quelle note) : les titres `##` deviennent des branches et les puces des sous-éléments. Les notes qui contiennent d'autres textes s'ouvrent en lecture seule (rien n'est réécrit).
- Fonction serveur : nouveaux outils `make_sheet` et `make_mindmap`, réponses jusqu'à 3 000 unités ; redéployer `plume-assistant`.

## v1.4.0 — Tendances et bilan de la semaine

- Nouvel écran **Tendances** (carte en tête de Suivis, menu latéral, palette) : habitudes (taux d'objectif, série en cours), temps passé, courbe de poids, séances de sport et budget des 6 derniers mois, sur 7, 30 ou 90 jours.
- **Bilan de la semaine** : l'agent rédige 3 à 5 phrases à partir de chiffres seulement (jamais le texte des notes). Le bilan est gardé pour la semaine (pas de nouvel appel en revenant), refaisable, et enregistrable en note `#bilan`. Il compte dans la limite quotidienne de l'agent.
- Aucun changement de la fonction Supabase : pas besoin de la redéployer.
