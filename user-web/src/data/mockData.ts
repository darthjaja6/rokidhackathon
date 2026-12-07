import type {
  BountyTask,
  SceneId,
  SceneSector,
  SceneStation,
  TaskSubmission,
  UserSession,
} from '../types';

export const INITIAL_USER: UserSession = {
  authMode: 'signed_out',
  email: 'chloe.chen@gmail.com',
  glassesPaired: true,
  glassesDevice: 'RKD-884A · 94%',
  pairingToken: 'rkd_pair_9f82c41e',
  activeTaskId: null,
};

export const SCENE_SECTORS: SceneSector[] = [
  {
    id: 'dining',
    name: 'Dining & Counter',
    summary: 'POS counter checkout, commercial espresso bar, and table dish bussing.',
    status: 'ACTIVE',
    worldPos: [-8.2, 0, -3.6],
    stations: [
      {
        id: 'pos-counter',
        sceneId: 'dining',
        name: 'POS Checkout Counter',
        description: 'L-shaped checkout counter with dual-screen POS, scanner, and takeaway box.',
        status: 'ACTIVE',
        assetKey: 'pos_counter',
        localPos: [-3.3, 0, -1.7],
        captureBox: [3.2, 2.1, 2.3],
      },
      {
        id: 'espresso-bar',
        sceneId: 'dining',
        name: 'Espresso & Beverage Bar',
        description: 'Dual-group commercial espresso machine, portafilters, grinder, and tamper mat.',
        status: 'ACTIVE',
        assetKey: 'espresso_bar',
        localPos: [3.3, 0, -1.7],
        captureBox: [3.2, 2.2, 2.3],
      },
      {
        id: 'dish-scullery',
        sceneId: 'dining',
        name: 'Table Bussing & Dish Bay',
        description: 'Bussing tub paired with stainless rinse basin, tap, and slotted plate rack.',
        status: 'ACTIVE',
        assetKey: 'dish_bay',
        localPos: [-3.3, 0, 2.2],
        captureBox: [3.2, 2.0, 2.3],
      },
      {
        id: 'hot-prep-pass',
        sceneId: 'dining',
        name: 'Hot Kitchen Plating Pass',
        description: 'Overhead heat-lamp chef pass counter for portioning and container sealing.',
        status: 'COMING_SOON',
        assetKey: 'hot_prep',
        localPos: [3.3, 0, 2.2],
        captureBox: [3.0, 2.2, 2.2],
      },
    ],
  },
  {
    id: 'retail',
    name: 'Retail Shop',
    summary: 'Gondola shelf restocking, checkout bagging counter, and apparel folding island.',
    status: 'ACTIVE',
    worldPos: [0, 0, -3.6],
    stations: [
      {
        id: 'shelf-gondola',
        sceneId: 'retail',
        name: 'Shelf Gondola Restock',
        description: 'Four-tier retail shelving unit stocked with aligned boxes and restock tote.',
        status: 'ACTIVE',
        assetKey: 'retail_gondola',
        localPos: [-3.3, 0, -1.7],
        captureBox: [3.1, 2.5, 2.1],
      },
      {
        id: 'retail-bagging',
        sceneId: 'retail',
        name: 'Retail Bagging Counter',
        description: 'Flatbed scanner counter, payment terminal pole, and structured retail bag.',
        status: 'ACTIVE',
        assetKey: 'retail_checkout',
        localPos: [3.3, 0, -1.7],
        captureBox: [3.2, 2.1, 2.3],
      },
      {
        id: 'apparel-table',
        sceneId: 'retail',
        name: 'Apparel Folding Island',
        description: 'Tiered boutique display table with folded stacks alongside a garment rail.',
        status: 'ACTIVE',
        assetKey: 'apparel_table',
        localPos: [-3.3, 0, 2.2],
        captureBox: [3.1, 2.1, 2.3],
      },
      {
        id: 'chilled-cooler',
        sceneId: 'retail',
        name: 'Glass-Door Beverage Cooler',
        description: 'Double-door upright cooler for door-handle and bottle grasp recordings.',
        status: 'COMING_SOON',
        assetKey: 'beverage_cooler',
        localPos: [3.3, 0, 2.2],
        captureBox: [2.9, 2.6, 2.1],
      },
    ],
  },
  {
    id: 'factory',
    name: 'Smart Factory',
    summary: 'Precision M3 screw fastening, roller conveyor tote sorting, and rack harness routing.',
    status: 'ACTIVE',
    worldPos: [8.2, 0, -3.6],
    stations: [
      {
        id: 'servo-cell',
        sceneId: 'factory',
        name: 'Precision M3 Assembly Cell',
        description: 'Industrial workbench with articulated robot arm, overhead gantry, and servo fixture.',
        status: 'ACTIVE',
        assetKey: 'factory_assembly',
        localPos: [-3.3, 0, -1.7],
        captureBox: [3.3, 2.4, 2.3],
      },
      {
        id: 'conveyor-sorting',
        sceneId: 'factory',
        name: 'Conveyor Tote Sorting',
        description: 'Roller conveyor frame, sensor bridge, and dual tote bins holding alloy housings.',
        status: 'ACTIVE',
        assetKey: 'factory_conveyor',
        localPos: [3.3, 0, -1.7],
        captureBox: [3.4, 2.1, 2.2],
      },
      {
        id: 'patch-rack',
        sceneId: 'factory',
        name: 'Control Rack & Harness Bay',
        description: 'Open-frame control cabinet with patch panels, cable guides, and harness bundles.',
        status: 'ACTIVE',
        assetKey: 'factory_rack',
        localPos: [-3.3, 0, 2.2],
        captureBox: [2.9, 2.6, 2.2],
      },
      {
        id: 'pcb-aoi-rig',
        sceneId: 'factory',
        name: 'Optical PCB Inspection Rig',
        description: 'Precision gantry optical inspection head over a clamped circuit board carrier.',
        status: 'COMING_SOON',
        assetKey: 'factory_aoi',
        localPos: [3.3, 0, 2.2],
        captureBox: [2.9, 2.3, 2.2],
      },
    ],
  },
  {
    id: 'home',
    name: 'Home & Laundry',
    summary: 'Domestic kitchen island cooktop, extractor hood, and laundry folding station.',
    status: 'COMING_SOON',
    worldPos: [-8.2, 0, 3.9],
    previewAssetKey: 'sector_home',
    captureBox: [6.0, 2.4, 4.8],
    stations: [],
  },
  {
    id: 'warehouse',
    name: 'Logistics Hub',
    summary: 'Multi-bay pallet racking, stacked cartons, and autonomous mobile robot deck.',
    status: 'COMING_SOON',
    worldPos: [0, 0, 3.9],
    previewAssetKey: 'sector_warehouse',
    captureBox: [6.0, 2.6, 4.8],
    stations: [],
  },
  {
    id: 'wetlab',
    name: 'Bio & Wet Lab',
    summary: 'Biosafety laminar hood, micropipette carousel, and benchtop micro-centrifuge.',
    status: 'COMING_SOON',
    worldPos: [8.2, 0, 3.9],
    previewAssetKey: 'sector_wetlab',
    captureBox: [6.0, 2.4, 4.8],
    stations: [],
  },
];

