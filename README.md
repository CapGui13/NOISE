# NOISE — Chut !
Détecteur de bruit pour les tournois de bridge, pensé pour Safari sur un iPhone ancien (iOS 15).

**Site :** https://capgui13.github.io/NOISE/

## Fonctionnement
- Niveau sonore en dBFS(A) numériques si le moteur A est disponible, sinon dBFS bruts lissés ; après étalonnage valide, dB(A) estimés dans la plage mesurée. Jauge et courbe sur 60 secondes, sans mélange d’unités.
- Niveau faible, pic récent et nombre d'alertes.
- Seuil ajustable, calibrage au bruit acceptable pendant 8 secondes, ou capture du bruit actuel.
- Mode « Salle bruyante » (trois notes sur environ 1,4 s), double bip, bip court ou carillon. Intensité réglable, temporisation et repos entre alertes.
- **Comparaison NIOSH** : lancement d'une mesure NOISE de 20 secondes en moyenne énergétique (dBFS bruts et dBFS(A) si disponibles) et suspension des alertes le temps du relevé. Résultat figé, puis saisie du LAeq NIOSH enregistré sur la même période.
- Jusqu'à 12 paires NOISE / NIOSH mémorisées localement, effaçables séparément et copiables pour les partager dans une conversation. Les cinq observations instantanées précédentes ne sont pas considérées comme des calibrations.
- **V6.1** : affichage acoustique étalonné optionnel, sans aucun dB(A) extrapolé. Les anciens couples bruts et préférences sont conservés sans les utiliser comme preuve de calibration A. L’indice /100 reste interne pour garantir le seuil historique.
- **Moteur A V6** : filtre temporel (trois sections biquad) et intégration énergétique continue dans un AudioWorklet. La branche historique reste disponible pour la surveillance et les alertes.
- **Repli iPhone/Safari** : le nouveau moteur est facultatif et son échec de chargement ou de traitement ne coupe ni le micro ni la surveillance historique.
- **Étalonnage du moteur A** : les nouvelles mesures NIOSH sur 20 s peuvent mémoriser aussi une valeur numérique A en **dBFS(A)**. Après au moins trois nouveaux couples synchronisés couvrant au moins 15 dB dans les deux échelles et une dispersion des corrections de 4 dB au maximum, l’interface affiche des **dB(A) estimés** par correction médiane propre au microphone, dans la plage mesurée uniquement. Les mesures anciennes, même avec dBFS(A), sont conservées mais ne peuvent pas étalonner le moteur V6 car leurs fenêtres A et brute n’étaient pas garanties synchrones. Les réglages effectifs du microphone sont affichés lorsqu’ils sont communiqués par Safari ; un traitement actif (AGC, réduction du bruit, annulation d’écho) exclut l’estimation acoustique. Le profil de calibration reste exclusivement local.
- **Attention** : la pondération A ne transforme pas les dBFS(A) en niveau acoustique. Un iPhone et son navigateur ne constituent pas un sonomètre conforme IEC ; il faut tester le résultat avec du bruit de conversation et différents niveaux sonores.
- Réglages conservés localement. Aucun son n'est enregistré ni envoyé.

## Tester la mesure pondérée A — V6
1. Ouvrir NOISE sur l'iPhone habituel, puis appuyer sur **Démarrer**.
2. Vérifier que la section **Mesure pondérée A · V6** affiche « Filtre A actif ». Si elle affiche « indisponible », les alertes historiques continuent de fonctionner.
3. Avec un deuxième iPhone équipé de NIOSH Sound Level Meter, mesurer trois ambiances sonores différentes avec la même séquence de **20 secondes**.
4. Dans la section NOISE / NIOSH, appuyer sur **Mesurer 20 s**. Une fois la mesure achevée, saisir le LAeq de NIOSH et enregistrer. Chaque couple doit inclure la valeur « Pondération A (20 s) » ; sinon le moteur A n'était pas prêt ou le relevé a été interrompu.
5. Après trois couples synchronisés, couvrant une plage suffisante (par exemple 50–55, 60–65 et 70–75 dB(A)), NOISE propose une estimation des dB(A) dérivée de la médiane des différences NIOSH − dBFS(A), sur le téléphone utilisé. Vérifier la dispersion et comparer aux voix humaines ; cela ne constitue pas une calibration professionnelle.

## Seuil d’alerte en décibels — V6.1
- Le seuil historique est affiché en dBFS bruts via la conversion exacte `0,75 × indice − 75`. Le seuil 55/100 devient −33,75 dBFS sans modifier les décisions de l’alarme historique. Aucun seuil A ne peut être déduit de cette conversion.
- Une fois étalonné, attendre un bruit couvert par les références, puis appuyer sur **Seuil = bruit actuel** : cela choisit un seuil dB(A) estimé, réglable dans la plage validée. Il est lié au profil microphone. Le niveau dBFS(A) court est énergétique ; la décision A compare à la correction numérique du seuil dB(A).
- En cas de perte du moteur, de calibration ou de profil incompatible, le seuil historique brut revient automatiquement ; le seuil A est conservé et peut reprendre lorsque les conditions valides reviennent. Le bouton « Revenir au seuil numérique » désactive volontairement le seuil A. Une ligne de seuil n’est tracée que pour la même unité ou une conversion A exacte.
- Le seuil et la temporisation A utilisent des fenêtres observées (hystérésis 2,25 dB). Toute discontinuité annule le dépassement accumulé. Les réglages de délai, repos, volume et son restent inchangés. Le seuil brut est conservé en format V5 pour permettre un retour arrière.


