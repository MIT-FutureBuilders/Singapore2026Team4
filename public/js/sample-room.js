// "Try a sample room": an illustrated bedroom with 11 items out of place.
// It runs the whole task flow before the detector and planner are connected.
// Item groups carry ids so the room visibly tidies as tasks are completed.

export const SAMPLE_SPOTS = [
  { id: 's-shelf', name: 'Shelf by the window', room: 'Bedroom', belongs: 'Books, notebooks, board games' },
  { id: 's-drawer', name: 'Desk drawer', room: 'Bedroom', belongs: 'Chargers, cables, pens, headphones' },
  { id: 's-basket', name: 'Laundry basket', room: 'Bedroom', belongs: 'Worn clothes, towels' },
  { id: 's-rack', name: 'Shoe rack', room: 'Hallway', belongs: 'Shoes, slippers' },
  { id: 's-sink', name: 'Kitchen sink', room: 'Kitchen', belongs: 'Mugs, plates, glasses' },
];

// box = [x, y, w, h] in the 1200×900 scene
export const SAMPLE_ITEMS = [
  { id: 'i-charger', label: 'charger', count: 1, spotId: 's-drawer', confidence: 'medium', box: [1040, 418, 96, 140] },
  { id: 'i-mugs', label: 'mug', count: 2, spotId: 's-sink', confidence: 'high', box: [940, 392, 120, 84] },
  { id: 'i-books', label: 'book', count: 3, spotId: 's-shelf', confidence: 'high', box: [286, 716, 168, 100] },
  { id: 'i-clothes', label: 'clothes', count: 2, spotId: 's-basket', confidence: 'high', box: [520, 748, 316, 132] },
  { id: 'i-shoes', label: 'shoes', count: 2, spotId: 's-rack', confidence: 'high', box: [72, 784, 196, 84] },
  { id: 'i-box', label: 'cardboard box', count: 1, spotId: null, confidence: 'low', box: [872, 700, 132, 116] },
];

// What the planner returns for this room (same JSON shape as the Claude planner).
export const SAMPLE_PLAN = {
  tasks: [
    { step: 1, instruction: 'Put the charger in the desk drawer.', item_ids: ['i-charger'] },
    { step: 2, instruction: 'Take the 2 mugs to the kitchen sink.', item_ids: ['i-mugs'] },
    { step: 3, instruction: 'Put the 3 books on the shelf by the window.', item_ids: ['i-books'] },
    { step: 4, instruction: 'Drop the T-shirt and hoodie in the laundry basket.', item_ids: ['i-clothes'] },
    { step: 5, instruction: 'Pair up the shoes on the rack by the door.', item_ids: ['i-shoes'] },
    { step: 6, instruction: 'Choose a home for the cardboard box.', item_ids: ['i-box'] },
  ],
  needs_a_home: ['i-box'],
  summary: 'Charger first: 10 seconds. Six quick tasks and this room is done.',
};

// What Pip's agent does for the sample room (a recorded example, so the demo works offline).
export const SAMPLE_TRACE = [
  { tool: 'list_items', note: '6 items', ok: true },
  { tool: 'list_spots', note: '5 spots', ok: true },
  { tool: 'past_corrections', note: '0 corrections', ok: true },
  { tool: 'recall_memory', note: '"charger": charger → desk drawer', ok: true },
  { tool: 'recall_memory', note: '"cardboard box": nothing remembered', ok: true },
  { tool: 'submit_plan', note: 'These items are missing from the plan, add each to a task or needs_a_home: i-box.', ok: false },
  { tool: 'submit_plan', note: '6 tasks', ok: true },
];

const wood = '#a27b58', woodDark = '#86613f';