export function lookupStation(
  sectors: SceneSector[],
  sceneId: SceneId,
  stationId: string
): { sector: SceneSector; station: SceneStation } {
  const sector = sectors.find((s) => s.id === sceneId);
  if (!sector) {
    throw new Error(`Unknown sceneId: ${sceneId}`);
  }
  const station = sector.stations.find((st) => st.id === stationId);
  if (!station) {
    throw new Error(`Unknown stationId "${stationId}" in scene "${sceneId}"`);
  }
  return { sector, station };
}

export function formatStationLabel(
  sectors: SceneSector[],
  sceneId: SceneId,
  stationId: string
): string {
  const { sector, station } = lookupStation(sectors, sceneId, stationId);
  return `${sector.name} · ${station.name}`;
}

export function splitHudStep(raw: string): { num: string; text: string } {
  const match = raw.match(/^(\d{2})\s+(.*)$/);
  if (!match) {
    return { num: '•', text: raw };
  }
  return { num: match[1], text: match[2] };
}

export const BOUNTY_LIST: BountyTask[] = [
  {
    id: 'servo-screw',
    sceneId: 'factory',
    stationId: 'servo-cell',
    title: 'Fasten Precision M3 Screws',
    duration: '60s',
    payout: 8.0,
    slotsLeft: 18,
    thumbnail: '/scenes/night-deck/screw.jpg',
    hudSteps: ['01 Hold module steady', '02 Tighten M3 screw', '03 Say Done'],
  },
  {
    id: 'espresso-pour',
    sceneId: 'dining',
    stationId: 'espresso-bar',
    title: 'Tamp & Lock Espresso Portafilter',
    duration: '50s',
    payout: 7.5,
    slotsLeft: 24,
    thumbnail: '/scenes/night-deck/espresso.jpg',
    hudSteps: [
      '01 Hold portafilter on mat',
      '02 Tamp straight down',
      '03 Lock into grouphead & say Done',
    ],
  },
  {
    id: 'bin-picking',
    sceneId: 'factory',
    stationId: 'conveyor-sorting',
    title: 'Pick & Sort Machined Alloy Housings',
    duration: '55s',
    payout: 7.2,
    slotsLeft: 21,
    thumbnail: '/scenes/night-deck/factory-bin.jpg',
    hudSteps: [
      '01 Clear tangled bin view',
      '02 Grasp alloy housing cleanly',
      '03 Place in tray & say Done',
    ],
  },
  {
    id: 'pos-scan-checkout',
    sceneId: 'dining',
    stationId: 'pos-counter',
    title: 'Scan & Bag Takeaway Order at POS',
    duration: '45s',
    payout: 6.8,
    slotsLeft: 22,
    thumbnail: '/scenes/night-deck/pos-counter.jpg',
    hudSteps: [
      '01 Hold box barcode in view',
      '02 Trigger handheld scanner',
      '03 Set on pickup pad & say Done',
    ],
  },
  {
    id: 'shelf-restock',
    sceneId: 'retail',
    stationId: 'shelf-gondola',
    title: 'Restock & Face Retail Shelf Boxes',
    duration: '50s',
    payout: 6.2,
    slotsLeft: 29,
    thumbnail: '/scenes/night-deck/retail-shelf.jpg',
    hudSteps: [
      '01 Pick box from stock tote',
      '02 Slide flush to shelf rail',
      '03 Align neighbor edge & say Done',
    ],
  },
  {
    id: 'checkout-bagging',
    sceneId: 'retail',
    stationId: 'retail-bagging',
    title: 'Pack Boxed Goods into Structured Bag',
    duration: '40s',
    payout: 5.8,
    slotsLeft: 31,
    thumbnail: '/scenes/night-deck/retail-bag.jpg',
    hudSteps: [
      '01 Hold bag rim open',
      '02 Lower accessory box flat',
      '03 Dress bag handles & say Done',
    ],
  },
  {
    id: 'cable-harness',
    sceneId: 'factory',
    stationId: 'patch-rack',
    title: 'Route & Plug Braided Patch Cables',
    duration: '40s',
    payout: 5.6,
    slotsLeft: 41,
    thumbnail: '/scenes/night-deck/cable.jpg',
    hudSteps: [
      '01 Thread cable through ring',
      '02 Align connector keyway',
      '03 Click into port & say Done',
    ],
  },
  {
    id: 'cup-lid-seal',
    sceneId: 'dining',
    stationId: 'pos-counter',
    title: 'Snap-Lock Hot Beverage Lid & Sleeve',
    duration: '35s',
    payout: 5.4,
    slotsLeft: 34,
    thumbnail: '/scenes/night-deck/cup-lid.jpg',
    hudSteps: [
      '01 Brace cup base with left hand',
      '02 Press lid rim until click',
      '03 Verify seal & say Done',
    ],
  },
  {
    id: 'fold-jacket',
    sceneId: 'retail',
    stationId: 'apparel-table',
    title: 'Fold Long-Sleeve Technical Jacket',
    duration: '35s',
    payout: 4.8,
    slotsLeft: 64,
    thumbnail: '/scenes/night-deck/jacket.jpg',
    hudSteps: [
      '01 Smooth jacket flat on island',
      '02 Fold both sleeves inward',
      '03 Fold hem to collar & say Done',
    ],
  },
  {
    id: 'wash-dishes',
    sceneId: 'dining',
    stationId: 'dish-scullery',
    title: 'Wash & Rack Ceramic Dishes',
    duration: '45s',
    payout: 4.5,
    slotsLeft: 58,
    thumbnail: '/scenes/night-deck/dishes.jpg',
    hudSteps: [
      '01 Scrub & rinse plate in basin',
      '02 Shake excess water clear',
      '03 Slot upright in rack & say Done',
    ],
  },
];