**Code utilisé comme référence** : les fréquences des pôles de la pondération A suivent le prototype analogique de l'IEC 61672. L'implémentation locale par sections numériques est indépendante, inspirée de la bibliothèque MIT [audiojs/weighting-a](https://github.com/audiojs/weighting/tree/main/packages/weighting-a). Le filtre est testé à 44,1 et 48 kHz, mais NOISE n'est **pas** un sonomètre certifié ni conforme à l'intégralité des exigences IEC.

## Comparer avec NIOSH (20 secondes)
1. Place les deux iPhone côte à côte, micros dégagés. Lance NOISE sur l'ancien iPhone en appuyant sur **Démarrer**.
2. Sur le deuxième iPhone, lance une nouvelle mesure avec NIOSH Sound Level Meter et affiche son **LAeq en dB(A)**. Le calcul NIOSH doit couvrir autant que possible les mêmes 20 secondes.
3. Lance **⏱ Mesurer 20 s** dans NOISE, idéalement en même temps que NIOSH. Les alertes NOISE sont suspendues pendant ces 20 secondes.
4. Une fois le résultat NOISE figé, relève le LAeq de NIOSH et saisis-le dans NOISE. Appuie sur **Enregistrer ce relevé**.
5. Répète à plusieurs niveaux de bruit, puis touche **Copier les relevés** et colle-les dans ChatGPT pour analyser les écarts.

Important : la moyenne énergétique de NOISE porte sur le signal numérique brut et, si disponible, le signal A dans la même fenêtre. Ce n’est pas un niveau acoustique certifié. Le LAeq NIOSH est une valeur acoustique d'un appareil différent. Les deux mesures ne sont pas directement interchangeables. Les données servent à un étalonnage exploratoire ; elles ne transforment pas NOISE en sonomètre professionnel.

## Utilisation sur iPhone
1. Ouvrir le site en **HTTPS** dans Safari.
2. Désactiver le mode silencieux, augmenter le volume et toucher **Tester le son**.
3. Avant de démarrer, toucher **Tester le son (avec micro)** : le micro est ouvert seulement le temps du bip, puis refermé. Sur iPhone, cela permet de tester le volume dans les mêmes conditions audio que la surveillance.
4. Toucher **Démarrer**, puis autoriser le micro.
5. Calibrer pendant un niveau sonore acceptable, puis ajuster le seuil si nécessaire.
6. Laisser l'application au premier plan, l'écran déverrouillé et l'iPhone sur secteur.
7. Optionnel : Safari → Partager → **Sur l'écran d'accueil**.

**Fiabilité v4 :**
- L'AudioContext est réutilisé entre les démarrages pour éviter les fermetures/réouvertures concurrentes sur Safari iOS. Le microphone est bien libéré à chaque arrêt.
- « Arrêter » annule aussi le test sonore, y compris pendant une demande d'autorisation micro. Un délai d'attente de 15 secondes évite de bloquer toute l'interface si Safari ne répond pas.
- L’ancien indice 0–100 est toujours utilisé en interne pour le repli numérique, et NON comme décibel acoustique. L'ancienne échelle plafonnait artificiellement à environ 80 ; le seuil conservé est converti automatiquement lors du premier lancement V4 pour maintenir un déclenchement voisin.
- Une alarme dont la génération échoue n'est plus comptabilisée ; un nouvel essai est autorisé 5 secondes après l'échec.
- Trente-six tests de régression (moteur historique + pondération A) s'exécutent automatiquement via GitHub Actions (`node --test tests/noise.test.cjs tests/a-weighting.test.cjs`).

**Important :** iOS peut interrompre la capture du micro quand l'écran est verrouillé ou quand l'application n'est plus visible. À la reprise, toucher **Démarrer**. Le niveau mesuré n'est pas un sonomètre étalonné.

## Robustesse et confidentialité — V6
- Lorsque le moteur A est disponible, mesure brute et A portent sur exactement les mêmes 20 secondes de samples AudioWorklet. La fenêtre doit aussi correspondre suffisamment à l'horloge réelle (19,5 à 21 secondes). Interruption, changement de canal, résultat tardif, micro suspendu ou fenêtre non vérifiée invalides : aucun relevé n'est enregistré. Le fallback historique sans AudioWorklet reste une approximation par échantillonnage, affichée comme telle.
- Hystérésis historique de 3 points et pause réglable entre alarmes conservées. Les pauses de surveillance et audio suspendu réinitialisent la temporisation : aucun bip ne doit être déclenché pour un dépassement non observé. Les bips et leur réverbération sont exclus de la mesure de référence et du calibrage.
- Le seuil historique et sa valeur par défaut restent disponibles ; le seuil A est choisi explicitement après calibration et ne supprime pas le repli.
- À la demande du microphone, NOISE sollicite la désactivation d'AGC, suppression du bruit et annulation d'écho ; ces contraintes ne garantissent pas l'application sur Safari. La page affiche les réglages effectifs ou « non communiqué ». Les références ne sont jamais envoyées ; le processeur transmet uniquement des niveaux numériques agrégés, sans audio. Le flux synthétique de test ne sollicite jamais le microphone physique.
- Safari sur iPhone ancien reste à vérifier physiquement : autorisation micro, état du filtre, volume réel du bip, mesure NIOSH et comportement écran verrouillé. L'exécution du worklet et la précision numérique en navigateur de test ne constituent pas une validation acoustique.

## Publication
GitHub → Settings → Pages → Build and deployment : **Deploy from a branch** → **main** / **(root)**.
