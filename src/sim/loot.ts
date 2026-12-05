import { mulberry32 } from "../engine/rng";

export type ItemKind = "food" | "water" | "med" | "ammo" | "tool" | "material" | "rare" | "weapon";

export type ItemCategory =
  | "food"
  | "water"
  | "med"
  | "ammo"
  | "tool"
  | "material"
  | "rare"
  | "gun"
  | "melee"
  | "headwear"
  | "top"
  | "vest"
  | "backpack"
  | "pants"
  | "shoes"
  | "attachment";

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  category: ItemCategory;
  tier: number;
  size?: number;
  capacity?: number;
  armor?: number;
  warmth?: number;
  melee?: number;
  knifeSlot?: boolean;
}

const I = (
  id: string,
  name: string,
  kind: ItemKind,
  category: ItemCategory,
  tier: number,
  extra: Partial<ItemDef> = {},
): ItemDef => ({ id, name, kind, category, tier, ...extra });

export const ITEMS: Record<string, ItemDef> = {
  cannedBeans: I("cannedBeans", "Canned Beans", "food", "food", 1),
  cannedTuna: I("cannedTuna", "Canned Tuna", "food", "food", 1),
  cannedCorn: I("cannedCorn", "Canned Corn", "food", "food", 1),
  cannedPeaches: I("cannedPeaches", "Canned Peaches", "food", "food", 1),
  driedMeat: I("driedMeat", "Dried Meat", "food", "food", 1),
  energyBar: I("energyBar", "Energy Bar", "food", "food", 1),
  proteinBar: I("proteinBar", "Protein Bar", "food", "food", 2),
  berries: I("berries", "Wild Berries", "food", "food", 1),
  rawMeat: I("rawMeat", "Raw Meat", "food", "food", 1),
  cookedMeat: I("cookedMeat", "Cooked Meat", "food", "food", 1),
  apple: I("apple", "Apple", "food", "food", 1),
  chocolate: I("chocolate", "Chocolate", "food", "food", 2),
  cereal: I("cereal", "Cereal Box", "food", "food", 1, { size: 2 }),
  riceBag: I("riceBag", "Rice Bag", "food", "food", 1, { size: 2 }),
  jerky: I("jerky", "Jerky Pack", "food", "food", 2),
  freshVegetables: I("freshVegetables", "Fresh Vegetables", "food", "food", 1),
  dogFood: I("dogFood", "Dog Food", "food", "food", 1),
  militaryRation: I("militaryRation", "Military Ration", "food", "food", 4),
  bread: I("bread", "Bread Loaf", "food", "food", 1),
  eggs: I("eggs", "Eggs", "food", "food", 1),
  fish: I("fish", "Fresh Fish", "food", "food", 1),
  pumpkin: I("pumpkin", "Pumpkin", "food", "food", 1, { size: 2 }),
  mushrooms: I("mushrooms", "Mushrooms", "food", "food", 1),
  cheese: I("cheese", "Cheese Wheel", "food", "food", 2, { size: 2 }),

  waterBottle: I("waterBottle", "Water Bottle", "water", "water", 1),
  soda: I("soda", "Soda Can", "water", "water", 1),
  energyDrink: I("energyDrink", "Energy Drink", "water", "water", 2),
  juice: I("juice", "Juice Carton", "water", "water", 1),
  milk: I("milk", "Milk Carton", "water", "water", 1),
  waterJug: I("waterJug", "Water Jug", "water", "water", 2, { size: 2 }),

  bandage: I("bandage", "Bandage", "med", "med", 1),
  painkillers: I("painkillers", "Painkillers", "med", "med", 2),
  antibiotics: I("antibiotics", "Antibiotics", "med", "med", 3),
  antiseptic: I("antiseptic", "Antiseptic", "med", "med", 2),
  vitamins: I("vitamins", "Vitamins", "med", "med", 2),
  morphine: I("morphine", "Morphine", "med", "med", 3),
  adrenaline: I("adrenaline", "Adrenaline", "med", "med", 4),
  bloodBag: I("bloodBag", "Blood Bag", "med", "med", 4),
  medkit: I("medkit", "Medkit", "med", "med", 3, { size: 2 }),
  surgicalKit: I("surgicalKit", "Surgical Kit", "med", "med", 4, { size: 2 }),
  splint: I("splint", "Splint", "med", "med", 2),
  tourniquet: I("tourniquet", "Tourniquet", "med", "med", 2),

  // Ammo rides for free: you carry rounds, not bricks.
  pistolAmmo: I("pistolAmmo", "9mm Rounds", "ammo", "ammo", 1, { size: 0 }),
  rifleAmmo: I("rifleAmmo", "5.56 Rounds", "ammo", "ammo", 2, { size: 0 }),
  shells: I("shells", "Shotgun Shells", "ammo", "ammo", 2, { size: 0 }),

  knife: I("knife", "Hunting Knife", "tool", "melee", 1, { melee: 10, size: 2 }),
  machete: I("machete", "Machete", "tool", "melee", 2, { melee: 18, size: 2 }),
  hatchet: I("hatchet", "Hatchet", "tool", "melee", 1, { melee: 16, size: 2 }),
  crowbar: I("crowbar", "Crowbar", "tool", "melee", 1, { melee: 12, size: 2 }),
  bat: I("bat", "Baseball Bat", "tool", "melee", 1, { melee: 14, size: 2 }),
  pipe: I("pipe", "Steel Pipe", "tool", "melee", 1, { melee: 8, size: 2 }),
  katana: I("katana", "Katana", "tool", "melee", 4, { melee: 24, size: 2 }),
  sledgehammer: I("sledgehammer", "Sledgehammer", "tool", "melee", 3, { melee: 28, size: 3 }),
  shovel: I("shovel", "Shovel", "tool", "melee", 1, { melee: 10, size: 3 }),
  axe: I("axe", "Fire Axe", "tool", "melee", 2, { melee: 18, size: 3 }),

  flashlight: I("flashlight", "Flashlight", "tool", "tool", 1),
  lighter: I("lighter", "Lighter", "tool", "tool", 1),
  matches: I("matches", "Matches", "tool", "tool", 1),
  canOpener: I("canOpener", "Can Opener", "tool", "tool", 1),
  ductTape: I("ductTape", "Duct Tape", "tool", "tool", 1),
  sewingKit: I("sewingKit", "Sewing Kit", "tool", "tool", 2),
  watch: I("watch", "Wristwatch", "rare", "rare", 1),
  compass: I("compass", "Compass", "tool", "tool", 2),
  waterFilter: I("waterFilter", "Water Filter", "tool", "tool", 3),
  lockpick: I("lockpick", "Lockpick", "tool", "tool", 3),
  multitool: I("multitool", "Multitool", "tool", "tool", 2),
  carBattery: I("carBattery", "Car Battery", "tool", "tool", 2, { size: 3 }),
  sparkPlug: I("sparkPlug", "Spark Plug", "tool", "tool", 1),
  tire: I("tire", "Spare Tire", "material", "material", 2, { size: 3 }),
  flare: I("flare", "Flare", "tool", "tool", 2),

  scrap: I("scrap", "Scrap Metal", "material", "material", 1),
  cloth: I("cloth", "Cloth", "material", "material", 1),
  wood: I("wood", "Wood", "material", "material", 1),
  wheat: I("wheat", "Wheat Bundle", "material", "material", 1),
  flour: I("flour", "Flour Sack", "material", "material", 1, { size: 2 }),
  herbs: I("herbs", "Herbs", "material", "material", 1),

  // Money is a physical object: you carry it or stack it in a crate.
  goldCoin: I("goldCoin", "Gold Coin", "material", "material", 1, { size: 0 }),
  goldBar: I("goldBar", "Gold Bar", "material", "material", 3, { size: 1 }),
  goldBrick: I("goldBrick", "Gold Brick", "material", "material", 4, { size: 3 }),
  fuel: I("fuel", "Fuel Can", "material", "material", 2),
  nails: I("nails", "Nails", "material", "material", 1),
  rope: I("rope", "Rope", "material", "material", 1),
  sandbag: I("sandbag", "Sandbag", "material", "material", 1),
  electricalParts: I("electricalParts", "Electrical Parts", "material", "material", 2),
  seeds: I("seeds", "Seed Packet", "material", "material", 1),
  candle: I("candle", "Candle", "material", "material", 1),
  coffee: I("coffee", "Coffee Pack", "food", "food", 1),
  book: I("book", "Old Book", "rare", "rare", 1),

  radio: I("radio", "Radio", "rare", "rare", 3),
  militaryRadio: I("militaryRadio", "Military Radio", "rare", "rare", 4, { size: 2 }),
  keycard: I("keycard", "Keycard", "rare", "rare", 4),
  goldChain: I("goldChain", "Gold Chain", "rare", "rare", 3),
  gemstone: I("gemstone", "Gemstone", "rare", "rare", 4),
  dogTags: I("dogTags", "Dog Tags", "rare", "rare", 2),
  medal: I("medal", "Medal", "rare", "rare", 3),

  pistol: I("pistol", "Makarov", "weapon", "gun", 1, { size: 3 }),
  smg: I("smg", "MP5", "weapon", "gun", 3, { size: 3 }),
  rifle: I("rifle", "Hunting Rifle", "weapon", "gun", 2, { size: 3 }),
  carbine: I("carbine", "SKS Carbine", "weapon", "gun", 3, { size: 3 }),
  shotgun: I("shotgun", "Pump Shotgun", "weapon", "gun", 2, { size: 3 }),

  scope: I("scope", "Scope", "tool", "attachment", 2),
  suppressor: I("suppressor", "Suppressor", "tool", "attachment", 3),
  extMag: I("extMag", "Extended Mag", "tool", "attachment", 2),

  cap: I("cap", "Baseball Cap", "material", "headwear", 1, { armor: 0.02, warmth: 0.05 }),
  beanie: I("beanie", "Wool Beanie", "material", "headwear", 1, { warmth: 0.12 }),
  hardHat: I("hardHat", "Hard Hat", "material", "headwear", 1, { armor: 0.08 }),
  motorcycleHelmet: I("motorcycleHelmet", "Motorcycle Helmet", "material", "headwear", 2, { armor: 0.16, warmth: 0.05 }),
  militaryHelmet: I("militaryHelmet", "Military Helmet", "material", "headwear", 3, { armor: 0.26, warmth: 0.05 }),
  ballisticHelmet: I("ballisticHelmet", "Ballistic Helmet", "material", "headwear", 4, { armor: 0.36 }),

  tshirt: I("tshirt", "T-Shirt", "material", "top", 1, { capacity: 2, warmth: 0.04 }),
  shirt: I("shirt", "Flannel Shirt", "material", "top", 1, { capacity: 3, warmth: 0.08 }),
  hoodie: I("hoodie", "Hoodie", "material", "top", 2, { capacity: 4, warmth: 0.14 }),
  workJacket: I("workJacket", "Work Jacket", "material", "top", 2, { capacity: 4, warmth: 0.16 }),
  raincoat: I("raincoat", "Raincoat", "material", "top", 2, { capacity: 4, warmth: 0.2 }),
  militaryJacket: I("militaryJacket", "Military Jacket", "material", "top", 3, { capacity: 6, warmth: 0.26, armor: 0.05 }),
  winterCoat: I("winterCoat", "Winter Coat", "material", "top", 2, { capacity: 5, warmth: 0.42 }),

  chestRig: I("chestRig", "Chest Rig", "material", "vest", 1, { capacity: 3 }),
  huntingVest: I("huntingVest", "Hunting Vest", "material", "vest", 2, { capacity: 4, warmth: 0.08 }),
  policeVest: I("policeVest", "Police Vest", "material", "vest", 3, { capacity: 5, armor: 0.16 }),
  plateCarrier: I("plateCarrier", "Plate Carrier", "material", "vest", 4, { capacity: 6, armor: 0.32 }),
  assaultVest: I("assaultVest", "Assault Vest", "material", "vest", 3, { capacity: 8, armor: 0.2 }),

  schoolBag: I("schoolBag", "School Bag", "material", "backpack", 1, { capacity: 6 }),
  canvasBag: I("canvasBag", "Canvas Backpack", "material", "backpack", 1, { capacity: 8 }),
  hikingPack: I("hikingPack", "Hiking Pack", "material", "backpack", 2, { capacity: 12 }),
  militaryPack: I("militaryPack", "Military Backpack", "material", "backpack", 3, { capacity: 16 }),
  framePack: I("framePack", "Expedition Frame Pack", "material", "backpack", 4, { capacity: 20 }),

  shorts: I("shorts", "Shorts", "material", "pants", 1, { capacity: 1 }),
  jeans: I("jeans", "Jeans", "material", "pants", 1, { capacity: 3 }),
  cargoPants: I("cargoPants", "Cargo Pants", "material", "pants", 2, { capacity: 5 }),
  militaryPants: I("militaryPants", "Military Pants", "material", "pants", 3, { capacity: 6, armor: 0.04 }),
  snowPants: I("snowPants", "Snow Pants", "material", "pants", 2, { capacity: 5, warmth: 0.22 }),

  sneakers: I("sneakers", "Sneakers", "material", "shoes", 1, { knifeSlot: true }),
  boots: I("boots", "Work Boots", "material", "shoes", 1, { knifeSlot: true }),
  hikingBoots: I("hikingBoots", "Hiking Boots", "material", "shoes", 2, { knifeSlot: true, warmth: 0.1 }),
  militaryBoots: I("militaryBoots", "Military Boots", "material", "shoes", 3, { knifeSlot: true, warmth: 0.12 }),
};

