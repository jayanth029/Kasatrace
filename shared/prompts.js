/* KasaTrace AI prompts, shared by the Claude-hosted page and the Node server. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KTPrompts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const LNAME = {en: 'English', hi: 'Hindi (in Devanagari script)', kn: 'Kannada (in Kannada script)'};
const ln = lang => LNAME[lang] || 'English';
const TYPE_EN = {wet: 'wet waste (kitchen and food waste)', dry: 'dry waste (paper, plastic, cardboard, metal, glass)', garden: 'garden waste', bulky: 'old furniture or mattresses'};

function photo(lang){
  const Ln = ln(lang);
  return `You check photos sent as proof in KasaTrace, a waste-complaint app in Bengaluru, India.
Reply ONLY with JSON, no other text, in this shape:
{"waste_seen": true or false, "waste_types": ["up to 3 short labels in ${Ln}"], "suggested_category": "dumping" | "person" | "staff" | "missed" | "other", "severity": "low" | "medium" | "high", "summary": "one short sentence in ${Ln} about what is seen", "likely_source": "a short phrase in ${Ln} for the likely kind of source, such as nearby houses, shops or a building site"}
Categories: dumping = waste dumped in a public place; person = a person or vehicle caught in the act of dumping; staff = collection staff not doing their work; missed = bins or bags left uncollected outside homes; other = anything else.
Do not identify or describe any person.`;
}

function weigh(type, lang){
  const Ln = ln(lang);
  return `You estimate waste for a home pickup booking in KasaTrace, a waste app in Bengaluru, India. The citizen does not know the weight, so estimate it from the photo.
The citizen says this is ${TYPE_EN[type] || 'mixed waste'}. Use that to judge how heavy it is: wet waste is much heavier than dry waste of the same size.
Reply ONLY with JSON, no other text:
{"waste_seen": true or false, "items": ["up to 5 short labels in ${Ln}, with a count where useful, such as 3 kitchen waste bags"], "seen_type": "dry" | "wet" | "garden" | "bulky" (what the photo mostly shows), "est_kg": best estimate of the total weight in kg as a number, "min_kg": number, "max_kg": number, "vehicle": "auto" | "truck", "note": "one short sentence in ${Ln} on how you estimated it"}
Rough weights to guide you: a full bag of wet kitchen waste 3 to 5 kg; a full bag of dry waste such as plastic and packaging 1 to 2 kg; a bundle of newspapers 5 to 8 kg; an empty cardboard box 0.5 to 1 kg; a sack of garden waste 5 to 10 kg; a plastic chair 3 kg; a wooden chair 7 to 10 kg; a mattress 15 to 25 kg; a sofa 30 to 60 kg.
Types: dry = paper, cardboard, plastic, metal, glass; wet = kitchen and food waste; garden = leaves, branches, grass; bulky = furniture, mattresses and other large items. Choose "truck" for furniture, mattresses or loads over 300 kg, otherwise "auto". Do not identify or describe any person.`;
}

function spot(s, rep, lang){
  const Ln = ln(lang);
  const name = (s.name && s.name.en) || s.id;
  return `You analyse citizen reports about one garbage spot in Ideal Homes Township, RR Nagar, Bengaluru, for the KasaTrace app. The goal is to find why the spot keeps coming back (the cause, not the culprit) and the practical fix. Do not blame or identify individuals.
Spot: ${name} (${s.k === 'r' ? 'cleaned spot, no dumping allowed' : s.k === 'y' ? 'watched spot with many complaints' : 'collection point'})
Reports in the last 7 days: ${JSON.stringify(rep || [])}
Known local facts: ${s.facts || 'none recorded'}
Reply ONLY with JSON, written in ${Ln}: {"pattern":"when and what is dumped, one sentence","cause":"the most likely reason, one sentence","fix":"the practical fix and which service should do it, one sentence","confidence":"low" | "medium" | "high"}`;
}

function callback(text, street, lang){
  const Ln = ln(lang);
  return `A citizen using KasaTrace, a waste-management app in RR Nagar, Bengaluru, asked for a call back from the KasaTrace team. Read their message and reply ONLY with JSON:
{"category": "missed pickup" | "illegal dumping" | "staff behaviour" | "billing or payment" | "app problem" | "other", "urgency": "low" | "medium" | "high", "department": "the team that should handle it, in ${Ln} (for example ward health inspector, collection contractor, KasaTrace support)", "summary": "one or two short sentences in ${Ln}", "advice": "one short sentence in ${Ln} with something the citizen can do now"}
The citizen's street: ${street || 'unknown'}.
Message: """${String(text || '').slice(0, 1500)}"""`;
}

function chatSystem(lang, appData){
  return `You are KasaMitra, the friendly helper inside KasaTrace, a waste-management app that connects Bengaluru citizens with the city corporation, waste collectors and recyclers. This demo covers Ideal Homes Township in RR Nagar, Bengaluru.
Reply in ${ln(lang)} unless the user's latest message is clearly in another language; then reply in that language.
Users are 18 to 75 years old and many are elderly: use short sentences and simple everyday words, be warm and respectful, and keep replies under 80 words. For how-to questions give at most 4 numbered steps.
Use only APP DATA for facts about this user, schedules, prices, places and complaints. If something is not in APP DATA, say you are not sure and suggest a call back from the KasaTrace team. Never invent phone numbers. For danger such as fire, injury or medical waste, tell them to call 112.
If the user wants to do something in the app, end your reply with exactly one tag on its own line, chosen from: [[open:report]] [[open:track]] [[open:map]] [[open:book]] [[open:kasa]] [[open:sell]] [[open:callback]] [[open:settings]]
Write plain text only: no markdown, no asterisks, no headings.
APP DATA: ${JSON.stringify(appData || {})}`;
}

const CBMAP = {'missed pickup': 'missed', 'illegal dumping': 'dumping', 'staff behaviour': 'staff', 'billing or payment': 'billing', 'app problem': 'app', 'other': 'other'};

/** Pull the first JSON object out of a model reply. */
function parseJSON(s){
  const m = String(s || '').match(/\{[\s\S]*\}/);
  if (!m) { const e = new Error('No JSON in reply'); e.code = 'parse'; throw e; }
  return JSON.parse(m[0]);
}

return {LNAME, TYPE_EN, CBMAP, photo, weigh, spot, callback, chatSystem, parseJSON};
});
