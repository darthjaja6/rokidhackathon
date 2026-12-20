import type {
  AdminDimensionGap,
  BountyTask,
  SceneId,
  SceneLeaderboard,
  SceneSector,
  SceneStation,
  StepCheckResult,
  TaskSubmission,
  UserSession,
} from '../types';

export const INITIAL_USER: UserSession = {
  sessionId: '884a0000-0000-4000-8000-00000000884a',
  authMode: 'signed_out',
  glassesPaired: false,
  glassesDevice: '',
  pairingToken: 'RBDEMO01',
  activeSceneId: null,
  activeTaskId: null,
  lockedTaskPayout: null,
  targetStepIndices: [0, 1, 2],
};

export function computeFailedStepIndices(stepChecks: StepCheckResult[]): number[] {
  const failed: number[] = [];
  stepChecks.forEach((chk, idx) => {
    if (!chk.passed) failed.push(idx);
  });
  return failed.length > 0 ? failed : [0, 1, 2];
}

export function formatStepRangeLabel(indices: number[]): string {
  if (indices.length === 0 || indices.length === 3) return 'Steps 1–3';
  const labels = indices.map((i) => `${i + 1}`);
  if (labels.length === 1) return `Step ${labels[0]}`;
  if (indices.length === 2 && indices[1] === indices[0] + 1) {
    return `Steps ${labels[0]}–${labels[1]}`;
  }
  return `Steps ${labels.join(', ')}`;
}

export const PRIOR_WEEK_DAILY_EARNINGS: ReadonlyArray<{ day: string; amount: number }> = [
  { day: 'M', amount: 16.2 },
  { day: 'T', amount: 21.5 },
  { day: 'W', amount: 17.8 },
  { day: 'T', amount: 23.4 },
  { day: 'F', amount: 19.6 },
  { day: 'S', amount: 22.8 },
];

const orangeProps = ['Cutting Board', 'Knife', 'Orange', 'Plate'];

export const SCENE_SECTORS: SceneSector[] = [
  {
    id: 'home',
    name: 'Home Kitchen',
    summary: 'Countertop fruit slicing, vegetable prep, kettle pouring, and sink dish rinsing.',
    status: 'ACTIVE',
    featuredDemo: true,
    worldPos: [-8.2, 0, -3.6],
    setupPresets: [
      {
        id: 'orange-board',
        label: 'ORANGE COUNTER',
        photoUrl: '/scenes/night-deck/orange-setup.jpg',
        detectedProps: orangeProps,
      },
      {
        id: 'apple-board',
        label: 'APPLE COUNTER',
        photoUrl: '/scenes/night-deck/kitchen-setup.jpg',
        detectedProps: ['Cutting Board', 'Chef Knife', 'Red Apples', 'Ceramic Bowl'],
      },
      {
        id: 'kettle-sink',
        label: 'KETTLE & SINK',
        photoUrl: '/scenes/night-deck/kettle-pour.jpg',
        detectedProps: ['Electric Kettle', 'Ceramic Mug', 'Sink Basin', 'Ceramic Dishes'],
      },
    ],
    stations: [
      {
        id: 'kitchen-island',
        sceneId: 'home',
        name: 'Kitchen Cutting Island',
        description: 'Slate prep island with a walnut cutting board for slicing fruit and preparing vegetables.',
        status: 'ACTIVE',
        assetKey: 'kitchen_island',
        localPos: [-3.3, 0, -1.7],
        captureBox: [3.2, 2.1, 2.3],
      },
      {
        id: 'kitchen-stove',
        sceneId: 'home',
        name: 'Stovetop & Kettle Bar',
        description: 'Range hood cooktop paired with gooseneck electric kettle and ceramic mugs.',
        status: 'ACTIVE',
        assetKey: 'kitchen_stove',
        localPos: [3.3, 0, -1.7],
        captureBox: [3.1, 2.2, 2.2],
      },
      {
        id: 'kitchen-sink',
        sceneId: 'home',
        name: 'Kitchen Sink & Dish Bay',
        description: 'Double undermount stainless sink, gooseneck faucet, and slotted plate drying rack.',
        status: 'ACTIVE',
        assetKey: 'kitchen_sink',
        localPos: [-3.3, 0, 2.2],
        captureBox: [3.1, 2.0, 2.2],
      },
      {
        id: 'kitchen-laundry',
        sceneId: 'home',
        name: 'Utility & Laundry Nook',
        description: 'Twin front-load washer and dryer bay with folding slab.',
        status: 'COMING_SOON',
        assetKey: 'kitchen_laundry',
        localPos: [3.3, 0, 2.2],
        captureBox: [3.0, 2.1, 2.2],
      },
    ],
  },
  {
    id: 'dining',
    name: 'Dining & Counter',
    summary: 'POS counter checkout, commercial espresso bar, and table dish bussing.',
    status: 'ACTIVE',
    worldPos: [0, 0, -3.6],
    setupPresets: [
      {
        id: 'dining-counter',
        label: 'CAFÉ COUNTER',
        photoUrl: '/scenes/night-deck/pos-counter.jpg',
        detectedProps: [
          'POS Scanner',
          'Takeaway Box',
          'Espresso Machine',
          'Portafilter',
          'Beverage Cup',
          'Bussing Tub',
        ],
      },
    ],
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
    worldPos: [8.2, 0, -3.6],
    setupPresets: [
      {
        id: 'retail-floor',
        label: 'RETAIL AISLE',
        photoUrl: '/scenes/night-deck/retail-shelf.jpg',
        detectedProps: ['Shelf Gondola', 'Stock Boxes', 'Structured Bag', 'Technical Jacket'],
      },
    ],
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
    worldPos: [-8.2, 0, 3.9],
    setupPresets: [
      {
        id: 'factory-bench',
        label: 'ASSEMBLY CELL',
        photoUrl: '/scenes/night-deck/screw.jpg',
        detectedProps: ['Torque Driver', 'Servo Housing', 'Alloy Bins', 'Patch Cables'],
      },
    ],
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
    throw new Error(`Invalid HUD step format: "${raw}"`);
  }
  return { num: match[1], text: match[2] };
}

