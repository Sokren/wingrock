// SPDX-License-Identifier: MPL-2.0
// Petits objets à la forme des réponses de l'API star-citizen.wiki (champs utiles seulement), pour les tests.
// Valeurs d'exemple : ne servent qu'à vérifier la lecture, jamais livrées.

export const head = (o: { class_name: string; name: string; size: number; max: number; slots?: number | null; mods?: Record<string, number> | []; type?: string; vehicles?: string[] }) => ({
	class_name: o.class_name,
	name: o.name,
	size: o.size,
	type: o.type ?? "WeaponMining",
	version: "4.10.3-LIVE.1",
	mining_laser: { laser_power: { min: 1, max: o.max }, module_slots: o.slots === undefined ? 1 : o.slots, modifier_map: o.mods ?? [] },
	vehicles: (o.vehicles ?? []).map((class_name) => ({ class_name })),
});

export const HEADS = [
	head({ class_name: "Mining_Laser_GRIN_Arbor_S1", name: "Arbor MH1 Mining Laser", size: 1, max: 2340, mods: { resistance: 25, laser_instability: -35 }, vehicles: ["MISC_Prospector", "MISC_Prospector_BTALA"] }),
	head({ class_name: "Mining_Laser_GRIN_Arbor_S1_Test_Active_1", name: "Arbor MH1 Mining Laser", size: 1, max: 9999, mods: { resistance: 25 } }),
	head({ class_name: "Mining_Laser_MPUV_Arm", name: "Arbor MH1 Mining Laser", size: 1, max: 1850, mods: [] }),
	head({ class_name: "Mining_Laser_THCN_Helix_S2", name: "Helix II Mining Laser", size: 2, max: 4930, slots: 3, mods: { resistance: -30 }, vehicles: ["ARGO_MOLE"] }),
	head({ class_name: "Mining_Laser_SHIN_Klein_S1", name: "Klein-S1 Mining Laser", size: 1, max: 3120, slots: null, mods: { resistance: -45 } }),
	head({ class_name: "Mining_Laser_GRIN_Arbor_S0", name: "Arbor MHV Mining Laser", size: 0, max: 0.8 }),
	head({ class_name: "Mining_Laser_GAMA_Hyun_S1", name: "mining_laser_gama_hyun_s1", size: 1, max: 3150 }),
	head({ class_name: "Mining_Laser_TEST_Best", name: "Impact II Mining Laser", size: 2, max: 2000 }),
];

const modifier = (class_name: string, name: string, type: string, item_type: string, power: number | null, map: Record<string, number> | [], extra: Record<string, unknown> = {}) => ({
	class_name,
	name,
	type,
	version: "4.10.3-LIVE.1",
	mining_modifier: { type: extra.kind ?? "Passive", item_type, charges: extra.charges ?? null, duration: extra.duration ?? null, power_modifier: power, modifier_map: map },
});

export const MODIFIERS = [
	modifier("Mining_Modules_Passive_Rieger_MK1", "Rieger Module", "MiningModifier", "Module", 0.15, { optimal_charge_window_size: -10 }),
	modifier("Mining_Modules_Active_Surge", "Surge Module", "MiningModifier", "Module", 0.5, { resistance: -15.5, laser_instability: 10 }, { kind: "Active", charges: 7, duration: 15 }),
	modifier("Mining_Modules", "Mining Modules", "MiningModifier", "Module", null, []),
	modifier("Mining_Modules_VehicleMod_ROCds", "ROC Module", "MiningModifier", "Module", 0, []),
	modifier("Mining_Gadget_SHIN_Sabir", "Sabir", "Gadget", "Gadget", null, { resistance: -50, laser_instability: 15 }),
	{ class_name: "ORI_game_chess_1_king_b", name: "Origin Black King", type: "Gadget" },
];

/** Vaisseau : lasers rangés sous une tourelle, comme dans `/api/vehicles/{class_name}`. */
export const ship = (class_name: string, name: string, lasers: { size: number; head: string }[]) => ({
	data: {
		class_name,
		name,
		ports: [
			{ type: "Cooler", ports: [] },
			...lasers.map((l) => ({
				type: "UtilityTurret",
				equipped_item: { ports: [{ type: "WeaponMining", installed_size: l.size, class_name: l.head }] },
			})),
		],
	},
});

export const SHIPS = [
	ship("MISC_Prospector", "MISC Prospector", [{ size: 1, head: "Mining_Laser_GRIN_Arbor_S1" }]),
	ship("MISC_Prospector_BTALA", "MISC Prospector Alliance", [{ size: 1, head: "Mining_Laser_THCN_Helix_S1" }]),
	ship("ARGO_MOLE", "MOLE", [1, 2, 3].map(() => ({ size: 2, head: "Mining_Laser_GRIN_Arbor_S2" }))),
	ship("GRIN_ROC", "ROC", [{ size: 0, head: "Mining_Laser_GRIN_Arbor_S0" }]),
];