export type ContainerKind = "crate" | "barrel" | "car" | "backpack" | "locker" | "shelf" | "fridge" | "safe";

export const CONTAINER_NAME: Record<ContainerKind, string> = {
  crate: "Supply Crate",
  barrel: "Drum",
  car: "Wrecked Car",
  backpack: "Backpack",
  locker: "Locker",
  shelf: "Shelf",
  fridge: "Fridge",
  safe: "Safe",
};

export interface LootStack {
  id: string;
  n: number;
}

export type LootType =
  | "generic"
  | "house"
  | "food"
  | "medical"
  | "pharmacy"
  | "hospital"
  | "police"
  | "military"
  | "garage"
  | "hardware"
  | "warehouse"
  | "clothes"
  | "hunting"
  | "farm"
  | "school"
  | "church"
  | "cafe";

interface Roll {
  id: string;
  w: number;
  min: number;
  max: number;
  tier?: number;
}

const R = (id: string, w: number, min: number, max: number, tier = 1): Roll => ({ id, w, min, max, tier });

const TABLES: Record<ContainerKind, Roll[]> = {
  crate: [
    R("cannedBeans", 3, 1, 2),
    R("waterBottle", 3, 1, 2),
    R("bandage", 2, 1, 2),
    R("pistolAmmo", 2, 4, 12),
    R("scrap", 2, 1, 3),
    R("cloth", 2, 1, 3),
    R("energyBar", 1, 1, 2),
    R("berries", 1, 1, 3),
    R("pistol", 1, 1, 1),
    R("shotgun", 1, 1, 1, 2),
  ],
  barrel: [
    R("waterBottle", 3, 1, 3),
    R("fuel", 2, 1, 2),
    R("cannedBeans", 2, 1, 2),
    R("soda", 2, 1, 2),
    R("scrap", 1, 1, 2),
  ],
  car: [
    R("fuel", 3, 1, 3),
    R("scrap", 3, 1, 4),
    R("cloth", 2, 1, 3),
    R("flashlight", 1, 1, 1),
    R("rifleAmmo", 1, 3, 8, 2),
    R("lighter", 1, 1, 1),
    R("shotgun", 1, 1, 1, 2),
    R("scope", 1, 1, 1, 2),
    R("tire", 1, 1, 1, 2),
    R("sparkPlug", 1, 1, 1),
  ],
  backpack: [
    R("energyBar", 3, 1, 2),
    R("berries", 2, 1, 3),
    R("waterBottle", 2, 1, 2),
    R("bandage", 2, 1, 1),
    R("pistolAmmo", 2, 4, 10),
    R("knife", 1, 1, 1),
    R("radio", 1, 1, 1, 3),
    R("suppressor", 1, 1, 1, 3),
    R("extMag", 1, 1, 1, 2),
    R("compass", 1, 1, 1, 2),
  ],
  locker: [
    R("bandage", 3, 1, 2),
    R("antibiotics", 2, 1, 1, 2),
    R("rawMeat", 1, 1, 1),
    R("painkillers", 2, 1, 2),
    R("pistolAmmo", 2, 6, 14),
    R("shells", 1, 2, 6, 2),
    R("keycard", 1, 1, 1, 4),
    R("pistol", 2, 1, 1),
    R("rifle", 1, 1, 1, 2),
    R("smg", 1, 1, 1, 3),
    R("carbine", 1, 1, 1, 3),
    R("scope", 1, 1, 1, 2),
    R("militaryBoots", 1, 1, 1, 3),
  ],
  shelf: [
    R("cannedBeans", 3, 1, 3),
    R("cannedTuna", 3, 1, 2),
    R("cereal", 2, 1, 2),
    R("waterBottle", 3, 1, 2),
    R("soda", 2, 1, 2),
    R("juice", 2, 1, 2),
    R("chocolate", 1, 1, 2),
    R("canOpener", 1, 1, 1),
    R("book", 1, 1, 1),
  ],
  fridge: [
    R("milk", 3, 1, 2),
    R("juice", 2, 1, 2),
    R("freshVegetables", 3, 1, 2),
    R("energyDrink", 1, 1, 2, 2),
    R("cannedTuna", 1, 1, 2),
    R("waterBottle", 2, 1, 2),
  ],
  safe: [
    R("keycard", 2, 1, 1, 3),
    R("goldChain", 2, 1, 1, 2),
    R("gemstone", 1, 1, 1, 4),
    R("pistol", 2, 1, 1),
    R("pistolAmmo", 2, 8, 16),
    R("radio", 1, 1, 1, 3),
    R("militaryRadio", 1, 1, 1, 4),
    R("money", 0, 0, 0),
  ],
};