export function isTaskMatchedByProps(task: BountyTask, detectedProps: string[]): boolean {
  const norm = new Set(detectedProps.map((p) => p.toLowerCase()));
  return task.requiredProps.every((req) => norm.has(req.toLowerCase()));
}

export const BOUNTY_LIST: BountyTask[] = [
  {
    id: 'apple-slice',
    sceneId: 'home',
    stationId: 'kitchen-island',
    title: 'Slice an Orange',
    duration: '45s',
    payout: 8.5,
    slotsLeft: 16,
    thumbnail: '/scenes/night-deck/orange-slice.jpg',
    previewVideoUrl: '/videos/leader_kitchen_orange.mp4',
    requiredProps: orangeProps,
    hudSteps: [
      '01 Place the orange on the cutting board.',
      '02 Cut the orange into wedges.',
      '03 Arrange the orange wedges on the plate.',
    ],
    evalSpec: {
      passChecks: [
        '01 Orange placed on the cutting board',
        '02 Orange cut into wedges',
        '03 Wedges arranged on the plate',
      ],
      reworkChecks: [
        { label: '01 Orange placed on the cutting board', passed: true },
        { label: '02 Orange cut into wedges', passed: false },
        { label: '03 Wedges arranged on the plate', passed: false },
      ],
      reworkNote:
        'Re-record steps 02–03. Keep the orange in view as you cut it into wedges, then arrange them on the plate.',
    },
  },
  {
    id: 'servo-screw',
    sceneId: 'factory',
    stationId: 'servo-cell',
    title: 'Fasten Precision M3 Screws',
    duration: '60s',
    payout: 8.0,
    slotsLeft: 18,
    thumbnail: '/scenes/night-deck/screw.jpg',
    previewVideoUrl: '/videos/leader_factory_screw.mp4',
    requiredProps: ['Torque Driver', 'Servo Housing'],
    hudSteps: ['01 Hold module steady', '02 Tighten M3 screw', '03 Release driver cleanly'],
    evalSpec: {
      passChecks: ['01 Module held steady', '02 M3 fastener seated', '03 Clear release'],
      reworkChecks: [
        { label: '01 Module held steady', passed: true },
        { label: '02 M3 fastener seated', passed: false },
        { label: '03 Clear release', passed: true },
      ],
      reworkNote: 'Step 02 needs rework: driver slipped off screw head. Keep fastener centered in view.',
    },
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
    previewVideoUrl: '/videos/leader_dining_espresso.mp4',
    requiredProps: ['Espresso Machine', 'Portafilter'],
    hudSteps: [
      '01 Hold portafilter on mat',
      '02 Tamp straight down',
      '03 Lock into grouphead',
    ],
    evalSpec: {
      passChecks: ['01 Portafilter braced', '02 Level vertical tamp', '03 Grouphead lock'],
      reworkChecks: [
        { label: '01 Portafilter braced', passed: true },
        { label: '02 Level vertical tamp', passed: true },
        { label: '03 Grouphead lock', passed: false },
      ],
      reworkNote: 'Step 03 needs rework: clip ended before portafilter locked into grouphead.',
    },
  },
  {
    id: 'carrot-dice',
    sceneId: 'home',
    stationId: 'kitchen-island',
    title: 'Peel & Dice Carrots on Board',
    duration: '50s',
    payout: 7.2,
    slotsLeft: 20,
    thumbnail: '/scenes/night-deck/carrot-dice.jpg',
    requiredProps: ['Cutting Board', 'Chef Knife', 'Carrots', 'Ceramic Bowl'],
    hudSteps: [
      '01 Brace peeled carrot on board',
      '02 Slice uniform rounds smoothly',
      '03 Gather rounds into bowl',
    ],
    evalSpec: {
      passChecks: ['01 Steady carrot hold', '02 Even round cuts', '03 Gathered into bowl'],
      reworkChecks: [
        { label: '01 Steady carrot hold', passed: true },
        { label: '02 Even round cuts', passed: false },
        { label: '03 Gathered into bowl', passed: true },
      ],
      reworkNote: 'Step 02 needs rework: hands drifted out of frame mid-cut.',
    },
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
    requiredProps: ['Alloy Bins'],
    hudSteps: [
      '01 Clear tangled bin view',
      '02 Grasp alloy housing cleanly',
      '03 Place in output tray',
    ],
    evalSpec: {
      passChecks: ['01 Bin view clear', '02 Clean part grasp', '03 Placed in output tray'],
      reworkChecks: [
        { label: '01 Bin view clear', passed: true },
        { label: '02 Clean part grasp', passed: false },
        { label: '03 Placed in output tray', passed: false },
      ],
      reworkNote: 'Step 02 needs rework: part slipped during grasp.',
    },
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
    requiredProps: ['POS Scanner', 'Takeaway Box'],
    hudSteps: [
      '01 Hold box barcode in view',
      '02 Trigger handheld scanner',
      '03 Set on pickup pad',
    ],
    evalSpec: {
      passChecks: ['01 Barcode visible', '02 Scanner beep captured', '03 Placed on pickup pad'],
      reworkChecks: [
        { label: '01 Barcode visible', passed: true },
        { label: '02 Scanner beep captured', passed: false },
        { label: '03 Placed on pickup pad', passed: true },
      ],
      reworkNote: 'Step 02 needs rework: barcode occluded during scan.',
    },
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
    previewVideoUrl: '/videos/leader_retail_shelf.mp4',
    requiredProps: ['Shelf Gondola', 'Stock Boxes'],
    hudSteps: [
      '01 Pick box from stock tote',
      '02 Slide flush to shelf rail',
      '03 Align neighbor edge',
    ],
    evalSpec: {
      passChecks: ['01 Picked from tote', '02 Flush to front rail', '03 Aligned with neighbor'],
      reworkChecks: [
        { label: '01 Picked from tote', passed: true },
        { label: '02 Flush to front rail', passed: true },
        { label: '03 Aligned with neighbor', passed: false },
      ],
      reworkNote: 'Step 03 needs rework: box left angled on shelf.',
    },
  },
  {
    id: 'apple-transfer',
    sceneId: 'home',
    stationId: 'kitchen-island',
    title: 'Transfer Sliced Fruit & Tidy Board',
    duration: '30s',
    payout: 5.8,
    slotsLeft: 26,
    thumbnail: '/scenes/night-deck/apple-bowl.jpg',
    requiredProps: ['Cutting Board', 'Red Apples', 'Ceramic Bowl'],
    hudSteps: [
      '01 Park knife flat along board edge',
      '02 Lift sliced apple wedges into bowl',
      '03 Wipe board clean',
    ],
    evalSpec: {
      passChecks: ['01 Knife parked safely', '02 Wedges placed in bowl', '03 Board wiped clear'],
      reworkChecks: [
        { label: '01 Knife parked safely', passed: false },
        { label: '02 Wedges placed in bowl', passed: true },
        { label: '03 Board wiped clear', passed: true },
      ],
      reworkNote: 'Step 01 needs rework: park knife flat on board edge before transferring fruit.',
    },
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
    requiredProps: ['Structured Bag', 'Stock Boxes'],
    hudSteps: [
      '01 Hold bag rim open',
      '02 Lower accessory box flat',
      '03 Dress bag handles upright',
    ],
    evalSpec: {
      passChecks: ['01 Bag rim open', '02 Box seated flat', '03 Handles dressed'],
      reworkChecks: [
        { label: '01 Bag rim open', passed: true },
        { label: '02 Box seated flat', passed: false },
        { label: '03 Handles dressed', passed: true },
      ],
      reworkNote: 'Step 02 needs rework: box tilted inside bag.',
    },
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
    requiredProps: ['Patch Cables'],
    hudSteps: [
      '01 Thread cable through ring',
      '02 Align connector keyway',
      '03 Click firmly into port',
    ],
    evalSpec: {
      passChecks: ['01 Routed through D-ring', '02 Keyway aligned', '03 Latched into port'],
      reworkChecks: [
        { label: '01 Routed through D-ring', passed: true },
        { label: '02 Keyway aligned', passed: true },
        { label: '03 Latched into port', passed: false },
      ],
      reworkNote: 'Step 03 needs rework: connector not fully seated.',
    },
  },
  {
    id: 'kettle-pour',
    sceneId: 'home',
    stationId: 'kitchen-stove',
    title: 'Pour Boiled Kettle into Ceramic Mug',
    duration: '35s',
    payout: 5.5,
    slotsLeft: 32,
    thumbnail: '/scenes/night-deck/kettle-pour.jpg',
    requiredProps: ['Electric Kettle', 'Ceramic Mug'],
    hudSteps: [
      '01 Steady ceramic mug on coaster',
      '02 Pour kettle spout smoothly to fill line',
      '03 Return kettle to base',
    ],
    evalSpec: {
      passChecks: ['01 Mug steadied', '02 Controlled pour stream', '03 Kettle docked'],
      reworkChecks: [
        { label: '01 Mug steadied', passed: true },
        { label: '02 Controlled pour stream', passed: true },
        { label: '03 Kettle docked', passed: false },
      ],
      reworkNote: 'Step 03 needs rework: show kettle placed back on base before stopping.',
    },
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
    requiredProps: ['Beverage Cup'],
    hudSteps: [
      '01 Brace cup base with left hand',
      '02 Press lid rim until click',
      '03 Verify full rim seal',
    ],
    evalSpec: {
      passChecks: ['01 Cup braced', '02 Full rim snap', '03 Seal verified'],
      reworkChecks: [
        { label: '01 Cup braced', passed: true },
        { label: '02 Full rim snap', passed: false },
        { label: '03 Seal verified', passed: false },
      ],
      reworkNote: 'Step 02 needs rework: rear edge of lid remained popped up.',
    },
  },
  {
    id: 'kitchen-dishes',
    sceneId: 'home',
    stationId: 'kitchen-sink',
    title: 'Rinse & Rack Ceramic Kitchen Plates',
    duration: '45s',
    payout: 4.8,
    slotsLeft: 44,
    thumbnail: '/scenes/night-deck/dishes.jpg',
    requiredProps: ['Sink Basin', 'Ceramic Dishes'],
    hudSteps: [
      '01 Scrub & rinse plate under tap',
      '02 Shake excess water clear',
      '03 Slot upright in drying rack',
    ],
    evalSpec: {
      passChecks: ['01 Full rinse under tap', '02 Water shaken clear', '03 Slotted upright in rack'],
      reworkChecks: [
        { label: '01 Full rinse under tap', passed: true },
        { label: '02 Water shaken clear', passed: true },
        { label: '03 Slotted upright in rack', passed: false },
      ],
      reworkNote: 'Step 03 needs rework: keep rack placement inside camera view.',
    },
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
    requiredProps: ['Technical Jacket'],
    hudSteps: [
      '01 Smooth jacket flat on island',
      '02 Fold both sleeves inward',
      '03 Fold hem cleanly to collar',
    ],
    evalSpec: {
      passChecks: ['01 Laid flat', '02 Both sleeves folded', '03 Clean hem-to-collar fold'],
      reworkChecks: [
        { label: '01 Laid flat', passed: true },
        { label: '02 Both sleeves folded', passed: false },
        { label: '03 Clean hem-to-collar fold', passed: false },
      ],
      reworkNote: 'Step 02 needs rework: hands left frame at 00:09 while folding left sleeve.',
    },
  },
  {
    id: 'bussing-dishes',
    sceneId: 'dining',
    stationId: 'dish-scullery',
    title: 'Clear & Stack Café Plates in Rinse Bay',
    duration: '40s',
    payout: 4.6,
    slotsLeft: 38,
    thumbnail: '/scenes/night-deck/dishes.jpg',
    requiredProps: ['Bussing Tub'],
    hudSteps: [
      '01 Lift plate from bussing tub',
      '02 Rinse clear under scullery tap',
      '03 Slot upright in drying rack',
    ],
    evalSpec: {
      passChecks: ['01 Lifted from tub', '02 Rinsed under tap', '03 Slotted upright in rack'],
      reworkChecks: [
        { label: '01 Lifted from tub', passed: true },
        { label: '02 Rinsed under tap', passed: true },
        { label: '03 Slotted upright in rack', passed: false },
      ],
      reworkNote: 'Step 03 needs rework: keep plate rack placement centered in camera frame.',
    },
  },
];

