// Structures et constantes partagées par le moteur de recommandation.

export const DIRECT = "direct";
export const NEIGHBOR = "similar_discovery";
export const FREE = "free_exploration";
export const FAMILIES = [DIRECT, NEIGHBOR, FREE];
export const DEFAULT_MIX = { [DIRECT]: 0.40, [NEIGHBOR]: 0.35, [FREE]: 0.25 };

export const EVENT_TYPES = [
  "favorite_added",
  "favorite_removed",
  "rating_created",
  "rating_updated",
  "feedback_changed",
  "not_interested",
];

export const FEEDBACK_VALUES = ["like", "neutral", "dislike"];

export function createTrait(category, value, intensity = 1.0, confidence = 1.0, provenance = "manual") {
  return {
    category,
    value,
    intensity,
    confidence,
    provenance,
    get key() {
      return `${this.category}:${this.value}`;
    },
  };
}

export function createCharacter({
  id = "",
  name,
  description = "",
  traits = [],
  embedding = null,
  source = "custom",
  external_id = null,
  image_url = null,
}) {
  return { id, name, description, traits, embedding, source, external_id, image_url };
}

export function createCharacterState() {
  return {
    favorite: false,
    rating: null,
    feedback: null,
    not_interested: false,
    get interacted() {
      return this.favorite || this.rating !== null || this.feedback !== null || this.not_interested;
    },
  };
}
