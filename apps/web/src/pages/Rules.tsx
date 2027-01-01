import { useSession } from '../lib/session';

const RULES = {
  en: [
    ['🃏 The cards', '2 decks of 54 cards (each with its own back colour) = 108 cards and 4 jokers. Everyone gets 14 cards. 2, 3 or 4 players, or 2 vs 2 in teams (partners sit opposite).'],
    ['🔄 Your turn', 'Draw one card (stock or top of the discard pile), play if you can, then discard one card.'],
    ['🚫 Deuxième (room option)', 'With 2 decks every card exists twice. If someone throws a card while still holding its twin, the next player can’t pick it up.'],
    ['🧩 Combinations', 'Set: 3 or 4 cards of the same rank, all different suits (7♠ 7♥ 7♦). Run (suite): 3+ cards in a row of the same suit (5♥ 6♥ 7♥). Ace goes low (A-2-3) or high (Q-K-A), never K-A-2. A joker replaces any card.'],
    ['⬇️ Opening (nzoul)', 'Your first lay-down must reach 71 (or 51) points in one go. Once someone has opened, the next player must open with more than them (opened with 80: you need 81). Figures = 10, ace = 11 (1 in A-2-3), joker = the card it replaces. The room may require a run, or a run without joker.'],
    ['➕ After opening', 'Add cards to any meld on the table, and swap a joker in a run with the real card it stands for. In a set, the joker stays when the third real card is added: only the 4th one closes the set and takes the joker.'],
    ['🏁 Going out', 'Get rid of all your cards and discard the last one. The others count what is left: figures 10, ace 11, joker 25. Never opened = 100 points! Going out in one single turn = RAMI, penalties doubled. If your last card is a joker, tfadhel: give it to the opponent you choose, and only they get +50.'],
    ['🏆 Winning', 'Lowest total wins, when someone reaches the limit (501, 1001…) or after the chosen number of rounds.'],
  ],
  fr: [
    ['🃏 Les cartes', '2 jeux de 54 cartes (chacun son dos) = 108 cartes et 4 jokers. 14 cartes chacun. 2, 3 ou 4 joueurs, ou 2 contre 2 (partenaires en face).'],
    ['🔄 Ton tour', 'Pioche une carte (talon ou défausse), pose si tu peux, puis jette une carte.'],
    ['🚫 Deuxième (option de la salle)', 'Avec 2 jeux chaque carte existe en double. Si quelqu’un jette une carte en gardant sa jumelle, le joueur suivant ne peut pas la prendre.'],
    ['🧩 Combinaisons', 'Brelan/carré : même valeur, couleurs différentes (7♠ 7♥ 7♦). Suite : 3+ cartes qui se suivent de même couleur (5♥ 6♥ 7♥). L’as est bas (A-2-3) ou haut (D-R-A), jamais R-A-2. Le joker remplace n’importe quelle carte.'],
    ['⬇️ Descendre', 'Ta première pose doit faire 71 (ou 51) points d’un coup. Dès que quelqu’un est descendu, le suivant doit faire plus que lui (descendu à 80 : il te faut 81). Figures = 10, as = 11 (1 dans A-2-3), joker = la carte remplacée. La salle peut exiger une suite, ou une suite sans joker.'],
    ['➕ Après', 'Complète n’importe quelle combinaison sur la table, et échange un joker d’une suite contre la vraie carte. Dans un brelan, le joker reste quand on ajoute la 3e vraie carte : seule la 4e ferme la combinaison et prend le joker.'],
    ['🏁 Finir', 'Pose tout et jette ta dernière carte. Les autres comptent leur main : figures 10, as 11, joker 25. Jamais descendu = 100 ! Finir en un seul tour = RAMI, pénalités doublées. Si ta dernière carte est un joker, tfadhel : donne-le à l’adversaire de ton choix, lui seul prend +50.'],
    ['🏆 Gagner', 'Le plus petit total gagne, quand quelqu’un atteint la limite (501, 1001…) ou après le nombre de manches choisi.'],
  ],
  tn: [
    ['🃏 El war9', 'Zouz kodsat mte3 54 (kol wa7da b lounha) = 108 war9a w 4 jokers. Kol wa7ed yched 14. 2, 3 wala 4 la3ba, wala 2 dhed 2 (s7abek 9odamek).'],
    ['🔄 Dourek', 'Jbed war9a (mel kodsa wala mel mermia), enzel ken tnajjem, w ba3d armi war9a.'],
    ['🚫 El deuxième (option mta3 el room)', 'B zouz kodsat kol war9a mawjouda zouz marrat. Ken wa7ed yarmi war9a w okhtha mazelet 3andou, elli ba3dou ma ynajjemch ychedha.'],
    ['🧩 Les combinaisons', 'Kif kif: 3 wala 4 men nafs el war9a b alwen mokhtalfa (7♠ 7♥ 7♦). Suite: 3 wala akther ytab3ou men nafs el loun (5♥ 6♥ 7♥). El as ya l loul (A-2-3) ya fel ekher (Q-K-A). El joker ya3mel ay war9a.'],
    ['⬇️ Enzel', 'Awel marra tenzel lazem tjib 71 (wala 51) point marra wa7da. Ki wa7ed yenzel, elli ba3dou lazem yenzel b akther mennou (nzel b 80: lazmek 81). Les figures 10, el as 11 (1 fi A-2-3), el joker 9ad el war9a elli ya3melha.'],
    ['➕ Ba3d ma tenzel', 'Tnajjem tzid 3la ay combinaison 3al tawla, w tbaddel joker mta3 suite bel war9a el s7i7a. Fel kif kif, el joker yo93ed ki tzid el war9a el thaltha: ken el rab3a tsakker el bakou w tekhou el joker.'],
    ['🏁 Tekmel', 'Kammel el war9 elkol w armi ekher wa7da. Lokhrin y7esbou elli b9a: figures 10, as 11, joker 25. Elli ma nzelch = 100! Tekmel f dour wa7ed = RAMI, yetdhaa3fou. Ken ekher war9a joker, tfadhel: a3tih lel wa7ed elli tekhtarou, howa barka yekhou +50.'],
    ['🏆 Torba7', 'Elli 3andou a9al points yorba7, ki wa7ed youssel lel limite (501, 1001…) wala ba3d 3dad el manches.'],
  ],
};

/** The rules read as the flow of a game, so each step is numbered. */
export function Rules() {
  const { prefs } = useSession();
  return (
    <ol className="rules">
      {RULES[prefs.lang].map(([title, body]) => (
        <li key={title}>
          <h3>{title.replace(/^\S+\s+/, '')}</h3>
          <p>{body}</p>
        </li>
      ))}
    </ol>
  );
}
