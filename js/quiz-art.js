(function () {
  "use strict";

  var INK = "#082554";
  var CREAM = "#ffffff";
  var BLUE = "#78b8ff";
  var DEEP = "#e9f4ff";
  var YELLOW = "#ffc52e";
  var TEAL = "#5fb8ed";
  var RED = "#ff736d";
  var WHITE = "#ffffff";

  function svg(size, inner, extra) {
    return (
      '<svg viewBox="0 0 64 64" width="' +
      (size || 40) +
      '" height="' +
      (size || 40) +
      '" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="qz-art' +
      (extra ? " " + extra : "") +
      '">' +
      inner +
      "</svg>"
    );
  }

  var TEAM_LOGOS = ["blue-avengers", "yellow-lions", "green-emeralds", "red-tigers"];

  function teamMascot(idx, size = 40) {
    return `<img src="pics/${TEAM_LOGOS[idx]}.svg" width="${size}" height="${size}" alt="" class="qz-art">`;
  }

  // Same order as TEAM_LOGOS. Each photo is pics/<folder>/<file>.jpg.
  var TEAM_MEMBERS = [
    { folder: "blue", members: [["Ajay Jung Thapa", "Ajay Jung Thapa 9 A"], ["Believe Poudel", "Believe Poudel 9A"], ["Simon Subedi", "Simon Subedi 9B"]] },
    { folder: "yellow", members: [["Ankit Dhakal", "Ankit Dhakal 9A"], ["Anushree Mishra", "Anushree Mishra 9A"], ["Prabesh Khanal", "Prabesh Khanal 8D"]] },
    { folder: "green", members: [["Aaradhya Rijal", "Aaradhya Rijal 8A"], ["Chanakya Poudyal", "Chanakya Poudyal 9A"], ["Gireesh Sharma", "Gireesh Sharma 9A"]] },
    { folder: "red", members: [["Aarush Marahatta", "Aarush Marahatta 9 A"], ["Anurag Pangali", "Anurag Pangali 9A"], ["Dipson Rimal", "Dipson Rimal 8A"]] },
  ];

  // Photo cards for one team, used by the landing popup and the winners page.
  function teamPhotos(idx) {
    const { folder, members } = TEAM_MEMBERS[idx];
    return `<ul class="members" data-team="${idx}">${members.map(([name, file]) =>
      `<li><img src="${encodeURI(`pics/${folder}/${file}.jpg`)}" width="366" height="455" alt=""><span>${name}</span></li>`).join("")}</ul>`;
  }

  function badge(color, glyph, size) {
    return svg(
      size || 64,
      '<circle cx="34" cy="35" r="26" fill="' + INK + '"/>' +
        '<circle cx="31" cy="32" r="26" fill="' + color + '" stroke="' + INK + '" stroke-width="3"/>' +
        glyph,
      "qz-bob"
    );
  }

  var GLYPH = {
    standard:
      '<path d="M19 33 l8 8 18-20" stroke="' + INK + '" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    mcq:
      '<rect x="15" y="16" width="10" height="10" rx="2.5" fill="' + INK + '"/>' +
      '<rect x="37" y="16" width="10" height="10" rx="2.5" fill="' + INK + '"/>' +
      '<rect x="15" y="38" width="10" height="10" rx="2.5" fill="' + INK + '"/>' +
      '<path d="M38 44 l4 4 8-11" stroke="' + INK + '" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    buzzer:
      '<path d="M23 35 a8 8 0 0 1 16 0 l2.5 6 H20.5 Z" fill="' + INK + '"/>' +
      '<rect x="17" y="41" width="28" height="5" rx="2.5" fill="' + INK + '"/>' +
      '<circle cx="31" cy="50" r="3" fill="' + INK + '"/>' +
      '<path d="M31 15 v5 M19 20 l3 3 M43 20 l-3 3" stroke="' + INK + '" stroke-width="3" stroke-linecap="round"/>',
    individual:
      '<circle cx="31" cy="25" r="7" fill="' + INK + '"/>' +
      '<path d="M18 48 q0-12 13-12 q13 0 13 12 z" fill="' + INK + '"/>',
    riddle:
      '<text x="31" y="45" text-anchor="middle" font-family="Bricolage Grotesque,sans-serif" font-weight="800" font-size="36" fill="' + INK + '">?</text>',
    star:
      '<path d="M31 9 L36 24 L52 26 L40 37 L44 52 L31 44 L18 52 L22 37 L10 26 L26 24 Z" fill="' + INK + '"/>',
    cricket:
      '<rect x="26" y="10" width="9" height="26" rx="3" fill="' + INK + '"/>' +
      '<rect x="28" y="34" width="5" height="10" rx="2" fill="' + INK + '"/>' +
      '<circle cx="44" cy="20" r="5" fill="' + INK + '"/>',
    pictures:
      '<rect x="12" y="17" width="38" height="30" rx="4" fill="none" stroke="' + INK + '" stroke-width="4"/>' +
      '<circle cx="22" cy="27" r="3" fill="' + INK + '"/>' +
      '<path d="M14 43 l9-10 7 7 5-5 11 8" fill="none" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>',
    mixed:
      '<path d="M12 23 H22 L40 43 H52" stroke="' + INK + '" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M12 43 H22 L40 23 H52" stroke="' + INK + '" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M47 18 l6 5 -6 5 M47 38 l6 5 -6 5" stroke="' + INK + '" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    gambling:
      '<rect x="15" y="16" width="32" height="32" rx="7" fill="none" stroke="' + INK + '" stroke-width="4"/>' +
      '<g fill="' + INK + '"><circle cx="23" cy="24" r="2.6"/><circle cx="39" cy="24" r="2.6"/><circle cx="31" cy="32" r="2.6"/><circle cx="23" cy="40" r="2.6"/><circle cx="39" cy="40" r="2.6"/></g>',
    media:
      '<path d="M26 44 V18 l16-4 v8 l-10 2.5 V42" fill="none" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<ellipse cx="22" cy="45" rx="6" ry="4.5" fill="' + INK + '"/>' +
      '<ellipse cx="38" cy="41" rx="6" ry="4.5" fill="' + INK + '"/>',
    rapid:
      '<path d="M35 9 L20 34 H30 L25 55 L44 28 H33 Z" fill="' + INK + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>',
  };

  var KIND_COLOR = {
    standard: BLUE,
    mcq: YELLOW,
    buzzer: RED,
    individual: TEAL,
    riddle: DEEP,
    special: YELLOW,
    pictures: BLUE,
    mixed: RED,
    gambling: DEEP,
    media: TEAL,
    rapid: RED,
  };

  function roundBadge(round, size) {
    var id = round && round.id;
    if (id === "npl") return badge(DEEP, GLYPH.cricket, size);
    if (id === "lions") return badge(YELLOW, GLYPH.star, size);
    var kind = (round && round.kind) || "standard";
    return badge(KIND_COLOR[kind] || BLUE, GLYPH[kind] || GLYPH.star, size);
  }

  function micFriend(size) {
    return svg(
      size || 36,
      '<ellipse cx="32" cy="60" rx="16" ry="3" fill="' + INK + '" opacity=".15"/>' +
        '<rect x="22" y="8" width="20" height="26" rx="10" fill="' + YELLOW + '" stroke="' + INK + '" stroke-width="3"/>' +
        '<path d="M17 28 a15 15 0 0 0 30 0" fill="none" stroke="' + INK + '" stroke-width="3" stroke-linecap="round"/>' +
        '<path d="M32 44 V51" stroke="' + INK + '" stroke-width="3"/>' +
        '<rect x="24" y="51" width="16" height="4" rx="2" fill="' + INK + '"/>' +
        '<circle cx="28" cy="19" r="2" fill="' + INK + '"/>' +
        '<circle cx="36" cy="19" r="2" fill="' + INK + '"/>' +
        '<path d="M28 25 q4 3 8 0" stroke="' + INK + '" stroke-width="2" fill="none" stroke-linecap="round"/>' +
        '<g stroke="' + BLUE + '" stroke-width="2.5" stroke-linecap="round"><path d="M12 12 l-4-3"/><path d="M52 12 l4-3"/><path d="M9 28 h-4"/><path d="M55 28 h4"/></g>',
      "qz-bob"
    );
  }

  function bankFriend(size) {
    return svg(
      size || 40,
      '<rect x="10" y="12" width="30" height="30" rx="8" fill="' + INK + '"/>' +
        '<rect x="8" y="10" width="30" height="30" rx="8" fill="' + BLUE + '" stroke="' + INK + '" stroke-width="3"/>' +
        '<circle cx="18" cy="22" r="3" fill="' + WHITE + '" stroke="' + INK + '" stroke-width="1.5"/>' +
        '<circle cx="28" cy="22" r="3" fill="' + WHITE + '" stroke="' + INK + '" stroke-width="1.5"/>' +
        '<circle cx="19" cy="23" r="1.2" fill="' + INK + '"/>' +
        '<circle cx="29" cy="23" r="1.2" fill="' + INK + '"/>' +
        '<path d="M19 31 q5 4 10 0" stroke="' + INK + '" stroke-width="2" fill="none" stroke-linecap="round"/>' +
        '<circle cx="46" cy="16" r="10" fill="' + YELLOW + '" stroke="' + INK + '" stroke-width="2.5"/>' +
        '<text x="46" y="21" text-anchor="middle" font-family="Bricolage Grotesque,sans-serif" font-weight="800" font-size="14" fill="' + INK + '">?</text>',
      "qz-bob"
    );
  }

  function timerFriend(size) {
    return svg(
      size || 32,
      '<circle cx="34" cy="36" r="24" fill="' + INK + '"/>' +
        '<rect x="26" y="8" width="16" height="8" rx="3" fill="' + YELLOW + '" stroke="' + INK + '" stroke-width="2.5"/>' +
        '<path d="M31 16 V22" stroke="' + INK + '" stroke-width="3"/>' +
        '<circle cx="31" cy="36" r="24" fill="' + TEAL + '" stroke="' + INK + '" stroke-width="3"/>' +
        '<circle cx="31" cy="36" r="17" fill="' + CREAM + '" stroke="' + INK + '" stroke-width="2.5"/>' +
        '<path d="M31 36 V25 M31 36 L40 40" stroke="' + RED + '" stroke-width="3" stroke-linecap="round"/>' +
        '<circle cx="31" cy="36" r="2.5" fill="' + INK + '"/>' +
        '<path d="M25 58 l6 3 6-3" stroke="' + INK + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
      "qz-bob"
    );
  }

  function trophy(size) {
    return svg(
      size || 36,
      '<path d="M22 12 H42 V26 a10 10 0 0 1 -20 0 Z" fill="' + YELLOW + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
        '<path d="M22 15 h-6 a6 6 0 0 0 6 8" fill="none" stroke="' + INK + '" stroke-width="3"/>' +
        '<path d="M42 15 h6 a6 6 0 0 1 -6 8" fill="none" stroke="' + INK + '" stroke-width="3"/>' +
        '<path d="M32 36 v6" stroke="' + INK + '" stroke-width="3"/>' +
        '<path d="M24 50 h16 l3 6 h-22 z" fill="' + BLUE + '" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
        '<rect x="20" y="55" width="24" height="5" rx="2" fill="' + CREAM + '" stroke="' + INK + '" stroke-width="2"/>',
      "qz-bob"
    );
  }

  function sparkle(size) {
    return svg(
      size || 24,
      '<path d="M32 8 l4 14 14 4 -14 4 -4 14 -4 -14 -14 -4 14 -4 z" fill="' + YELLOW + '" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>'
    );
  }

  window.QuizArt = {
    teamMascot: teamMascot,
    roundBadge: roundBadge,
    micFriend: micFriend,
    bankFriend: bankFriend,
    timerFriend: timerFriend,
    trophy: trophy,
    teamPhotos: teamPhotos,
    sparkle: sparkle,
  };
})();
