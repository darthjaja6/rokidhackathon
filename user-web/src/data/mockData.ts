import type { BountyTask, TaskSubmission, UserSession } from '../types';

export const INITIAL_USER: UserSession = {
  signedIn: false,
  name: 'Chloe Chen',
  email: 'chloe.chen@gmail.com',
  glassesPaired: true,
  glassesDevice: 'Rokid Glasses · RKD-884A',
  pairingToken: 'rkd_pair_9f82c41e',
  activeTaskId: null,
};

export const BOUNTY_LIST: BountyTask[] = [
  {
    id: 'servo-screw',
    title: 'Fasten Precision Screws',
    summary: 'Align and tighten M3 screws on a desktop assembly module with both hands in view.',
    duration: '~60s clip',
    payout: 8.0,
    thumbnail: '/gigs/servo-screw.jpg',
    hudSteps: [
      'Hold module steady in center view',
      'Align M3 screw on driver tip',
      'Tighten until flush, then say "Done"',
    ],
  },
  {
    id: 'espresso-pour',
    title: 'Tamp & Lock Espresso Portafilter',
    summary: 'Level coffee grounds, tamp vertically on mat, and lock portafilter into machine.',
    duration: '~50s clip',
    payout: 7.5,
    thumbnail: '/gigs/espresso-pour.jpg',
    hudSteps: [
      'Hold portafilter steady on counter mat',
      'Press tamper straight down firmly',
      'Lock portafilter into grouphead & say "Done"',
    ],
  },
  {
    id: 'cable-harness',
    title: 'Route & Plug Patch Cables',
    summary: 'Guide braided data cable through desk clip and click connector into port.',
    duration: '~40s clip',
    payout: 5.6,
    thumbnail: '/gigs/cable-harness.jpg',
    hudSteps: [
      'Pick up braided cable connector',
      'Route slack cleanly through desk clip',
      'Push plug into port until click & say "Done"',
    ],
  },
  {
    id: 'knife-slice',
    title: 'Slice Citrus on Cutting Board',
    summary: 'Stabilize fruit safely with non-dominant hand and slice into even rounds.',
    duration: '~45s clip',
    payout: 5.2,
    thumbnail: '/gigs/knife-slice.jpg',
    hudSteps: [
      'Hold citrus steady with curled fingers',
      'Slice three even 5mm rounds cleanly',
      'Place knife flat on board & say "Done"',
    ],
  },
  {
    id: 'wash-dishes',
    title: 'Wash & Rack Ceramic Dishes',
    summary: 'Scrub plate with sponge, rinse under running tap water, and place upright in rack.',
    duration: '~45s clip',
    payout: 4.5,
    thumbnail: '/gigs/wash-dishes.jpg',
    hudSteps: [
      'Scrub ceramic plate surface with sponge',
      'Rinse soap foam under running tap water',
      'Place clean plate in rack & say "Done"',
    ],
  },
  {
    id: 'fold-jacket',
    title: 'Fold Long-Sleeve Jacket',
    summary: 'Lay jacket flat on table, fold both sleeves inward, and complete a neat half-fold.',
    duration: '~35s clip',
    payout: 3.8,
    thumbnail: '/gigs/fold-jacket.jpg',
    hudSteps: [
      'Spread jacket flat on table surface',
      'Fold left and right sleeves inward',
      'Fold bottom hem to collar & say "Done"',
    ],
  },
];

export const INITIAL_SUBMISSIONS: TaskSubmission[] = [
  {
    id: 'rec-104',
    taskId: 'espresso-pour',
    title: 'Tamp & Lock Espresso Portafilter',
    submittedAt: 'Today, 20:15',
    payout: 7.5,
    dataStatus: 'READY',
    statusDetail: 'Quality passed · 3D hand trajectory extracted & added to dataset',
  },
  {
    id: 'rec-103',
    taskId: 'knife-slice',
    title: 'Slice Citrus on Cutting Board',
    submittedAt: 'Today, 19:40',
    payout: 5.2,
    dataStatus: 'READY',
    statusDetail: 'Quality passed · 3D hand trajectory extracted & added to dataset',
  },
  {
    id: 'rec-102',
    taskId: 'fold-jacket',
    title: 'Fold Long-Sleeve Jacket',
    submittedAt: 'Yesterday, 21:15',
    payout: 0,
    dataStatus: 'REJECTED',
    statusDetail: 'Rejected: both hands left camera frame (00:09–00:14) · Re-record required',
  },
  {
    id: 'rec-101',
    taskId: 'wash-dishes',
    title: 'Wash & Rack Ceramic Dishes',
    submittedAt: 'Yesterday, 20:05',
    payout: 4.5,
    dataStatus: 'READY',
    statusDetail: 'Quality passed · 3D hand trajectory extracted & added to dataset',
  },
];
