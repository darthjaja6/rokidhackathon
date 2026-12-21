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
        detectedProps: ['Cutting Board', 'Knife', 'Apples', 'Bowl'],
      },
      {
        id: 'kettle-sink',
        label: 'KETTLE & SINK',
        photoUrl: '/scenes/night-deck/kettle-pour.jpg',
        detectedProps: ['Kettle', 'Mug', 'Kitchen Sink', 'Plates', 'Drying Rack'],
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
          'Barcode Scanner',
          'Takeout Box',
          'Espresso Machine',
          'Filter Handle',
          'Coffee Cup',
          'Cup Lid',
          'Dish Tub',
          'Plates',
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
        detectedProps: ['Store Shelf', 'Product Boxes', 'Shopping Bag', 'Long-Sleeve Jacket'],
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
        detectedProps: ['Screwdriver', 'Metal Part', 'Parts Bin', 'Sorting Tray', 'Network Cable'],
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
        'Redo steps 2–3. Keep both hands in view while cutting the orange and placing wedges on the plate.',
    },
  },
  {
    id: 'servo-screw',
    sceneId: 'factory',
    stationId: 'servo-cell',
    title: 'Tighten Small Screws on Metal Part',
    duration: '60s',
    payout: 8.0,
    slotsLeft: 18,
    thumbnail: '/scenes/night-deck/screw.jpg',
    previewVideoUrl: '/videos/leader_factory_screw.mp4',
    requiredProps: ['Screwdriver', 'Metal Part'],
    hudSteps: [
      '01 Hold the metal part steady on the bench.',
      '02 Tighten the screw until snug.',
      '03 Lift the screwdriver clear.',
    ],
    evalSpec: {
      passChecks: [
        '01 Metal part held steady',
        '02 Screw tightened snug',
        '03 Screwdriver lifted clear',
      ],
      reworkChecks: [
        { label: '01 Metal part held steady', passed: true },
        { label: '02 Screw tightened snug', passed: false },
        { label: '03 Screwdriver lifted clear', passed: true },
      ],
      reworkNote:
        'Redo step 2. The screwdriver slipped off the screw head—keep the screw centered in view.',
    },
  },
  {
    id: 'espresso-pour',
    sceneId: 'dining',
    stationId: 'espresso-bar',
    title: 'Press & Lock Espresso Handle',
    duration: '50s',
    payout: 7.5,
    slotsLeft: 24,
    thumbnail: '/scenes/night-deck/espresso.jpg',
    previewVideoUrl: '/videos/leader_dining_espresso.mp4',
    requiredProps: ['Espresso Machine', 'Filter Handle'],
    hudSteps: [
      '01 Rest the filter handle flat on the mat.',
      '02 Press the coffee grounds straight down.',
      '03 Twist the handle firmly into the machine.',
    ],
    evalSpec: {
      passChecks: [
        '01 Handle held flat on mat',
        '02 Coffee pressed down level',
        '03 Handle locked into machine',
      ],
      reworkChecks: [
        { label: '01 Handle held flat on mat', passed: true },
        { label: '02 Coffee pressed down level', passed: true },
        { label: '03 Handle locked into machine', passed: false },
      ],
      reworkNote:
        'Redo step 3. Keep recording until the handle locks all the way into the espresso machine.',
    },
  },
  {
    id: 'carrot-dice',
    sceneId: 'home',
    stationId: 'kitchen-island',
    title: 'Slice Carrots into a Bowl',
    duration: '50s',
    payout: 7.2,
    slotsLeft: 20,
    thumbnail: '/scenes/night-deck/carrot-dice.jpg',
    requiredProps: ['Cutting Board', 'Knife', 'Carrots', 'Bowl'],
    hudSteps: [
      '01 Hold a peeled carrot steady on the board.',
      '02 Cut even round slices.',
      '03 Scoop the carrot slices into the bowl.',
    ],
    evalSpec: {
      passChecks: [
        '01 Carrot held steady on board',
        '02 Cut into even round slices',
        '03 Slices placed in the bowl',
      ],
      reworkChecks: [
        { label: '01 Carrot held steady on board', passed: true },
        { label: '02 Cut into even round slices', passed: false },
        { label: '03 Slices placed in the bowl', passed: true },
      ],
      reworkNote: 'Redo step 2. Keep both hands inside the camera view while slicing the carrot.',
    },
  },
  {
    id: 'bin-picking',
    sceneId: 'factory',
    stationId: 'conveyor-sorting',
    title: 'Pick & Sort Metal Parts into Tray',
    duration: '55s',
    payout: 7.2,
    slotsLeft: 21,
    thumbnail: '/scenes/night-deck/factory-bin.jpg',
    requiredProps: ['Parts Bin', 'Sorting Tray'],
    hudSteps: [
      '01 Look clearly into the parts bin.',
      '02 Pick up one metal part cleanly.',
      '03 Place the part flat in the sorting tray.',
    ],
    evalSpec: {
      passChecks: [
        '01 Clear view into parts bin',
        '02 Clean grip on one part',
        '03 Part placed flat in tray',
      ],
      reworkChecks: [
        { label: '01 Clear view into parts bin', passed: true },
        { label: '02 Clean grip on one part', passed: false },
        { label: '03 Part placed flat in tray', passed: false },
      ],
      reworkNote:
        'Redo steps 2–3. Grip one part firmly without slipping and set it flat in the sorting tray.',
    },
  },
  {
    id: 'pos-scan-checkout',
    sceneId: 'dining',
    stationId: 'pos-counter',
    title: 'Scan Takeout Box at Counter',
    duration: '45s',
    payout: 6.8,
    slotsLeft: 22,
    thumbnail: '/scenes/night-deck/pos-counter.jpg',
    requiredProps: ['Barcode Scanner', 'Takeout Box'],
    hudSteps: [
      '01 Hold the box so the barcode faces up.',
      '02 Scan the barcode until it beeps.',
      '03 Set the box down on the counter.',
    ],
    evalSpec: {
      passChecks: [
        '01 Barcode clearly visible',
        '02 Scanner beeped cleanly',
        '03 Box set down on counter',
      ],
      reworkChecks: [
        { label: '01 Barcode clearly visible', passed: true },
        { label: '02 Scanner beeped cleanly', passed: false },
        { label: '03 Box set down on counter', passed: true },
      ],
      reworkNote: 'Redo step 2. Your hand covered the barcode while scanning.',
    },
  },
  {
    id: 'shelf-restock',
    sceneId: 'retail',
    stationId: 'shelf-gondola',
    title: 'Restock & Line Up Boxes on Shelf',
    duration: '50s',
    payout: 6.2,
    slotsLeft: 29,
    thumbnail: '/scenes/night-deck/retail-shelf.jpg',
    previewVideoUrl: '/videos/leader_retail_shelf.mp4',
    requiredProps: ['Store Shelf', 'Product Boxes'],
    hudSteps: [
      '01 Pick up a box from the crate.',
      '02 Slide the box up to the front edge of the shelf.',
      '03 Line it up straight beside the next box.',
    ],
    evalSpec: {
      passChecks: [
        '01 Box picked from crate',
        '02 Aligned to front shelf edge',
        '03 Straight beside neighbor box',
      ],
      reworkChecks: [
        { label: '01 Box picked from crate', passed: true },
        { label: '02 Aligned to front shelf edge', passed: true },
        { label: '03 Straight beside neighbor box', passed: false },
      ],
      reworkNote: 'Redo step 3. Straighten the box so it lines up neatly with the one next to it.',
    },
  },
  {
    id: 'apple-transfer',
    sceneId: 'home',
    stationId: 'kitchen-island',
    title: 'Move Sliced Apples to Bowl & Wipe Board',
    duration: '30s',
    payout: 5.8,
    slotsLeft: 26,
    thumbnail: '/scenes/night-deck/apple-bowl.jpg',
    requiredProps: ['Cutting Board', 'Apples', 'Bowl'],
    hudSteps: [
      '01 Set the knife flat along the edge of the board.',
      '02 Move the apple slices into the bowl.',
      '03 Wipe the cutting board clean.',
    ],
    evalSpec: {
      passChecks: [
        '01 Knife set safely aside',
        '02 Apple slices moved to bowl',
        '03 Cutting board wiped clean',
      ],
      reworkChecks: [
        { label: '01 Knife set safely aside', passed: false },
        { label: '02 Apple slices moved to bowl', passed: true },
        { label: '03 Cutting board wiped clean', passed: true },
      ],
      reworkNote:
        'Redo step 1. Rest the knife flat on the side of the board before picking up the apple slices.',
    },
  },
  {
    id: 'checkout-bagging',
    sceneId: 'retail',
    stationId: 'retail-bagging',
    title: 'Pack Boxes into a Shopping Bag',
    duration: '40s',
    payout: 5.8,
    slotsLeft: 31,
    thumbnail: '/scenes/night-deck/retail-bag.jpg',
    requiredProps: ['Shopping Bag', 'Product Boxes'],
    hudSteps: [
      '01 Hold the shopping bag wide open.',
      '02 Lower the box flat to the bottom.',
      '03 Stand both bag handles upright.',
    ],
    evalSpec: {
      passChecks: [
        '01 Bag held wide open',
        '02 Box placed flat at bottom',
        '03 Bag handles standing upright',
      ],
      reworkChecks: [
        { label: '01 Bag held wide open', passed: true },
        { label: '02 Box placed flat at bottom', passed: false },
        { label: '03 Bag handles standing upright', passed: true },
      ],
      reworkNote: 'Redo step 2. Set the box flat on the bottom of the bag instead of tilted.',
    },
  },
  {
    id: 'cable-harness',
    sceneId: 'factory',
    stationId: 'patch-rack',
    title: 'Guide & Plug Network Cable into Rack',
    duration: '40s',
    payout: 5.6,
    slotsLeft: 41,
    thumbnail: '/scenes/night-deck/cable.jpg',
    requiredProps: ['Network Cable'],
    hudSteps: [
      '01 Guide the cable through the holder ring.',
      '02 Line the plug clip up with the socket.',
      '03 Push the plug in until it clicks.',
    ],
    evalSpec: {
      passChecks: [
        '01 Cable guided through ring',
        '02 Plug lined up with socket',
        '03 Clicked firmly into port',
      ],
      reworkChecks: [
        { label: '01 Cable guided through ring', passed: true },
        { label: '02 Plug lined up with socket', passed: true },
        { label: '03 Clicked firmly into port', passed: false },
      ],
      reworkNote: 'Redo step 3. Push the cable plug all the way in until the clip clicks.',
    },
  },
  {
    id: 'kettle-pour',
    sceneId: 'home',
    stationId: 'kitchen-stove',
    title: 'Pour Water from Kettle into Mug',
    duration: '35s',
    payout: 5.5,
    slotsLeft: 32,
    thumbnail: '/scenes/night-deck/kettle-pour.jpg',
    requiredProps: ['Kettle', 'Mug'],
    hudSteps: [
      '01 Set the mug steady on the counter.',
      '02 Pour water smoothly into the mug.',
      '03 Set the kettle back on its base.',
    ],
    evalSpec: {
      passChecks: [
        '01 Mug resting steady',
        '02 Smooth pour without spills',
        '03 Kettle placed back on base',
      ],
      reworkChecks: [
        { label: '01 Mug resting steady', passed: true },
        { label: '02 Smooth pour without spills', passed: true },
        { label: '03 Kettle placed back on base', passed: false },
      ],
      reworkNote: 'Redo step 3. Keep recording until the kettle is placed back on its base.',
    },
  },
  {
    id: 'cup-lid-seal',
    sceneId: 'dining',
    stationId: 'pos-counter',
    title: 'Press Lid Firmly onto Coffee Cup',
    duration: '35s',
    payout: 5.4,
    slotsLeft: 34,
    thumbnail: '/scenes/night-deck/cup-lid.jpg',
    requiredProps: ['Coffee Cup', 'Cup Lid'],
    hudSteps: [
      '01 Hold the bottom of the cup steady.',
      '02 Press the lid rim down until it snaps.',
      '03 Check all around the rim for gaps.',
    ],
    evalSpec: {
      passChecks: [
        '01 Cup held steady on counter',
        '02 Lid snapped all around rim',
        '03 Full rim checked for gaps',
      ],
      reworkChecks: [
        { label: '01 Cup held steady on counter', passed: true },
        { label: '02 Lid snapped all around rim', passed: false },
        { label: '03 Full rim checked for gaps', passed: false },
      ],
      reworkNote:
        'Redo steps 2–3. Press the back edge of the lid all the way down so it seals tightly.',
    },
  },
  {
    id: 'kitchen-dishes',
    sceneId: 'home',
    stationId: 'kitchen-sink',
    title: 'Rinse Plates & Place in Drying Rack',
    duration: '45s',
    payout: 4.8,
    slotsLeft: 44,
    thumbnail: '/scenes/night-deck/dishes.jpg',
    requiredProps: ['Kitchen Sink', 'Plates', 'Drying Rack'],
    hudSteps: [
      '01 Rinse both sides of the plate under running water.',
      '02 Let extra water drip off into the sink.',
      '03 Stand the plate upright in the drying rack.',
    ],
    evalSpec: {
      passChecks: [
        '01 Plate rinsed clean under tap',
        '02 Extra water dripped off',
        '03 Plate stood upright in rack',
      ],
      reworkChecks: [
        { label: '01 Plate rinsed clean under tap', passed: true },
        { label: '02 Extra water dripped off', passed: true },
        { label: '03 Plate stood upright in rack', passed: false },
      ],
      reworkNote: 'Redo step 3. Look toward the drying rack as you place the plate in its slot.',
    },
  },
  {
    id: 'fold-jacket',
    sceneId: 'retail',
    stationId: 'apparel-table',
    title: 'Fold a Long-Sleeve Jacket',
    duration: '35s',
    payout: 4.8,
    slotsLeft: 64,
    thumbnail: '/scenes/night-deck/jacket.jpg',
    requiredProps: ['Long-Sleeve Jacket'],
    hudSteps: [
      '01 Lay the jacket flat and smooth on the table.',
      '02 Fold both sleeves neatly across the chest.',
      '03 Fold the bottom hem up to the collar.',
    ],
    evalSpec: {
      passChecks: [
        '01 Jacket laid flat on table',
        '02 Both sleeves folded inward',
        '03 Bottom folded neatly to collar',
      ],
      reworkChecks: [
        { label: '01 Jacket laid flat on table', passed: true },
        { label: '02 Both sleeves folded inward', passed: false },
        { label: '03 Bottom folded neatly to collar', passed: false },
      ],
      reworkNote:
        'Redo steps 2–3. Keep both hands inside the camera view while folding the sleeves.',
    },
  },
  {
    id: 'bussing-dishes',
    sceneId: 'dining',
    stationId: 'dish-scullery',
    title: 'Rinse Dishes from Dish Tub',
    duration: '40s',
    payout: 4.6,
    slotsLeft: 38,
    thumbnail: '/scenes/night-deck/dishes.jpg',
    requiredProps: ['Dish Tub', 'Plates'],
    hudSteps: [
      '01 Lift one plate out of the dish tub.',
      '02 Rinse the plate clean under the tap.',
      '03 Stand the plate upright in the drying rack.',
    ],
    evalSpec: {
      passChecks: [
        '01 Plate lifted from dish tub',
        '02 Rinsed clean under tap',
        '03 Plate stood upright in rack',
      ],
      reworkChecks: [
        { label: '01 Plate lifted from dish tub', passed: true },
        { label: '02 Rinsed clean under tap', passed: true },
        { label: '03 Plate stood upright in rack', passed: false },
      ],
      reworkNote: 'Redo step 3. Keep the drying rack centered in view while placing the plate.',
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
    title: 'Press & Lock Espresso Handle',
    submittedAt: 'Today 20:15',
    lockedPayout: 7.5,
    payout: 7.5,
    dataStatus: 'READY',
    score: 97,
    stepChecks: [
      { label: '01 Handle held flat on mat', passed: true },
      { label: '02 Coffee pressed down level', passed: true },
      { label: '03 Handle locked into machine', passed: true },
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
    title: 'Scan Takeout Box at Counter',
    submittedAt: 'Today 19:40',
    lockedPayout: 6.8,
    payout: 6.8,
    dataStatus: 'READY',
    score: 95,
    stepChecks: [
      { label: '01 Barcode clearly visible', passed: true },
      { label: '02 Scanner beeped cleanly', passed: true },
      { label: '03 Box set down on counter', passed: true },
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
    title: 'Rinse Plates & Place in Drying Rack',
    submittedAt: 'Yesterday 18:05',
    lockedPayout: 4.8,
    payout: 4.8,
    dataStatus: 'READY',
    score: 94,
    stepChecks: [
      { label: '01 Plate rinsed clean under tap', passed: true },
      { label: '02 Extra water dripped off', passed: true },
      { label: '03 Plate stood upright in rack', passed: true },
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
    exampleTitle: 'Press & Lock Espresso Handle',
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
    exampleTitle: 'Restock & Line Up Boxes on Shelf',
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
    exampleTitle: 'Tighten Small Screws on Metal Part',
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