export function sceneSVG({ viewBox = '0 0 1200 900', cls = 'scene-svg', label = 'Illustration of a messy bedroom' } = {}) {
  return `<svg class="${cls}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9c4e3"/><stop offset="1" stop-color="#d6e4f2"/></linearGradient>
    <linearGradient id="light" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <pattern id="weave" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#c8a46c"/><path d="M0 7h14M7 0v14" stroke="#b08a52" stroke-width="2"/></pattern>
  </defs>
  <!-- wall + floor -->
  <rect width="1200" height="604" fill="#dfe5ed"/>
  <rect y="590" width="1200" height="14" fill="#f5f7fa"/>
  <rect y="604" width="1200" height="296" fill="#c9b293"/>
  <g stroke="#b89d7b" stroke-width="2">
    <path d="M0 650h1200M0 712h1200M0 782h1200M0 862h1200"/>
    <path d="M180 604v46M520 650v62M860 604v46M330 712v70M760 712v70M1040 712v70M120 782v80M610 782v80M980 782v80"/>
  </g>
  <!-- light from window -->
  <path d="M100 340 L380 340 L560 900 L-60 900 Z" fill="url(#light)" opacity=".5"/>

  <!-- window -->
  <rect x="80" y="86" width="296" height="258" rx="4" fill="#f7f9fc"/>
  <rect x="96" y="102" width="264" height="226" fill="url(#sky)"/>
  <path d="M228 102v226M96 215h264" stroke="#f7f9fc" stroke-width="10"/>
  <path d="M120 290c30-24 70-30 110-14" stroke="#ffffff" stroke-opacity=".5" stroke-width="10" fill="none" stroke-linecap="round"/>
  <rect x="68" y="340" width="320" height="14" rx="3" fill="#eef1f5"/>
  <!-- plant on sill -->
  <path d="M318 340h40l-6-30h-28z" fill="#b9765a"/>
  <path d="M338 312c-18-20-26-40-12-52 10 14 12 32 12 52zm0 0c12-26 30-36 44-30-8 16-24 26-44 30z" fill="#5d8a64"/>

  <!-- shelf by the window -->
  <g>
    <rect x="420" y="146" width="188" height="452" fill="${woodDark}"/>
    <rect x="432" y="158" width="164" height="436" fill="#f0e6da"/>
    <g fill="${wood}"><rect x="432" y="254" width="164" height="12"/><rect x="432" y="366" width="164" height="12"/><rect x="432" y="478" width="164" height="12"/></g>
    <!-- top shelf books -->
    <rect x="444" y="186" width="18" height="68" fill="#4b5b7d"/><rect x="464" y="176" width="22" height="78" fill="#a65b49"/><rect x="488" y="194" width="16" height="60" fill="#6f8f73"/>
    <rect x="530" y="220" width="56" height="34" fill="#d4a447"/>
    <!-- middle shelf: gap where the 3 books belong -->
    <rect x="444" y="296" width="20" height="70" fill="#384764"/><rect x="466" y="304" width="14" height="62" fill="#c6c0b3"/>
    <g id="placed-books" class="placed" opacity="0">
      <rect x="500" y="300" width="20" height="66" fill="#3f6fa8"/><rect x="522" y="292" width="24" height="74" fill="#b25d3e"/><rect x="548" y="306" width="18" height="60" fill="#5a7b5e"/>
    </g>
    <!-- bottom shelf: boxes -->
    <rect x="444" y="420" width="64" height="58" fill="#e2d2bb"/><rect x="512" y="430" width="72" height="48" fill="#c7d3e3"/>
    <rect x="444" y="520" width="140" height="62" fill="#d8cbb8"/>
  </g>

  <!-- poster -->
  <rect x="680" y="150" width="180" height="140" fill="#f7f9fc"/>
  <rect x="694" y="164" width="152" height="112" fill="#c7d6e6"/>
  <path d="M694 276l50-54 34 34 22-20 46 40z" fill="#7d97b6"/>
  <circle cx="808" cy="196" r="12" fill="#f6c92b"/>

  <!-- laundry basket (empty) -->
  <g>
    <path d="M628 610h132l-12 112H640z" fill="url(#weave)"/>
    <rect x="620" y="598" width="148" height="18" rx="6" fill="#b08a52"/>
    <g id="placed-clothes" class="placed" opacity="0"><path d="M640 600c20-18 54-22 80-10 14 6 30 6 40 0v10H640z" fill="#c25b4a"/><path d="M690 598c18-10 40-10 62 2H690z" fill="#5d7086"/></g>
  </g>

  <!-- desk + drawer -->
  <g>
    <rect x="760" y="472" width="400" height="20" rx="3" fill="${wood}"/>
    <rect x="774" y="492" width="14" height="228" fill="${woodDark}"/>
    <rect x="1000" y="492" width="146" height="228" fill="${wood}"/>
    <rect x="1010" y="504" width="126" height="64" rx="3" fill="#b08866"/><rect x="1010" y="578" width="126" height="64" rx="3" fill="#b08866"/><rect x="1010" y="652" width="126" height="58" rx="3" fill="#b08866"/>
    <rect x="1054" y="532" width="38" height="8" rx="4" fill="#5e432b"/><rect x="1054" y="606" width="38" height="8" rx="4" fill="#5e432b"/><rect x="1054" y="677" width="38" height="8" rx="4" fill="#5e432b"/>
    <!-- lamp -->
    <path d="M820 472h52l-10-8h-32z" fill="#2f3c58"/><path d="M846 464v-80" stroke="#2f3c58" stroke-width="6"/><path d="M846 384l40-34" stroke="#2f3c58" stroke-width="6"/><path d="M866 340l50 6-20 40z" fill="#2f3c58"/>
    <!-- closed laptop -->
    <rect x="880" y="458" width="150" height="14" rx="3" fill="#9aa4b5"/>
  </g>

  <!-- ITEMS OUT OF PLACE -->
  <g id="item-i-mugs" class="item">
    <rect x="952" y="410" width="40" height="48" rx="6" fill="#eceae4"/><path d="M992 420c14 0 14 26 0 26" stroke="#eceae4" stroke-width="7" fill="none"/>
    <rect x="1006" y="418" width="38" height="44" rx="6" fill="#3f6fa8"/><path d="M1044 428c13 0 13 24 0 24" stroke="#3f6fa8" stroke-width="7" fill="none"/>
    <ellipse cx="972" cy="412" rx="20" ry="4" fill="#6b4a33"/>
  </g>
  <g id="item-i-charger" class="item">
    <rect x="1086" y="436" width="34" height="28" rx="4" fill="#f7f8fa" stroke="#c9ced8" stroke-width="2"/>
    <path d="M1100 464c-4 30 14 40 0 60s-30 14-26 30" stroke="#f7f8fa" stroke-width="6" fill="none" stroke-linecap="round"/>
  </g>
  <g id="item-i-books" class="item">
    <rect x="300" y="776" width="148" height="28" rx="2" fill="#3f6fa8" transform="rotate(-3 374 790)"/>
    <rect x="296" y="752" width="136" height="26" rx="2" fill="#b25d3e" transform="rotate(4 364 765)"/>
    <rect x="312" y="730" width="120" height="24" rx="2" fill="#5a7b5e" transform="rotate(-6 372 742)"/>
    <path d="M306 760h120" stroke="#f3ece1" stroke-width="3" transform="rotate(4 364 765)"/>
  </g>
  <g id="item-i-clothes" class="item">
    <path d="M532 836c10-44 56-70 110-64 36 4 56 20 64 48 4 20-6 40-36 46-50 10-118 6-138-30z" fill="#c25b4a"/>
    <path d="M586 790l-34-22 18-12 30 18zM664 788l28-26 16 12-26 24z" fill="#a94a3b"/>
    <path d="M690 856c6-40 50-64 98-54 30 6 46 26 44 46-2 18-22 28-56 30-40 2-80-4-86-22z" fill="#5d7086"/>
    <path d="M724 812c12-12 30-14 44-6" stroke="#4a5b70" stroke-width="5" fill="none" stroke-linecap="round"/>
  </g>
  <g id="item-i-shoes" class="item">
    <path d="M84 836c2-18 18-26 34-24l34 4c16 2 26 12 26 26v8H84z" fill="#f3f4f6"/><rect x="84" y="846" width="94" height="10" rx="3" fill="#2f3c58"/>
    <path d="M168 820c4-18 20-24 36-20l30 8c14 4 22 14 20 26l-2 6h-86z" fill="#f3f4f6" transform="rotate(8 210 830)"/><rect x="166" y="836" width="90" height="10" rx="3" fill="#2f3c58" transform="rotate(8 210 840)"/>
    <path d="M108 822l14 4M116 816l14 4" stroke="#c25b4a" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g id="item-i-box" class="item">
    <path d="M884 732h110v78H884z" fill="#c89b62"/><path d="M884 732l20-22h110l-20 22z" fill="#dab27c"/><path d="M994 732l20-22v78l-20 22z" fill="#b0844f"/>
    <rect x="926" y="710" width="22" height="100" fill="#e6cfa4" opacity=".8"/>
  </g>
</svg>`;
}

// A cropped view of one item, for item memory and "Where's my…?" answers.
export function cropSVG(box, pad = 24) {
  const [x, y, w, h] = box;
  const s = Math.max(w, h) + pad * 2;
  const cx = x + w / 2, cy = y + h / 2;
  return sceneSVG({ viewBox: `${cx - s / 2} ${cy - s / 2} ${s} ${s}`, cls: 'crop', label: 'Photo crop of the item' });
}