export const INITIAL_SUBMISSIONS: TaskSubmission[] = [
  {
    id: 'rec-105',
    taskId: 'apple-slice',
    sceneId: 'home',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'home', 'kitchen-island'),
    title: 'Slice an Orange',
    submittedAt: 'Today 21:10',
    lockedPayout: 8.5,
    payout: 0,
    dataStatus: 'NEEDS_REWORK',
    score: 58,
    stepChecks: [
      { label: '01 Orange placed on the cutting board', passed: true },
      { label: '02 Orange cut into wedges', passed: false },
      { label: '03 Wedges arranged on the plate', passed: false },
    ],
    note: 'Redo steps 2–3. Keep both hands in view while cutting the orange and placing wedges on the plate.',
    thumbnail: '/scenes/night-deck/orange-slice.jpg',
    lerobotStatus: 'HELD',
  },
  {
    id: 'rec-104',
    taskId: 'espresso-pour',
    sceneId: 'dining',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'dining', 'espresso-bar'),
    title: 'Tamp & Lock Espresso Portafilter',
    submittedAt: 'Today 20:15',
    lockedPayout: 7.5,
    payout: 7.5,
    dataStatus: 'READY',
    score: 97,
    stepChecks: [
      { label: '01 Portafilter braced', passed: true },
      { label: '02 Level vertical tamp', passed: true },
      { label: '03 Grouphead lock', passed: true },
    ],
    note: null,
    thumbnail: '/scenes/night-deck/espresso.jpg',
    lerobotStatus: 'EXPORTED',
    videoUrl: '/videos/leader_dining_espresso.mp4',
  },
  {
    id: 'rec-103',
    taskId: 'pos-scan-checkout',
    sceneId: 'dining',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'dining', 'pos-counter'),
    title: 'Scan & Bag Takeaway Order at POS',
    submittedAt: 'Today 19:40',
    lockedPayout: 6.8,
    payout: 6.8,
    dataStatus: 'READY',
    score: 95,
    stepChecks: [
      { label: '01 Barcode visible', passed: true },
      { label: '02 Scanner beep captured', passed: true },
      { label: '03 Placed on pickup pad', passed: true },
    ],
    note: null,
    thumbnail: '/scenes/night-deck/pos-counter.jpg',
    lerobotStatus: 'EXPORTED',
  },
  {
    id: 'rec-101',
    taskId: 'kitchen-dishes',
    sceneId: 'home',
    stationLabel: formatStationLabel(SCENE_SECTORS, 'home', 'kitchen-sink'),
    title: 'Rinse & Rack Ceramic Kitchen Plates',
    submittedAt: 'Yesterday 18:05',
    lockedPayout: 4.8,
    payout: 4.8,
    dataStatus: 'READY',
    score: 94,
    stepChecks: [
      { label: '01 Full rinse under tap', passed: true },
      { label: '02 Water shaken clear', passed: true },
      { label: '03 Slotted upright in rack', passed: true },
    ],
    note: null,
    thumbnail: '/scenes/night-deck/dishes.jpg',
    lerobotStatus: 'EXPORTED',
  },
];

