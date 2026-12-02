/**
 * Emoji yardımcıları — tepki ve sohbet emoji seçicisi için.
 * Sunucu kuralının (message_reactions_emoji_check) istemci aynası: harf YOK, boşluk YOK,
 * en az bir ASCII-dışı karakter, en fazla 16 kod noktası. Böylece tepkiyle yazı yazılamaz.
 */
const LETTER = (() => {
  try {
    return new RegExp("\\p{L}", "u");
  } catch {
    return /[A-Za-z]/;
  }
})();

export function isReactionEmoji(s: string | null | undefined): s is string {
  if (!s) return false;
  const cps = Array.from(s);
  return cps.length >= 1 && cps.length <= 16 && !/\s/.test(s) && /[^\x00-\x7F]/.test(s) && !LETTER.test(s);
}

const cp = (ch: string) => ch.codePointAt(0) ?? 0;
const isJoiner = (c: number) => c === 0x200d;
const isModifier = (c: number) => c === 0xfe0f || c === 0xfe0e || c === 0x20e3 || (c >= 0x1f3fb && c <= 0x1f3ff) || (c >= 0xe0020 && c <= 0xe007f);
const isRegional = (c: number) => c >= 0x1f1e6 && c <= 0x1f1ff;

/** Metindeki İLK emoji kümesi (ten rengi, ZWJ ailesi, bayrak, tuş başlığı dahil). Intl.Segmenter yoksa elle kümeler. */
export function firstEmoji(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  let g: string | undefined;
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
    if (Seg) {
      for (const part of new Seg(undefined, { granularity: "grapheme" }).segment(t)) {
        if (part.segment.trim()) { g = part.segment; break; }
      }
    }
  } catch {
    g = undefined;
  }
  if (!g) {
    const chars = Array.from(t);
    const out: string[] = [chars[0]];
    let i = 1;
    if (isRegional(cp(chars[0])) && chars[1] && isRegional(cp(chars[1]))) { out.push(chars[1]); i = 2; }
    while (i < chars.length) {
      const c = cp(chars[i]);
      if (isModifier(c)) { out.push(chars[i]); i++; continue; }
      if (isJoiner(c) && chars[i + 1]) { out.push(chars[i], chars[i + 1]); i += 2; continue; }
      break;
    }
    g = out.join("");
  }
  return isReactionEmoji(g) ? g : null;
}

/** Son kullanılan emojiler (bellek + web'de localStorage). */
const RECENT_KEY = "ortaksat_recent_emoji_v1";
let recent: string[] | null = null;
export function getRecentEmojis(): string[] {
  if (recent) return recent;
  recent = [];
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const arr = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(arr)) recent = arr.filter((x): x is string => typeof x === "string" && isReactionEmoji(x)).slice(0, 24);
    }
  } catch {
    /* sessiz */
  }
  return recent;
}
export function pushRecentEmoji(e: string) {
  if (!isReactionEmoji(e)) return;
  recent = [e, ...getRecentEmojis().filter((x) => x !== e)].slice(0, 24);
  try {
    if (typeof window !== "undefined" && window.localStorage) window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    /* sessiz */
  }
}

