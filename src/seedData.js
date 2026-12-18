import { createCharacter, createTrait } from "./engine/models.js";

// Catalogue de démonstration : 30 personnages entièrement fictifs (originaux).
const RAW = [
  ["Yuki Shirane", "kuudere", ["calm", "intelligent"], ["purple_hair", "gothic"], "human", "contemporary", "heroine", ["independent"], "Présidente du club d'astronomie, calme et analytique."],
  ["Mira Valence", "kuudere", ["calm", "mysterious"], ["silver_hair"], "android", "science_fiction", "heroine", ["loyal"], "Androïde d'une station orbitale, mystérieuse et fidèle."],
  ["Hana Kirishima", "tsundere", ["energetic", "determined"], ["red_hair", "school"], "human", "contemporary", "rival", ["protective"], "Rivale de classe au caractère explosif mais au grand cœur."],
  ["Ember Lyrae", "tsundere", ["proud", "determined"], ["orange_hair", "fantasy"], "elf", "fantasy", "heroine", ["independent"], "Archère elfe orgueilleuse qui cache sa tendresse."],
  ["Sora Minamoto", "dandere", ["shy", "kind"], ["blue_hair", "school"], "human", "contemporary", "friend", ["loyal"], "Lycéenne timide qui s'ouvre peu à peu."],
  ["Nia Alder", "dandere", ["shy", "intelligent"], ["green_hair", "elegant"], "human", "fantasy", "friend", ["protective"], "Apprentie bibliothécaire discrète, passionnée de grimoires."],
  ["Rin Kurogane", "yandere", ["possessive", "intelligent"], ["black_hair", "school"], "human", "contemporary", "antagonist", ["loyal"], "Élève brillante, obsessionnelle dans ses attachements."],
  ["Selene Morwen", "yandere", ["mysterious", "cold"], ["black_hair", "gothic"], "vampire", "fantasy", "antagonist", ["independent"], "Comtesse vampire possessive et énigmatique."],
  ["Mei Tachibana", "deredere", ["energetic", "kind", "playful"], ["pink_hair", "school"], "human", "contemporary", "friend", ["protective"], "Boute-en-train du lycée, toujours souriante."],
  ["Lumi Aster", "deredere", ["kind", "playful"], ["blonde_hair", "fantasy"], "elf", "fantasy", "heroine", ["protective", "loyal"], "Guérisseuse elfe douce et enjouée."],
  ["Kaede Ishikawa", "kuudere", ["cold", "determined"], ["white_hair", "elegant"], "human", "contemporary", "rival", ["independent"], "Escrimeuse froide, rivale de la championne locale."],
  ["Vera Nox", "kuudere", ["calm", "cold"], ["purple_hair", "gothic"], "demon", "fantasy", "antagonist", ["independent"], "Démone stratège qui n'élève jamais la voix."],
  ["Chiyo Amano", "genki", ["energetic", "playful"], ["orange_hair", "casual"], "human", "contemporary", "heroine", ["loyal"], "Sportive survoltée, capitaine de l'équipe de volley."],
  ["Pip Quillon", "genki", ["energetic", "playful"], ["pink_hair", "fantasy"], "catgirl", "fantasy", "friend", ["loyal"], "Apprentie voleuse néko, rapide et espiègle."],
  ["Astra-9", "kuudere", ["intelligent", "calm"], ["blue_hair", "futuristic"], "android", "science_fiction", "friend", ["protective"], "IA de bord incarnée dans un corps synthétique."],
  ["Tomoe Hasegawa", "tsundere", ["proud", "intelligent"], ["black_hair", "elegant"], "human", "contemporary", "rival", ["independent"], "Héritière exigeante, rivale en cours de rhétorique."],
  ["Faye Lorien", "dandere", ["shy", "mysterious"], ["silver_hair", "fantasy"], "elf", "fantasy", "friend", ["loyal"], "Elfe des brumes qui parle rarement mais observe tout."],
  ["Juno Rask", "tsundere", ["determined", "energetic"], ["red_hair", "military"], "human", "science_fiction", "heroine", ["protective"], "Pilote d'élite bourrue qui veille sur son escadron."],
  ["Mako Fujiwara", "deredere", ["kind", "calm"], ["brown_hair", "casual"], "human", "slice_of_life", "friend", ["protective"], "Cuisinière d'un café de quartier, rassurante."],
  ["Ayame Serizawa", "kuudere", ["calm", "kind"], ["purple_hair", "kimono"], "human", "historical", "heroine", ["loyal", "protective"], "Gardienne d'un sanctuaire, sereine et dévouée."],
  ["Ruka Obsidian", "yandere", ["playful", "possessive"], ["pink_hair", "gothic"], "demon", "fantasy", "antagonist", ["loyal"], "Démone joueuse dont l'affection est dangereuse."],
  ["Hikari Nanase", "genki", ["energetic", "kind"], ["blonde_hair", "idol"], "human", "contemporary", "heroine", ["protective"], "Idole débutante pleine d'énergie."],
  ["Orla Winter", "kuudere", ["cold", "mysterious"], ["white_hair", "fantasy"], "human", "fantasy", "antagonist", ["independent"], "Reine des glaces au regard impénétrable."],
  ["Noa Takasugi", "dandere", ["shy", "playful"], ["blue_hair", "casual"], "human", "slice_of_life", "friend", ["loyal"], "Gameuse réservée qui s'illumine devant un écran."],
  ["Isolde Brandt", "tsundere", ["proud", "kind"], ["blonde_hair", "military"], "human", "historical", "heroine", ["protective"], "Chevalière fière qui déteste montrer ses émotions."],
  ["Kiri Anzai", "deredere", ["energetic", "kind"], ["green_hair", "casual"], "human", "slice_of_life", "friend", ["loyal"], "Jardinière optimiste, adorée de tout le quartier."],
  ["Zephyra", "genki", ["playful", "determined"], ["blue_hair", "fantasy"], "elf", "fantasy", "rival", ["independent"], "Aventurière rivale, toujours prête pour un défi."],
  ["Echo-3", "kuudere", ["mysterious", "calm"], ["silver_hair", "futuristic"], "android", "science_fiction", "antagonist", ["independent"], "Prototype évadé d'un laboratoire, silencieux et calculateur."],
  ["Sakuya Himeno", "dandere", ["shy", "kind"], ["pink_hair", "kimono"], "human", "historical", "friend", ["protective"], "Apprentie calligraphe timide au grand cœur."],
  ["Dara Venn", "tsundere", ["cold", "determined"], ["black_hair", "futuristic"], "android", "science_fiction", "rival", ["loyal"], "Androïde de sécurité qui nie toute émotion."],
];

export function sampleCharacters() {
  return RAW.map(([name, arche, pers, app, species, universe, role, rel, desc], idx) => {
    const i = idx + 1;
    const traits = [
      createTrait("archetype", arche),
      createTrait("species", species),
      createTrait("universe", universe),
      createTrait("role", role),
      ...pers.map((p, j) => createTrait("personality", p, Math.max(0, 1.0 - 0.1 * j))),
      ...app.map((a) => createTrait("appearance", a)),
      ...rel.map((r) => createTrait("relational", r)),
    ];
    return createCharacter({
      id: `char_${String(i).padStart(3, "0")}`,
      name,
      description: desc,
      traits,
      source: "custom",
    });
  });
}