export const INITIAL_SUBMISSIONS: TaskSubmission[] = [
  {
    id: 'rec-104',
    taskId: 'espresso-pour',
    sceneId: 'dining',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'dining', 'espresso-bar'),
    title: 'Tamp & Lock Espresso Portafilter',
    submittedAt: 'Today 20:15',
    payout: 7.5,
    dataStatus: 'READY',
    note: null,
    thumbnail: '/scenes/night-deck/espresso.jpg',
  },
  {
    id: 'rec-103',
    taskId: 'pos-scan-checkout',
    sceneId: 'dining',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'dining', 'pos-counter'),
    title: 'Scan & Bag Takeaway Order at POS',
    submittedAt: 'Today 19:40',
    payout: 6.8,
    dataStatus: 'READY',
    note: null,
    thumbnail: '/scenes/night-deck/pos-counter.jpg',
  },
  {
    id: 'rec-102',
    taskId: 'fold-jacket',
    sceneId: 'retail',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'retail', 'apparel-table'),
    title: 'Fold Long-Sleeve Technical Jacket',
    submittedAt: 'Yesterday 18:12',
    payout: 0,
    dataStatus: 'REJECTED',
    note: 'Hands left camera frame at 00:09 — re-record with both hands visible',
    thumbnail: '/scenes/night-deck/jacket.jpg',
  },
  {
    id: 'rec-101',
    taskId: 'wash-dishes',
    sceneId: 'dining',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'dining', 'dish-scullery'),
    title: 'Wash & Rack Ceramic Dishes',
    submittedAt: 'Yesterday 16:05',
    payout: 4.5,
    dataStatus: 'READY',
    note: null,
    thumbnail: '/scenes/night-deck/dishes.jpg',
  },
];