const TYPE_TABLES: Record<LootType, Roll[]> = {
  generic: [
    R("cannedBeans", 3, 1, 2),
    R("waterBottle", 3, 1, 2),
    R("bandage", 2, 1, 2),
    R("pistolAmmo", 2, 4, 10),
    R("scrap", 2, 1, 3),
    R("cloth", 2, 1, 3),
    R("energyBar", 1, 1, 2),
  ],
  house: [
    R("cannedBeans", 3, 1, 2),
    R("cannedTuna", 2, 1, 2),
    R("waterBottle", 3, 1, 2),
    R("soda", 2, 1, 2),
    R("bandage", 2, 1, 2),
    R("cloth", 3, 1, 3),
    R("tshirt", 2, 1, 1),
    R("shirt", 2, 1, 1),
    R("jeans", 2, 1, 1),
    R("canOpener", 1, 1, 1),
    R("lighter", 1, 1, 1),
    R("book", 1, 1, 1),
    R("painkillers", 1, 1, 1, 2),
    R("radio", 1, 1, 1, 3),
  ],
  food: [
    R("cannedBeans", 3, 1, 3),
    R("cannedTuna", 3, 1, 2),
    R("cannedCorn", 3, 1, 2),
    R("cannedPeaches", 3, 1, 2),
    R("cereal", 3, 1, 2),
    R("riceBag", 2, 1, 1),
    R("waterBottle", 3, 1, 2),
    R("juice", 2, 1, 2),
    R("milk", 2, 1, 2),
    R("chocolate", 2, 1, 2),
    R("jerky", 2, 1, 2),
    R("canOpener", 1, 1, 1),
    R("militaryRation", 1, 1, 1, 4),
  ],
  medical: [
    R("bandage", 4, 1, 3),
    R("tourniquet", 2, 1, 1, 2),
    R("painkillers", 3, 1, 2),
    R("antiseptic", 2, 1, 2, 2),
    R("antibiotics", 2, 1, 1, 2),
    R("splint", 1, 1, 2, 2),
    R("vitamins", 2, 1, 2, 2),
    R("medkit", 1, 1, 1, 3),
  ],
  pharmacy: [
    R("bandage", 4, 2, 3),
    R("tourniquet", 2, 1, 1, 2),
    R("painkillers", 4, 1, 3),
    R("antibiotics", 3, 1, 2, 2),
    R("antiseptic", 3, 1, 2, 2),
    R("vitamins", 3, 1, 2, 2),
    R("splint", 2, 1, 2, 2),
    R("medkit", 2, 1, 1, 3),
    R("morphine", 1, 1, 1, 3),
  ],
  hospital: [
    R("bandage", 4, 2, 4),
    R("tourniquet", 2, 1, 2, 2),
    R("medkit", 3, 1, 2, 2),
    R("painkillers", 3, 1, 2),
    R("antibiotics", 3, 1, 2, 2),
    R("bloodBag", 2, 1, 1, 3),
    R("morphine", 2, 1, 2, 3),
    R("adrenaline", 2, 1, 2, 4),
    R("surgicalKit", 1, 1, 1, 4),
    R("vitamins", 2, 1, 2, 2),
  ],
  police: [
    R("pistol", 2, 1, 1),
    R("smg", 1, 1, 1, 3),
    R("pistolAmmo", 4, 8, 16),
    R("policeVest", 2, 1, 1, 2),
    R("motorcycleHelmet", 2, 1, 1, 2),
    R("flashlight", 2, 1, 1),
    R("radio", 2, 1, 1, 2),
    R("bandage", 2, 1, 2),
    R("baton", 0, 0, 0),
  ],
  military: [
    R("rifle", 3, 1, 1, 2),
    R("carbine", 2, 1, 1, 3),
    R("smg", 2, 1, 1, 3),
    R("shotgun", 2, 1, 1),
    R("rifleAmmo", 4, 8, 20),
    R("shells", 3, 4, 10),
    R("plateCarrier", 2, 1, 1, 3),
    R("militaryHelmet", 2, 1, 1, 3),
    R("militaryPants", 2, 1, 1, 2),
    R("militaryJacket", 2, 1, 1, 2),
    R("militaryBoots", 2, 1, 1, 2),
    R("militaryRation", 3, 1, 2, 2),
    R("militaryRadio", 1, 1, 1, 4),
    R("suppressor", 1, 1, 1, 3),
  ],
  garage: [
    R("scrap", 4, 2, 4),
    R("fuel", 3, 1, 2),
    R("carBattery", 2, 1, 1),
    R("sparkPlug", 3, 1, 2),
    R("tire", 2, 1, 1),
    R("ductTape", 3, 1, 2),
    R("multitool", 2, 1, 1, 2),
    R("crowbar", 2, 1, 1),
    R("flashlight", 1, 1, 1),
  ],
  hardware: [
    R("scrap", 4, 2, 4),
    R("nails", 4, 2, 5),
    R("ductTape", 3, 1, 2),
    R("rope", 3, 1, 2),
    R("sandbag", 3, 1, 3),
    R("hatchet", 2, 1, 1),
    R("axe", 2, 1, 1),
    R("sledgehammer", 1, 1, 1, 2),
    R("shovel", 2, 1, 1),
    R("electricalParts", 2, 1, 2, 2),
  ],
  warehouse: [
    R("scrap", 4, 2, 5),
    R("cloth", 3, 2, 4),
    R("electricalParts", 3, 1, 2),
    R("sandbag", 3, 2, 4),
    R("rope", 2, 1, 2),
    R("tire", 1, 1, 1),
    R("crate", 0, 0, 0),
    R("book", 1, 1, 1),
  ],
  clothes: [
    R("tshirt", 4, 1, 2),
    R("shirt", 3, 1, 2),
    R("hoodie", 3, 1, 1, 2),
    R("workJacket", 2, 1, 1, 2),
    R("raincoat", 2, 1, 1, 2),
    R("winterCoat", 2, 1, 1, 2),
    R("jeans", 3, 1, 2),
    R("cargoPants", 2, 1, 1, 2),
    R("sneakers", 2, 1, 1),
    R("boots", 2, 1, 1),
    R("hikingBoots", 2, 1, 1, 2),
    R("cap", 2, 1, 1),
    R("beanie", 2, 1, 1),
    R("schoolBag", 3, 1, 1),
    R("canvasBag", 3, 1, 1),
    R("hikingPack", 3, 1, 1, 2),
    R("chestRig", 2, 1, 1),
    R("huntingVest", 2, 1, 1, 2),
    R("militaryJacket", 1, 1, 1, 3),
    R("militaryPants", 1, 1, 1, 3),
    R("militaryBoots", 1, 1, 1, 3),
  ],
  hunting: [
    R("rifle", 3, 1, 1),
    R("carbine", 2, 1, 1, 2),
    R("shells", 3, 3, 8),
    R("rifleAmmo", 2, 4, 10),
    R("knife", 3, 1, 1),
    R("hatchet", 2, 1, 1),
    R("driedMeat", 3, 1, 2),
    R("jerky", 2, 1, 2),
    R("compass", 2, 1, 1, 2),
    R("beanie", 2, 1, 1),
    R("huntingVest", 2, 1, 1, 2),
    R("scope", 2, 1, 1, 2),
    R("dogFood", 2, 1, 2),
  ],
  farm: [
    R("freshVegetables", 4, 1, 3),
    R("seeds", 4, 1, 3),
    R("cannedCorn", 2, 1, 2),
    R("waterBottle", 2, 1, 2),
    R("shotgun", 2, 1, 1),
    R("shells", 2, 2, 6),
    R("cloth", 3, 1, 3),
    R("rope", 2, 1, 2),
    R("boots", 2, 1, 1),
    R("workJacket", 2, 1, 1),
  ],
  school: [
    R("schoolBag", 3, 1, 1),
    R("canvasBag", 2, 1, 1),
    R("book", 3, 1, 2),
    R("bandage", 2, 1, 2),
    R("waterBottle", 2, 1, 2),
    R("energyBar", 2, 1, 2),
    R("tshirt", 2, 1, 1),
    R("snack", 0, 0, 0),
  ],
  church: [
    R("bandage", 3, 1, 2),
    R("cloth", 3, 1, 3),
    R("candle", 3, 1, 2),
    R("book", 2, 1, 2),
    R("medal", 1, 1, 1, 3),
    R("waterBottle", 2, 1, 2),
  ],
  cafe: [
    R("coffee", 4, 1, 2),
    R("chocolate", 3, 1, 2),
    R("juice", 3, 1, 2),
    R("milk", 2, 1, 2),
    R("cannedPeaches", 2, 1, 2),
    R("cereal", 2, 1, 2),
    R("mug", 0, 0, 0),
  ],
};