export const SCENE_LEADERBOARDS: SceneLeaderboard[] = [
  {
    sceneId: 'home',
    regionLabel: 'Home Kitchen',
    exampleTitle: 'Slice an Orange',
    exampleHandle: 'chloe.chen',
    exampleQualityPct: 99,
    exampleVideoUrl: '/videos/leader_kitchen_orange.mp4',
    examplePosterUrl: '/scenes/night-deck/orange-slice.jpg',
    leaders: [
      {
        rank: 1,
        handle: 'chloe.chen',
        city: 'Austin, TX',
        clipsCount: 42,
        avgQualityPct: 98,
        earned: 284.5,
      },
      {
        rank: 2,
        handle: 'marcus.lin',
        city: 'Columbus, OH',
        clipsCount: 38,
        avgQualityPct: 96,
        earned: 251.2,
      },
      {
        rank: 3,
        handle: 'hana.sato',
        city: 'Portland, OR',
        clipsCount: 31,
        avgQualityPct: 95,
        earned: 219.8,
      },
      {
        rank: 4,
        handle: 'devon.k',
        city: 'Detroit, MI',
        clipsCount: 24,
        avgQualityPct: 94,
        earned: 148.9,
      },
    ],
  },
  {
    sceneId: 'dining',
    regionLabel: 'Dining & Counter',
    exampleTitle: 'Tamp & Lock Espresso Portafilter',
    exampleHandle: 'liam.zhou',
    exampleQualityPct: 98,
    exampleVideoUrl: '/videos/leader_dining_espresso.mp4',
    examplePosterUrl: '/scenes/night-deck/espresso.jpg',
    leaders: [
      {
        rank: 1,
        handle: 'liam.zhou',
        city: 'Chicago, IL',
        clipsCount: 54,
        avgQualityPct: 98,
        earned: 392.0,
      },
      {
        rank: 2,
        handle: 'nina.park',
        city: 'Phoenix, AZ',
        clipsCount: 46,
        avgQualityPct: 96,
        earned: 312.8,
      },
      {
        rank: 3,
        handle: 'alex.rivera',
        city: 'Dallas, TX',
        clipsCount: 39,
        avgQualityPct: 95,
        earned: 241.5,
      },
      {
        rank: 4,
        handle: 'chloe.chen',
        city: 'Austin, TX',
        clipsCount: 28,
        avgQualityPct: 94,
        earned: 198.2,
      },
    ],
  },
  {
    sceneId: 'retail',
    regionLabel: 'Retail Shop',
    exampleTitle: 'Restock & Face Retail Shelf Boxes',
    exampleHandle: 'sofia.m',
    exampleQualityPct: 97,
    exampleVideoUrl: '/videos/leader_retail_shelf.mp4',
    examplePosterUrl: '/scenes/night-deck/retail-shelf.jpg',
    leaders: [
      {
        rank: 1,
        handle: 'sofia.m',
        city: 'Atlanta, GA',
        clipsCount: 49,
        avgQualityPct: 97,
        earned: 303.8,
      },
      {
        rank: 2,
        handle: 'ethan.wu',
        city: 'Tampa, FL',
        clipsCount: 41,
        avgQualityPct: 95,
        earned: 237.8,
      },
      {
        rank: 3,
        handle: 'maya.tan',
        city: 'Denver, CO',
        clipsCount: 35,
        avgQualityPct: 94,
        earned: 189.0,
      },
      {
        rank: 4,
        handle: 'rosa.diaz',
        city: 'Fresno, CA',
        clipsCount: 26,
        avgQualityPct: 93,
        earned: 152.4,
      },
    ],
  },
  {
    sceneId: 'factory',
    regionLabel: 'Smart Factory',
    exampleTitle: 'Fasten Precision M3 Screws',
    exampleHandle: 'kenji.t',
    exampleQualityPct: 99,
    exampleVideoUrl: '/videos/leader_factory_screw.mp4',
    examplePosterUrl: '/scenes/night-deck/screw.jpg',
    leaders: [
      {
        rank: 1,
        handle: 'kenji.t',
        city: 'San Jose, CA',
        clipsCount: 61,
        avgQualityPct: 99,
        earned: 472.0,
      },
      {
        rank: 2,
        handle: 'olivia.g',
        city: 'Pittsburgh, PA',
        clipsCount: 48,
        avgQualityPct: 97,
        earned: 345.6,
      },
      {
        rank: 3,
        handle: 'noah.shen',
        city: 'Raleigh, NC',
        clipsCount: 37,
        avgQualityPct: 95,
        earned: 229.4,
      },
      {
        rank: 4,
        handle: 'sam.patel',
        city: 'Cleveland, OH',
        clipsCount: 29,
        avgQualityPct: 94,
        earned: 184.0,
      },
    ],
  },
];

