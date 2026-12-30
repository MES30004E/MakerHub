const circle = (x: number,y: number,r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const box = (x: number,y: number,width: number,height: number) => `M${x} ${y}h${width}v${height}h${-width}Z`;
const gear = 'M' + Array.from({ length:40 },(_,index) => {
  const angle = (index + .5) * Math.PI / 20, radius = index % 4 < 2 ? 32 : 25;
  return (80 + radius * Math.sin(angle)).toFixed(1) + ' ' + (52 - radius * Math.cos(angle)).toFixed(1);
}).join('L') + 'Z';

export type Drawing = { label: string; tint: string; nozzle: number; path: string };

// Every object stands on a plate at y 84 and is 64 units tall, so 16 layers of 4 always fill it.
export const drawings = {
  boat:{ label:'Boat',tint:'terra',nozzle:80,path:'M30 58H130Q126 84 108 84H50Q36 76 30 58Z' + box(60,36,40,22) + box(67,42,12,10) + box(84,42,10,10) + box(55,30,50,6) + box(74,20,12,10) },
  chip:{ label:'Chip',tint:'violet',nozzle:61,path:box(54,20,52,64) + box(68,42,24,24) + [28,41,54,67].map(y => box(44,y,10,7) + box(106,y,10,7)).join('') },
  gear:{ label:'Gear',tint:'blue',nozzle:62,path:gear + circle(80,52,9) },
  cube:{ label:'Cube',tint:'amber',nozzle:80,path:'M80 20L113 36L80 52L47 36ZM46 39.5L78.5 55.5V84L46 68ZM114 39.5L81.5 55.5V84L114 68Z' },
  code:{ label:'Code',tint:'violet',nozzle:100,path:box(32,20,96,64) + box(38,30,84,2.5) + 'M46 44L59 55L46 66L42 62L50 55L42 48Z' + box(64,61,22,5) },
  rack:{ label:'Server rack',tint:'green',nozzle:80,path:box(50,20,60,64) + [27,42,57,72].map(y => box(57,y,30,6) + circle(99,y + 3,3)).join('') },
  shelf:{ label:'Shelf',tint:'amber',nozzle:80,path:box(36,20,88,64) + box(42,26,35,24) + box(47,32,5,18) + box(54,35,5,15) + box(61,30,5,20) + box(83,26,35,24) + box(42,56,35,22) + box(94,63,13,4) },
  speaker:{ label:'Speaker',tint:'terra',nozzle:57,path:box(52,20,56,64) + circle(80,60,16) + circle(80,60,7) + circle(80,33,7) },
  watch:{ label:'Watch',tint:'blue',nozzle:80,path:'M68 20H92V34.8A21 21 0 0 0 68 34.8ZM68 84H92V69.2A21 21 0 0 1 68 69.2Z' + circle(80,52,21) + circle(80,52,15) + 'M78 42H82V53H89V57H78Z' },
  box:{ label:'Box',tint:'green',nozzle:66,path:box(34,44,92,40) + box(74,54,12,10) + 'M58 44V20H102V44H94V28H66V44Z' },
  lamp:{ label:'Lamp',tint:'amber',nozzle:80,path:'M60 20H100L116 48H44Z' + box(77,51,6,24) + box(58,78,44,6) },
  robot:{ label:'Robot',tint:'blue',nozzle:80,path:box(78,20,4,8) + box(54,30,52,28) + circle(68,43,5) + circle(92,43,5) + box(70,52,20,2.5) + box(60,61,40,23) + box(47,63,9,16) + box(104,63,9,16) },
  rocket:{ label:'Rocket',tint:'terra',nozzle:80,path:'M80 20Q99 36 99 58V74H61V58Q61 36 80 20Z' + circle(80,48,8) + 'M58 58L44 74V84H58ZM102 58L116 74V84H102Z' + box(70,77,20,7) },
  wheel:{ label:'Wheel',tint:'violet',nozzle:80,path:circle(80,52,32) + circle(80,52,22) + circle(80,52,8) + box(77.5,31,5,12) + box(77.5,61,5,12) + box(59,49.5,12,5) + box(89,49.5,12,5) },
  sword:{ label:'Sword',tint:'green',nozzle:80,path:'M80 20L87 29V58H73V29Z' + box(56,60,48,6) + box(76,68,8,10) + box(72,79,16,5) },
  plant:{ label:'Plant',tint:'green',nozzle:80,path:'M58 63H102L96 84H64ZM78.5 60Q46 56 48 26Q78 28 78.5 60ZM81.5 60Q82 24 112 20Q114 54 81.5 60Z' },
  hammer:{ label:'Hammer',tint:'terra',nozzle:80,path:'M50 20H98Q112 22 116 38Q104 34 98 38H50Z' + box(74,41,12,43) },
  camera:{ label:'Camera',tint:'blue',nozzle:80,path:box(64,20,32,9) + box(36,31,88,53) + circle(80,58,19) + circle(80,58,11) + box(106,38,10,6) },
  clock:{ label:'Clock',tint:'amber',nozzle:80,path:circle(80,52,32) + 'M77.5 32H82.5V51H97V56H77.5Z' },
  die:{ label:'Game',tint:'violet',nozzle:80,path:box(48,20,64,64) + [[63,35],[97,35],[80,52],[63,69],[97,69]].map(([x,y]) => circle(x,y,6)).join('') },
  house:{ label:'House',tint:'terra',nozzle:80,path:'M80 20L126 52H114V84H46V52H34Z' + box(72,62,16,22) + box(54,60,11,11) + box(95,60,11,11) },
} satisfies Record<string,Drawing>;
export type DrawingName = keyof typeof drawings;

const byCategory: Record<string,DrawingName> = {
  Electronics:'chip','3D printing':'boat','Mechanical engineering':'gear','CAD and Blender':'cube','Software development':'code',
  'Home laboratory':'rack','Room improvements':'shelf','Audio projects':'speaker','Wearable technology':'watch',
};
// The first match wins, so a lightsabre is a sword and not a lamp.
const byWord: [DrawingName,RegExp][] = [
  ['sword',/\b(light ?sab(er|re)|sab(er|re)|sword|dagger|cosplay)/],['robot',/\b(robot|droid)/],['rocket',/\brocket/],
  ['speaker',/\b(speaker|headphone|amplifier|microphone|soundbar)/],['lamp',/\b(lamp|light|led)(s|ing)?\b/],['watch',/\b(smart ?)?watch/],
  ['clock',/\b(alarm ?)?clock/],['camera',/\b(web)?cam(era)?\b/],['plant',/\b(plant|garden|hydroponic)/],['wheel',/\b(car|bike|bicycle|wheel|skateboard|go-?kart)s?\b/],
  ['die',/\b(game|dice|chess|puzzle|toy)/],['rack',/\b(server|homelab|nas)\b/],['shelf',/\b(shelf|shelves|shelving|storage|drawer|bookcase)/],['house',/\b(house|birdhouse|dollhouse)/],['hammer',/\b(tool|jig|repair)/],
];

/** A drawing for any project, even one with a new name or no category: by a word in its name, then its category, then a box. */
export function suggestDrawing(name: string,category: string): DrawingName {
  const text = name.toLowerCase();
  return byWord.find(([,words]) => words.test(text))?.[0] ?? byCategory[category] ?? 'box';
}

/** What to show for a project without a photo: the emoji or drawing it was given, or the suggested drawing. */
export function projectIcon(icon: string,name: string,category: string): { emoji: string; drawing: DrawingName } {
  const chosen = /^drawing:(.+)$/.exec(icon)?.[1];
  const drawing = chosen && Object.hasOwn(drawings,chosen) ? chosen as DrawingName : suggestDrawing(name,category);
  return { emoji:icon.startsWith('drawing:') ? '' : icon,drawing };
}