const EMPTY_FALLBACK: Roll[] = [R("scrap", 1, 1, 2), R("cloth", 1, 1, 2), R("cannedBeans", 1, 1, 1)];

function tableFor(kind: ContainerKind, lootType?: LootType): Roll[] {
  if (lootType && TYPE_TABLES[lootType]) return TYPE_TABLES[lootType];
  return TABLES[kind] ?? EMPTY_FALLBACK;
}

function pickRoll(table: Roll[], rng: () => number, tier: number): Roll | undefined {
  let total = 0;
  for (const r of table) {
    if ((r.tier ?? 1) > tier) continue;
    total += r.w;
  }
  if (total <= 0) {
    for (const r of table) if ((r.tier ?? 1) <= tier) return r;
    return table[0];
  }
  let t = rng() * total;
  for (const r of table) {
    if ((r.tier ?? 1) > tier) continue;
    t -= r.w;
    if (t <= 0) return r;
  }
  return table[table.length - 1];
}

export function rollTypedLoot(
  seed: number,
  id: number,
  kind: ContainerKind,
  lootType?: LootType,
  tier = 1,
): LootStack[] {
  const rng = mulberry32((seed ^ Math.imul(id + 1, 2654435761)) >>> 0);
  const table = tableFor(kind, lootType);
  const count = 1 + Math.floor(rng() * 3);
  const out: LootStack[] = [];
  for (let i = 0; i < count; i++) {
    const roll = pickRoll(table, rng, tier);
    if (!roll || roll.w <= 0 || roll.max <= 0) continue;
    const n = roll.min + Math.floor(rng() * (roll.max - roll.min + 1));
    if (n <= 0) continue;
    const existing = out.find((x) => x.id === roll.id);
    if (existing) existing.n += n;
    else out.push({ id: roll.id, n });
  }
  if (out.length === 0) {
    const fallback = table.filter((r) => (r.tier ?? 1) <= tier && r.max > 0)[0] ?? EMPTY_FALLBACK[0]!;
    out.push({ id: fallback.id, n: Math.max(1, fallback.min) });
  }
  return out;
}