/** Seçicideki kategoriler (klavyede olmayan bilgisayar kullanıcıları için geniş set). */
export const EMOJI_CATEGORIES: Array<{ key: string; label: string; emojis: string }> = [
  { key: "smileys", label: "Yüzler", emojis: "😀😃😄😁😆😅🤣😂🙂🙃🫠😉😊😇🥰😍🤩😘😗☺️😚😙🥲😋😛😜🤪😝🤑🤗🤭🫢🫣🤫🤔🫡🤐🤨😐😑😶🫥😏😒🙄😬🤥😌😔😪🤤😴😷🤒🤕🤢🤮🤧🥵🥶🥴😵🤯🤠🥳🥸😎🤓🧐😕🫤😟🙁☹️😮😯😲😳🥺🥹😦😧😨😰😥😢😭😱😖😣😞😓😩😫🥱😤😡😠🤬😈👿💀☠️💩🤡👹👺👻👽👾🤖😺😸😹😻😼😽🙀😿😾🙈🙉🙊" },
  { key: "gestures", label: "Eller", emojis: "👍👎👌🤌🤏✌️🤞🫰🤟🤘🤙👈👉👆🖕👇☝️🫵👋🤚🖐️✋🖖🫱🫲🫳🫴👏🙌🫶👐🤲🤝🙏✍️💅🤳💪🦾🦵🦶👂🦻👃🧠🫀🫁🦷🦴👀👁️👅👄🫦👶🧒👦👧🧑👱👨🧔👩🧓👴👵🙍🙎🙅🙆💁🙋🧏🙇🤦🤷👮🕵️💂🥷👷🫅🤴👸👳👲🧕🤵👰🤰🫄🤱👼🎅🤶🦸🦹🧙🧚🧛🧜🧝🧞🧟💆💇🚶🧍🧎🏃💃🕺👯🧖🧗🤺🏇⛷️🏂🏌️🏄🚣🏊⛹️🏋️🚴🚵🤸🤼🤽🤾🤹🧘" },
  { key: "hearts", label: "Kalpler", emojis: "❤️🧡💛💚💙🩵💜🤎🖤🩶🤍🩷💔❤️‍🔥❤️‍🩹❣️💕💞💓💗💖💘💝💟💌💋💯💢💥💫💦💨🕳️💬👁️‍🗨️🗨️🗯️💭💤✨⭐🌟💫🔥⚡🎉🎊🎈🎁🏆🥇🥈🥉🏅🎖️" },
  { key: "nature", label: "Doğa", emojis: "🐶🐱🐭🐹🐰🦊🐻🐼🐻‍❄️🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🐤🦆🦅🦉🦇🐺🐗🐴🦄🐝🪱🐛🦋🐌🐞🐜🪲🐢🐍🦎🐙🦑🦐🦀🐡🐠🐟🐬🐳🐋🦈🐊🐅🐆🦓🦍🐘🦛🦏🐪🐫🦒🦘🐃🐂🐄🐎🐖🐏🐑🦙🐐🦌🐕🐩🐈🐈‍⬛🐓🦃🦚🦜🦢🕊️🐇🦝🦨🦡🦫🦦🦥🐁🐀🐿️🦔🌵🎄🌲🌳🌴🪵🌱🌿☘️🍀🎍🪴🎋🍃🍂🍁🍄🌾💐🌷🌹🥀🌺🌸🌼🌻🌞🌝🌛🌜🌚🌕🌖🌗🌘🌑🌒🌓🌔🌙🌎🌍🌏🪐💫⭐🌟✨⚡☄️💥🔥🌪️🌈☀️🌤️⛅🌥️☁️🌦️🌧️⛈️🌩️🌨️❄️☃️⛄🌬️💨💧💦☔☂️🌊🌫️" },
  { key: "food", label: "Yemek", emojis: "🍏🍎🍐🍊🍋🍌🍉🍇🍓🫐🍈🍒🍑🥭🍍🥥🥝🍅🍆🥑🥦🥬🥒🌶️🫑🌽🥕🫒🧄🧅🥔🍠🥐🥯🍞🥖🥨🧀🥚🍳🧈🥞🧇🥓🥩🍗🍖🌭🍔🍟🍕🫓🥪🥙🧆🌮🌯🫔🥗🥘🫕🥫🍝🍜🍲🍛🍣🍱🥟🦪🍤🍙🍚🍘🍥🥠🥮🍢🍡🍧🍨🍦🥧🧁🍰🎂🍮🍭🍬🍫🍿🍩🍪🌰🥜🍯🥛🍼🫖☕🍵🧃🥤🧋🍶🍺🍻🥂🍷🥃🍸🍹🧉🍾🧊🥄🍴🍽️🥣🥡🥢🧂" },
  { key: "activity", label: "Etkinlik", emojis: "⚽🏀🏈⚾🥎🎾🏐🏉🥏🎱🪀🏓🏸🏒🏑🥍🏏🪃🥅⛳🪁🏹🎣🤿🥊🥋🎽🛹🛼🛷⛸️🥌🎿🎯🪂🎮🕹️🎰🎲🧩♟️🎭🎨🧵🪡🧶🎼🎤🎧🎷🪗🎸🎹🎺🎻🪕🥁🪘🎬🎫🎟️🎪" },
  { key: "travel", label: "Yolculuk", emojis: "🚗🚕🚙🚌🚎🏎️🚓🚑🚒🚐🛻🚚🚛🚜🦯🦽🦼🛴🚲🛵🏍️🛺🚨🚔🚍🚘🚖🚡🚠🚟🚃🚋🚞🚝🚄🚅🚈🚂🚆🚇🚊🚉✈️🛫🛬🛩️💺🛰️🚀🛸🚁🛶⛵🚤🛥️🛳️⛴️🚢⚓🪝⛽🚧🚦🚥🚏🗺️🗿🗽🗼🏰🏯🏟️🎡🎢🎠⛲⛱️🏖️🏝️🏜️🌋⛰️🏔️🗻🏕️⛺🛖🏠🏡🏘️🏚️🏗️🏭🏢🏬🏣🏤🏥🏦🏨🏪🏫🏩💒🏛️⛪🕌🕍🛕🕋⛩️🛤️🛣️🗾🎑🏞️🌅🌄🌠🎇🎆🌇🌆🏙️🌃🌌🌉🌁" },
  { key: "objects", label: "Nesneler", emojis: "⌚📱📲💻⌨️🖥️🖨️🖱️🖲️🕹️🗜️💽💾💿📀📼📷📸📹🎥📽️🎞️📞☎️📟📠📺📻🎙️🎚️🎛️🧭⏱️⏲️⏰🕰️⌛⏳📡🔋🪫🔌💡🔦🕯️🪔🧯🛢️💸💵💴💶💷🪙💰💳💎⚖️🪜🧰🪛🔧🔨⚒️🛠️⛏️🪚🔩⚙️🪤🧱⛓️🧲🔫💣🧨🪓🔪🗡️⚔️🛡️🚬⚰️🪦⚱️🏺🔮📿🧿🪬💈⚗️🔭🔬🕳️🩹🩺🩻💊💉🩸🧬🦠🧫🧪🌡️🧹🪠🧺🧻🚽🚰🚿🛁🛀🧼🪥🪒🧽🪣🧴🛎️🔑🗝️🚪🪑🛋️🛏️🛌🧸🪆🖼️🪞🪟🛍️🛒🎁🎈🎏🎀🪄🪅🎊🎉🎎🏮🎐🧧✉️📩📨📧💌📥📤📦🏷️🪧📪📫📬📭📮📯📜📃📄📑🧾📊📈📉🗒️🗓️📆📅🗑️📇🗃️🗳️🗄️📋📁📂🗂️🗞️📰📓📔📒📕📗📘📙📚📖🔖🧷🔗📎🖇️📐📏🧮📌📍✂️🖊️🖋️✒️🖌️🖍️📝✏️🔍🔎🔏🔐🔒🔓" },
  { key: "symbols", label: "Semboller", emojis: "✅☑️✔️❌❎➕➖➗✖️🟰♾️‼️⁉️❓❔❕❗〰️💱💲⚕️♻️⚜️🔱📛🔰⭕🛑⛔📵🚫🚳🚭🚯🚱🚷🔞☢️☣️⬆️↗️➡️↘️⬇️↙️⬅️↖️↕️↔️↩️↪️⤴️⤵️🔃🔄🔙🔚🔛🔜🔝🛐⚛️🕉️✡️☸️☯️✝️☦️☪️☮️🕎🔯♈♉♊♋♌♍♎♏♐♑♒♓⛎🔀🔁🔂▶️⏩⏭️⏯️◀️⏪⏮️🔼⏫🔽⏬⏸️⏹️⏺️⏏️🎦🔅🔆📶📳📴🆗🆙🆒🆕🆓🆖🅰️🅱️🆎🆑🅾️🆘🆚0️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣9️⃣🔟#️⃣*️⃣🔴🟠🟡🟢🔵🟣🟤⚫⚪🟥🟧🟨🟩🟦🟪🟫⬛⬜🔶🔷🔸🔹🔺🔻💠🔘🔳🔲🏁🚩🎌🏴🏳️🏳️‍🌈🇹🇷🇦🇿🇩🇪🇬🇧🇺🇸🇫🇷🇮🇹🇪🇸🇳🇱🇷🇺🇺🇦🇸🇦🇦🇪🇯🇵🇰🇷🇨🇳" }
];

/** Kategori metnini emoji kümelerine böler (ten rengi/ZWJ/bayrak/tuş başlığı bütün kalır). Sonuç önbellekte. */
const splitCache = new Map<string, string[]>();
export function splitEmojis(text: string): string[] {
  const hit = splitCache.get(text);
  if (hit) return hit;
  const out: string[] = [];
  let rest = text;
  while (rest.length) {
    const g = firstEmoji(rest);
    const take = g ?? Array.from(rest)[0];
    if (g) out.push(g);
    rest = rest.slice(take.length);
  }
  splitCache.set(text, out);
  return out;
}