export const ADMIN_DIMENSION_GAPS: AdminDimensionGap[] = [
  {
    id: 'dim-tool-slicing',
    axisCode: 'MANIPULATION PRIMITIVE · 01',
    dimensionName: 'Tool-Mediated Severing & Asymmetric Bimanual Hold',
    scaleSpec: 'Organic deformable solids (6–10 cm) · Knife force coupling + claw stabilization',
    collected: 320,
    target: 1000,
    mappedTaskIds: ['apple-slice', 'carrot-dice', 'apple-transfer'],
  },
  {
    id: 'dim-deformable-pack',
    axisCode: 'OBJECT COMPLIANCE · 02',
    dimensionName: 'Compliant Fabric Folding & Structured Bag Packing',
    scaleSpec: 'Non-rigid garments & open-rim containers (20–45 cm) · Self-occlusion recovery',
    collected: 480,
    target: 1000,
    mappedTaskIds: ['fold-jacket', 'checkout-bagging', 'pos-scan-checkout'],
  },
  {
    id: 'dim-fine-fastener',
    axisCode: 'CONTACT TOLERANCE · 03',
    dimensionName: 'Sub-5mm Threaded Fastening & Keyed Port Insertion',
    scaleSpec: 'Rigid alloy / braided connectors (< 5 mm tolerance) · Fine wrist rotation',
    collected: 610,
    target: 1000,
    mappedTaskIds: ['servo-screw', 'cable-harness', 'bin-picking'],
  },
  {
    id: 'dim-liquid-vessel',
    axisCode: 'FLUID & BAYONET KINEMATICS · 04',
    dimensionName: 'Continuous Spout Pouring & Pressurized Rim Sealing',
    scaleSpec: 'Dynamic center-of-mass vessels · Tilt trajectory + snap-fit termination',
    collected: 760,
    target: 1000,
    mappedTaskIds: ['kettle-pour', 'espresso-pour', 'cup-lid-seal'],
  },
];