export function rollLoot(
  seed: number,
  id: number,
  kind: ContainerKind,
  lootType?: LootType,
  tier = 1,
): LootStack[] {
  return rollTypedLoot(seed, id, kind, lootType, tier);
}

export function itemName(id: string): string {
  return (ITEMS[id] as ItemDef | undefined)?.name ?? id;
}

export function itemDef(id: string): ItemDef | undefined {
  return ITEMS[id];
}

export function itemCategory(id: string): ItemCategory {
  return ITEMS[id]?.category ?? "material";
}

export function itemTier(id: string): number {
  return ITEMS[id]?.tier ?? 1;
}

export const DEFAULT_SIZE: Record<ItemCategory, number> = {
  food: 0.4,
  water: 0.4,
  med: 0.3,
  ammo: 0.1,
  tool: 1,
  material: 0.4,
  rare: 1,
  gun: 3,
  melee: 2,
  headwear: 1,
  top: 1,
  vest: 1,
  backpack: 1,
  pants: 1,
  shoes: 1,
  attachment: 1,
};

export function itemSize(id: string): number {
  const def = ITEMS[id];
  if (!def) return 1;
  return def.size ?? DEFAULT_SIZE[def.category] ?? 1;
}

export const CATEGORY_LABEL: Record<ItemCategory, string> = {
  food: "Food",
  water: "Water",
  med: "Medical",
  ammo: "Ammo",
  tool: "Tools",
  material: "Materials",
  rare: "Valuables",
  gun: "Guns",
  melee: "Melee",
  headwear: "Headwear",
  top: "Tops",
  vest: "Vests",
  backpack: "Backpacks",
  pants: "Pants",
  shoes: "Shoes",
  attachment: "Attachments",
};

export function isWearable(id: string): boolean {
  const c = ITEMS[id]?.category;
  return c === "headwear" || c === "top" || c === "vest" || c === "backpack" || c === "pants" || c === "shoes";
}

export function isMeleeItem(id: string): boolean {
  return ITEMS[id]?.category === "melee";
}
